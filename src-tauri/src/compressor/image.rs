use std::fs;
use std::path::Path;

use image::codecs::jpeg::JpegEncoder;
use image::codecs::png::{CompressionType, FilterType as PngFilterType, PngEncoder};
use image::codecs::webp::WebPEncoder;
use image::imageops::FilterType;
use image::{DynamicImage, ExtendedColorType, ImageEncoder};
use tauri::AppHandle;

use crate::models::{CompressionError, CompressionOptions, NativeCompressionResult};
use crate::state::TaskHandle;
use crate::utils::{
    build_temp_path, emit_progress, resolve_quality, resolve_unique_path_with_ext, TempFileGuard,
};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RasterFormat {
    Jpeg,
    Png,
    Webp,
}

impl RasterFormat {
    pub fn extension(self) -> &'static str {
        match self {
            RasterFormat::Jpeg => "jpg",
            RasterFormat::Png => "png",
            RasterFormat::Webp => "webp",
        }
    }
}

pub fn detect_raster_format(path: &Path) -> Option<RasterFormat> {
    let ext = path.extension()?.to_str()?.to_ascii_lowercase();
    match ext.as_str() {
        "jpg" | "jpeg" => Some(RasterFormat::Jpeg),
        "png" => Some(RasterFormat::Png),
        "webp" => Some(RasterFormat::Webp),
        _ => None,
    }
}

fn resolve_target_format(source_format: RasterFormat, options: &CompressionOptions) -> RasterFormat {
    match options.image_output_format.as_deref() {
        Some("jpeg") => RasterFormat::Jpeg,
        Some("png") => RasterFormat::Png,
        Some("webp") => RasterFormat::Webp,
        _ => source_format,
    }
}

pub fn resolve_image_max_edge(preset: &str) -> Option<u32> {
    match preset {
        "extreme" => Some(1600),
        "balanced" => Some(2560),
        "light" => None,
        _ => Some(2560),
    }
}

fn encode_dynamic_image(
    processed: &DynamicImage,
    format: RasterFormat,
    quality: u8,
) -> Result<Vec<u8>, CompressionError> {
    let mut output = Vec::new();

    match format {
        RasterFormat::Jpeg => {
            let rgb = processed.to_rgb8();
            let encoder = JpegEncoder::new_with_quality(&mut output, quality.clamp(10, 100));
            encoder
                .write_image(
                    rgb.as_raw(),
                    rgb.width(),
                    rgb.height(),
                    ExtendedColorType::Rgb8,
                )
                .map_err(|e| CompressionError::Processing(format!("JPEG encode failed: {e}")))?;
        }
        RasterFormat::Png => {
            let rgba = processed.to_rgba8();
            let encoder = PngEncoder::new_with_quality(
                &mut output,
                CompressionType::Best,
                PngFilterType::Adaptive,
            );
            encoder
                .write_image(
                    rgba.as_raw(),
                    rgba.width(),
                    rgba.height(),
                    ExtendedColorType::Rgba8,
                )
                .map_err(|e| CompressionError::Processing(format!("PNG encode failed: {e}")))?;
        }
        RasterFormat::Webp => {
            let rgba = processed.to_rgba8();
            let encoder = WebPEncoder::new_lossless(&mut output);
            encoder
                .write_image(
                    rgba.as_raw(),
                    rgba.width(),
                    rgba.height(),
                    ExtendedColorType::Rgba8,
                )
                .map_err(|e| CompressionError::Processing(format!("WebP encode failed: {e}")))?;
        }
    }

    Ok(output)
}

/// Re-encodes raster bytes in memory while preserving the exact format
/// (including PNG transparency — never converts PNG to JPEG unless explicitly requested).
pub fn compress_raster_bytes(
    input_bytes: &[u8],
    format: RasterFormat,
    max_edge: Option<u32>,
    quality: u8,
) -> Result<Vec<u8>, CompressionError> {
    let img = image::load_from_memory(input_bytes)
        .map_err(|e| CompressionError::Processing(format!("Failed to decode image: {e}")))?;

    let needs_resize = matches!(max_edge, Some(limit) if img.width().max(img.height()) > limit);

    // Note on `image 0.25`: the built-in pure-Rust WebP encoder (`image-webp`) is lossless-only.
    // Re-encoding an already lossy WebP into lossless WebP without downscaling almost always
    // increases size, so return original bytes early and let the anti-bloat rule mark it
    // as `Already optimized` instead of wasting CPU cycles.
    if format == RasterFormat::Webp && !needs_resize {
        return Ok(input_bytes.to_vec());
    }

    let processed: DynamicImage = match max_edge {
        Some(limit) if needs_resize => img.resize(limit, limit, FilterType::Lanczos3),
        _ => img,
    };

    encode_dynamic_image(&processed, format, quality)
}

