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
    build_temp_path, emit_progress, resolve_quality, resolve_unique_output_path, TempFileGuard,
};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RasterFormat {
    Jpeg,
    Png,
    Webp,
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

pub fn resolve_image_max_edge(preset: &str) -> Option<u32> {
    match preset {
        "extreme" => Some(1600),
        "balanced" => Some(2560),
        "light" => None,
        _ => Some(2560),
    }
}

/// Re-encodes raster bytes in memory while preserving the exact format
/// (including PNG transparency — never converts PNG to JPEG).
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

    let mut output = Vec::with_capacity(input_bytes.len() / 2);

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

    let format = detect_raster_format(source_path).ok_or_else(|| {
        CompressionError::UnsupportedFormat(source_path.display().to_string())
    })?;

    emit_progress(app, task_id, 15, "Reading image");
    let input_bytes = fs::read(source_path)?;
    let original_size = input_bytes.len() as u64;

    if handle.is_cancelled() {
        return Err(CompressionError::Cancelled);
    }

    let max_edge = resolve_image_max_edge(&options.preset);
    let quality = resolve_quality(options);

    emit_progress(app, task_id, 45, "Optimizing image natively");
    let encoded_bytes = compress_raster_bytes(&input_bytes, format, max_edge, quality)?;

    if handle.is_cancelled() {
        return Err(CompressionError::Cancelled);
    }

    emit_progress(app, task_id, 88, "Verifying output size");

    let source_name = source_path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("image")
        .to_string();

    // Anti-bloat rule: never keep an output larger than or equal to the original.
    if (encoded_bytes.len() as u64) >= original_size {
        emit_progress(app, task_id, 100, "Done");
        return Ok(NativeCompressionResult {
            output_name: source_name,
            output_path: source_path.to_string_lossy().to_string(),
            original_size,
            compressed_size: original_size,
            already_optimized: true,
        });
    }

    let final_path = resolve_unique_output_path(source_path)?;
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
