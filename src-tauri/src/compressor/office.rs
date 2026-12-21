use std::collections::HashMap;
use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::Path;
use std::sync::atomic::{AtomicUsize, Ordering};

use rayon::prelude::*;
use tauri::AppHandle;
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

use crate::compressor::image::{compress_raster_bytes, detect_raster_format, RasterFormat};
use crate::models::{CompressionError, CompressionOptions, NativeCompressionResult};
use crate::state::TaskHandle;
use crate::utils::{
    build_temp_path, emit_progress, resolve_quality, resolve_unique_output_path, TempFileGuard,
};

const MIN_OFFICE_MEDIA_BYTES: usize = 15 * 1024; // Skip small icons/thumbnails (< 15 KB)

fn resolve_office_media_max_edge(preset: &str) -> u32 {
    match preset {
        "extreme" => 1200,
        "balanced" => 1920,
        "light" => 2560,
        _ => 1920,
    }
}

fn is_office_media_path(entry_name: &str) -> bool {
    let lower = entry_name.to_ascii_lowercase();
    lower.starts_with("word/media/")
        || lower.starts_with("ppt/media/")
        || lower.starts_with("xl/media/")
}

struct MediaCandidate {
    path: String,
    format: RasterFormat,
    bytes: Vec<u8>,
}