/// Attempts to fit encoded image bytes under `target_bytes` via binary search on JPEG quality
/// and progressive dimension downscaling if needed.
fn compress_to_target_size(
    img: &DynamicImage,
    target_format: RasterFormat,
    initial_max_edge: Option<u32>,
    target_bytes: usize,
    handle: &TaskHandle,
) -> Result<Vec<u8>, CompressionError> {
    let longest = img.width().max(img.height());
    let mut current_edge = initial_max_edge.unwrap_or(longest).min(longest);
    let mut best_bytes: Option<Vec<u8>> = None;

    for scale_step in 0..5 {
        if handle.is_cancelled() {
            return Err(CompressionError::Cancelled);
        }

        let resized = if longest > current_edge {
            img.resize(current_edge, current_edge, FilterType::Lanczos3)
        } else {
            img.clone()
        };

        if target_format == RasterFormat::Jpeg {
            let mut low: u8 = 12;
            let mut high: u8 = 92;
            let mut local_best: Option<Vec<u8>> = None;

            for _ in 0..6 {
                if handle.is_cancelled() {
                    return Err(CompressionError::Cancelled);
                }
                let mid = ((low as u16 + high as u16) / 2) as u8;
                let candidate = encode_dynamic_image(&resized, RasterFormat::Jpeg, mid)?;

                if candidate.len() <= target_bytes {
                    local_best = Some(candidate);
                    low = mid.saturating_add(1);
                } else {
                    if best_bytes
                        .as_ref()
                        .map(|b| candidate.len() < b.len())
                        .unwrap_or(true)
                    {
                        best_bytes = Some(candidate);
                    }
                    if mid <= 12 {
                        break;
                    }
                    high = mid.saturating_sub(1);
                }
            }

            if let Some(hit) = local_best {
                return Ok(hit);
            }
        } else {
            let candidate = encode_dynamic_image(&resized, target_format, 80)?;
            if candidate.len() <= target_bytes {
                return Ok(candidate);
            }
            if best_bytes
                .as_ref()
                .map(|b| candidate.len() < b.len())
                .unwrap_or(true)
            {
                best_bytes = Some(candidate);
            }
        }

        if current_edge <= 360 || scale_step == 4 {
            break;
        }
        current_edge = ((current_edge as f32) * 0.72).max(360.0) as u32;
    }

    best_bytes.ok_or_else(|| CompressionError::Processing("Target size encoding failed.".into()))
}

pub fn compress_image_file(
    app: &AppHandle,
    task_id: &str,
    source_path: &Path,
    options: &CompressionOptions,
    handle: &TaskHandle,
) -> Result<NativeCompressionResult, CompressionError> {
    if handle.is_cancelled() {
        return Err(CompressionError::Cancelled);
    }

    let source_format = detect_raster_format(source_path).ok_or_else(|| {
        CompressionError::UnsupportedFormat(source_path.display().to_string())
    })?;
    let target_format = resolve_target_format(source_format, options);
    let format_changed = target_format != source_format;

    emit_progress(app, task_id, 15, "Reading image");
    let input_bytes = fs::read(source_path)?;
    let original_size = input_bytes.len() as u64;

    if handle.is_cancelled() {
        return Err(CompressionError::Cancelled);
    }

    let max_edge = resolve_image_max_edge(&options.preset);
    let quality = resolve_quality(options);

    let encoded_bytes = if let Some(target_kb) = options.target_size_kb {
        let target_bytes = (target_kb.max(10) * 1024) as usize;
        emit_progress(
            app,
            task_id,
            45,
            format!("Fitting image under {target_kb} KB"),
        );
        let img = image::load_from_memory(&input_bytes)
            .map_err(|e| CompressionError::Processing(format!("Failed to decode image: {e}")))?;
        compress_to_target_size(&img, target_format, max_edge, target_bytes, handle)?
    } else if format_changed {
        emit_progress(
            app,
            task_id,
            45,
            format!("Converting to {}", target_format.extension().to_uppercase()),
        );
        let img = image::load_from_memory(&input_bytes)
            .map_err(|e| CompressionError::Processing(format!("Failed to decode image: {e}")))?;
        let processed = match max_edge {
            Some(limit) if img.width().max(img.height()) > limit => {
                img.resize(limit, limit, FilterType::Lanczos3)
            }
            _ => img,
        };
        encode_dynamic_image(&processed, target_format, quality)?
    } else {
        emit_progress(app, task_id, 45, "Optimizing image natively");
        compress_raster_bytes(&input_bytes, target_format, max_edge, quality)?
    };

    if handle.is_cancelled() {
        return Err(CompressionError::Cancelled);
    }

    emit_progress(app, task_id, 88, "Verifying output size");

    let source_name = source_path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("image")
        .to_string();

    // Anti-bloat rule applies when keeping original format; explicit format conversions always save.
    if !format_changed && (encoded_bytes.len() as u64) >= original_size {
        emit_progress(app, task_id, 100, "Done");
        return Ok(NativeCompressionResult {
            output_name: source_name,
            output_path: source_path.to_string_lossy().to_string(),
            original_size,
            compressed_size: original_size,
            already_optimized: true,
        });
    }

    let override_ext = if format_changed {
        Some(target_format.extension())
    } else {
        None
    };
    let final_path = resolve_unique_path_with_ext(source_path, "compressed", override_ext)?;
    let temp_path = build_temp_path(&final_path, task_id);
    let mut temp_guard = TempFileGuard::new(temp_path);

    fs::write(temp_guard.path(), &encoded_bytes)?;

    if handle.is_cancelled() {
        return Err(CompressionError::Cancelled);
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
        compressed_size: encoded_bytes.len() as u64,
        already_optimized: false,
    })
}