pub fn compress_office_file(
    app: &AppHandle,
    task_id: &str,
    source_path: &Path,
    options: &CompressionOptions,
    handle: &TaskHandle,
) -> Result<NativeCompressionResult, CompressionError> {
    if handle.is_cancelled() {
        return Err(CompressionError::Cancelled);
    }

    let original_size = fs::metadata(source_path)?.len();
    emit_progress(app, task_id, 8, "Reading Office archive");

    // Stage 1: Scan ZIP and collect eligible raster media >= 15 KB (skip svg, emf, wmf, gif).
    let mut candidates: Vec<MediaCandidate> = Vec::new();
    {
        let src_file = File::open(source_path)?;
        let mut archive = ZipArchive::new(src_file)
            .map_err(|e| CompressionError::Processing(format!("Invalid Office archive: {e}")))?;

        for i in 0..archive.len() {
            if handle.is_cancelled() {
                return Err(CompressionError::Cancelled);
            }

            let mut entry = archive.by_index(i).map_err(|e| {
                CompressionError::Processing(format!("Failed reading archive entry: {e}"))
            })?;

            if entry.is_dir() {
                continue;
            }

            let entry_name = entry.name().to_string();
            if !is_office_media_path(&entry_name) {
                continue;
            }

            let Some(format) = detect_raster_format(Path::new(&entry_name)) else {
                continue;
            };

            if (entry.size() as usize) < MIN_OFFICE_MEDIA_BYTES {
                continue;
            }

            let mut buf = Vec::with_capacity(entry.size() as usize);
            entry.read_to_end(&mut buf)?;
            if buf.len() >= MIN_OFFICE_MEDIA_BYTES {
                candidates.push(MediaCandidate {
                    path: entry_name,
                    format,
                    bytes: buf,
                });
            }
        }
    }

    if handle.is_cancelled() {
        return Err(CompressionError::Cancelled);
    }

    // Stage 2: Parallel image optimization via Rayon while preserving exact format/extension.
    let total_media = candidates.len();
    let target_bytes = options.target_size_kb.map(|kb| kb.max(10) * 1024);
    let aggressive_target = target_bytes
        .map(|limit| original_size > limit)
        .unwrap_or(false);
    let max_edge = Some(if aggressive_target {
        resolve_office_media_max_edge(&options.preset).min(1024)
    } else {
        resolve_office_media_max_edge(&options.preset)
    });
    let quality = if aggressive_target {
        resolve_quality(options).min(45)
    } else {
        resolve_quality(options)
    };
    let processed_counter = AtomicUsize::new(0);

    let optimized_entries: Vec<(String, Vec<u8>)> = candidates
        .into_par_iter()
        .filter_map(|candidate| {
            if handle.is_cancelled() {
                return None;
            }

            let result = compress_raster_bytes(&candidate.bytes, candidate.format, max_edge, quality)
                .ok()
                .filter(|new_bytes| new_bytes.len() < candidate.bytes.len())
                .map(|new_bytes| (candidate.path, new_bytes));

            let done = processed_counter.fetch_add(1, Ordering::Relaxed) + 1;
            if total_media > 0 {
                let pct = 15 + ((done * 60) / total_media) as u8;
                emit_progress(
                    app,
                    task_id,
                    pct.min(75),
                    format!("Optimizing media ({done}/{total_media})"),
                );
            }

            result
        })
        .collect();

    if handle.is_cancelled() {
        return Err(CompressionError::Cancelled);
    }

    let replacements: HashMap<String, Vec<u8>> = optimized_entries.into_iter().collect();

    // Stage 3: Repack archive to a temp file using DEFLATE level 9 (Extreme or Target Size) or level 6.
    let deflate_level: i64 = if options.preset == "extreme" || aggressive_target {
        9
    } else {
        6
    };
    emit_progress(
        app,
        task_id,
        80,
        format!("Repacking archive (DEFLATE Lv. {deflate_level})"),
    );

    let final_path = resolve_unique_output_path(source_path)?;
    let temp_path = build_temp_path(&final_path, task_id);
    let mut temp_guard = TempFileGuard::new(temp_path);

    {
        let src_file = File::open(source_path)?;
        let mut archive = ZipArchive::new(src_file)
            .map_err(|e| CompressionError::Processing(format!("Failed reopening archive: {e}")))?;

        let out_file = File::create(temp_guard.path())?;
        let mut writer = ZipWriter::new(out_file);

        let entry_options = SimpleFileOptions::default()
            .compression_method(CompressionMethod::Deflated)
            .compression_level(Some(deflate_level));

        let total_entries = archive.len().max(1);
        for i in 0..archive.len() {
            if handle.is_cancelled() {
                return Err(CompressionError::Cancelled);
            }

            let mut entry = archive.by_index(i).map_err(|e| {
                CompressionError::Processing(format!("Failed reading entry during repack: {e}"))
            })?;

            let name = entry.name().to_string();
            if entry.is_dir() {
                writer
                    .add_directory(&name, SimpleFileOptions::default())
                    .map_err(|e| {
                        CompressionError::Processing(format!("Failed adding directory: {e}"))
                    })?;
                continue;
            }

            writer.start_file(&name, entry_options).map_err(|e| {
                CompressionError::Processing(format!("Failed writing archive entry: {e}"))
            })?;

            if let Some(new_bytes) = replacements.get(&name) {
                writer.write_all(new_bytes)?;
            } else {
                std::io::copy(&mut entry, &mut writer)?;
            }

            if i % 8 == 0 {
                let pct = 80 + (((i + 1) * 16) / total_entries) as u8;
                emit_progress(app, task_id, pct.min(96), "Repacking archive");
            }
        }

        writer
            .finish()
            .map_err(|e| CompressionError::Processing(format!("Failed finalizing ZIP: {e}")))?;
    }

    if handle.is_cancelled() {
        return Err(CompressionError::Cancelled);
    }

    let compressed_size = fs::metadata(temp_guard.path())?.len();
    let source_name = source_path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("document")
        .to_string();

    // Anti-bloat rule: discard temp file and keep original if not strictly smaller.
    if compressed_size >= original_size {
        emit_progress(app, task_id, 100, "Done");
        return Ok(NativeCompressionResult {
            output_name: source_name,
            output_path: source_path.to_string_lossy().to_string(),
            original_size,
            compressed_size: original_size,
            already_optimized: true,
        });
    }

    fs::rename(temp_guard.path(), &final_path)?;
    temp_guard.disarm();

    let output_name = final_path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or(&source_name)
        .to_string();

    emit_progress(app, task_id, 100, "Done");

    Ok(NativeCompressionResult {
        output_name,
        output_path: final_path.to_string_lossy().to_string(),
        original_size,
        compressed_size,
        already_optimized: false,
    })
}
