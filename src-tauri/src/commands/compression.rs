use std::fs;
use std::path::{Path, PathBuf};

use tauri::ipc::{InvokeBody, Request, Response};
use tauri::{AppHandle, State};
use tauri_plugin_opener::OpenerExt;

use crate::compressor::{image, office, pdf};
use crate::models::{
    CompressionError, CompressionOptions, DesktopCapabilities, NativeCompressionResult,
    NativeFileInfo,
};
use crate::state::AppState;
use crate::utils::{resolve_unique_output_path, resolve_unique_suffixed_path, TempFileGuard};

const MAX_FALLBACK_READ_BYTES: u64 = 100 * 1024 * 1024; // 100 MB safety cap for Web Worker fallback

fn percent_decode_utf8(input: &str) -> Result<String, CompressionError> {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;

    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            let hex = std::str::from_utf8(&bytes[i + 1..i + 3]).map_err(|_| {
                CompressionError::Processing("Invalid percent-encoded path header.".into())
            })?;
            let val = u8::from_str_radix(hex, 16).map_err(|_| {
                CompressionError::Processing("Invalid hex escape in path header.".into())
            })?;
            out.push(val);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }

    String::from_utf8(out)
        .map_err(|_| CompressionError::Processing("Invalid UTF-8 in path header.".into()))
}

#[tauri::command]
pub fn check_desktop_capabilities(app: AppHandle) -> DesktopCapabilities {
    match pdf::resolve_ghostscript(&app) {
        Some(resolved) => DesktopCapabilities {
            ghostscript_available: true,
            ghostscript_path: Some(resolved.executable.to_string_lossy().to_string()),
            ghostscript_source: Some(resolved.source.to_string()),
        },
        None => DesktopCapabilities {
            ghostscript_available: false,
            ghostscript_path: None,
            ghostscript_source: None,
        },
    }
}

#[tauri::command]
pub fn inspect_files(paths: Vec<String>) -> Vec<NativeFileInfo> {
    paths
        .into_iter()
        .filter_map(|raw_path| {
            let path = PathBuf::from(&raw_path);
            let meta = fs::metadata(&path).ok()?;
            if !meta.is_file() {
                return None;
            }
            let name = path.file_name()?.to_string_lossy().to_string();
            Some(NativeFileInfo {
                source_path: raw_path,
                name,
                size: meta.len(),
            })
        })
        .collect()
}

#[tauri::command]
pub async fn compress_file(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
    source_path: String,
    category: String,
    options: CompressionOptions,
) -> Result<NativeCompressionResult, String> {
    let task_handle = state.register_task(&id);
    let task_id_for_worker = id.clone();
    let app_for_worker = app.clone();
    let path_buf = PathBuf::from(source_path);

    let join_result = tauri::async_runtime::spawn_blocking(move || {
        if !path_buf.is_file() {
            return Err(CompressionError::Processing(format!(
                "Source file does not exist: {}",
                path_buf.display()
            )));
        }

        match category.as_str() {
            "image" => image::compress_image_file(
                &app_for_worker,
                &task_id_for_worker,
                &path_buf,
                &options,
                &task_handle,
            ),
            "docx" | "pptx" | "xlsx" => office::compress_office_file(
                &app_for_worker,
                &task_id_for_worker,
                &path_buf,
                &options,
                &task_handle,
            ),
            "pdf" => pdf::compress_pdf_file(
                &app_for_worker,
                &task_id_for_worker,
                &path_buf,
                &options,
                &task_handle,
            ),
            other => Err(CompressionError::UnsupportedFormat(other.to_string())),
        }
    })
    .await;

    state.unregister_task(&id);

    match join_result {
        Ok(Ok(result)) => Ok(result),
        Ok(Err(err)) => Err(err.into()),
        Err(join_err) => Err(CompressionError::Processing(format!(
            "Compression worker thread panicked: {join_err}"
        ))
        .into()),
    }
}

#[tauri::command]
pub fn cancel_compression(state: State<'_, AppState>, id: String) -> bool {
    state.cancel_task(&id)
}

/// Streams a source file from disk as raw binary IPC (`tauri::ipc::Response`) so
/// the Web Worker PDF fallback avoids JSON integer-array deserialization bloat.
#[tauri::command]
pub async fn read_file_for_fallback(source_path: String) -> Result<Response, String> {
    let join_result = tauri::async_runtime::spawn_blocking(move || {
        let path = PathBuf::from(&source_path);
        let meta = fs::metadata(&path).map_err(CompressionError::Io)?;
        if !meta.is_file() {
            return Err(CompressionError::Processing(
                "Fallback source path is not a regular file.".into(),
            ));
        }
        if meta.len() > MAX_FALLBACK_READ_BYTES {
            return Err(CompressionError::Processing(
                "PDF exceeds 100 MB fallback limit. Please install Ghostscript for large native PDF compression."
                    .into(),
            ));
        }
        fs::read(&path).map_err(CompressionError::Io)
    })
    .await;

    match join_result {
        Ok(Ok(bytes)) => Ok(Response::new(bytes)),
        Ok(Err(err)) => Err(err.into()),
        Err(e) => Err(CompressionError::Processing(format!("Fallback read failed: {e}")).into()),
    }
}

/// Persists a Web Worker fallback output received over raw binary IPC (`InvokeBody::Raw`)
/// next to the original file using non-destructive `-compressed` naming.
#[tauri::command]
pub fn write_fallback_output(
    request: Request<'_>,
) -> Result<NativeCompressionResult, String> {
    let encoded_path = request
        .headers()
        .get("x-source-path")
        .and_then(|v| v.to_str().ok())
        .ok_or_else(|| {
            String::from(CompressionError::Processing(
                "Missing x-source-path header.".into(),
            ))
        })?;

    let source_path = percent_decode_utf8(encoded_path).map_err(String::from)?;

    let bytes = match request.body() {
        InvokeBody::Raw(data) => {
            if (data.len() as u64) > MAX_FALLBACK_READ_BYTES {
                return Err(CompressionError::Processing(
                    "Fallback output exceeds maximum size limit.".into(),
                )
                .into());
            }
            data
        }
        _ => {
            return Err(CompressionError::Processing(
                "Expected raw binary payload for fallback output.".into(),
            )
            .into());
        }
    };

    let src = PathBuf::from(&source_path);
    let original_size = fs::metadata(&src)
        .map_err(CompressionError::Io)
        .map_err(String::from)?
        .len();
    let compressed_size = bytes.len() as u64;
    let source_name = src
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("document.pdf")
        .to_string();

    if compressed_size == 0 || compressed_size >= original_size {
        return Ok(NativeCompressionResult {
            output_name: source_name,
            output_path: source_path,
            original_size,
            compressed_size: original_size,
            already_optimized: true,
        });
    }

    let final_path = resolve_unique_output_path(&src).map_err(String::from)?;
    let temp_path = crate::utils::build_temp_path(&final_path, "fallback");
    let mut guard = TempFileGuard::new(temp_path);
    fs::write(guard.path(), bytes)
        .map_err(CompressionError::Io)
        .map_err(String::from)?;
    fs::rename(guard.path(), &final_path)
        .map_err(CompressionError::Io)
        .map_err(String::from)?;
    guard.disarm();

    let output_name = final_path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or(&source_name)
        .to_string();

    Ok(NativeCompressionResult {
        output_name,
        output_path: final_path.to_string_lossy().to_string(),
        original_size,
        compressed_size,
        already_optimized: false,
    })
}

/// Persists an edited/extracted PDF received over raw binary IPC (`InvokeBody::Raw`)
/// next to the original file using non-destructive `-edited` or `-extracted` naming.
#[tauri::command]
pub fn write_edited_pdf(
    request: Request<'_>,
) -> Result<NativeCompressionResult, String> {
    let encoded_path = request
        .headers()
        .get("x-source-path")
        .and_then(|v| v.to_str().ok())
        .ok_or_else(|| {
            String::from(CompressionError::Processing(
                "Missing x-source-path header.".into(),
            ))
        })?;

    let source_path = percent_decode_utf8(encoded_path).map_err(String::from)?;
    let suffix = request
        .headers()
        .get("x-output-suffix")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("edited");

    let bytes = match request.body() {
        InvokeBody::Raw(data) => {
            if (data.len() as u64) > MAX_FALLBACK_READ_BYTES {
                return Err(CompressionError::Processing(
                    "Edited PDF exceeds 100 MB IPC write limit.".into(),
                )
                .into());
            }
            data
        }
        _ => {
            return Err(CompressionError::Processing(
                "Expected raw binary payload for edited PDF.".into(),
            )
            .into());
        }
    };

    let src = PathBuf::from(&source_path);
    let original_size = fs::metadata(&src).map(|m| m.len()).unwrap_or(0);
    let final_path = resolve_unique_suffixed_path(&src, suffix).map_err(String::from)?;
    let temp_path = crate::utils::build_temp_path(&final_path, "edited");
    let mut guard = TempFileGuard::new(temp_path);

    fs::write(guard.path(), bytes)
        .map_err(CompressionError::Io)
        .map_err(String::from)?;
    fs::rename(guard.path(), &final_path)
        .map_err(CompressionError::Io)
        .map_err(String::from)?;
    guard.disarm();

    let output_name = final_path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("document-edited.pdf")
        .to_string();

    Ok(NativeCompressionResult {
        output_name,
        output_path: final_path.to_string_lossy().to_string(),
        original_size,
        compressed_size: bytes.len() as u64,
        already_optimized: false,
    })
}

#[tauri::command]
pub fn reveal_in_folder(app: AppHandle, path: String) -> Result<(), String> {
    let target = Path::new(&path);
    if !target.exists() {
        return Err("Target file no longer exists on disk.".into());
    }

    app.opener()
        .reveal_item_in_dir(target)
        .map_err(|e| format!("Failed to reveal file in folder: {e}"))
}

#[tauri::command]
pub fn open_output_folder(app: AppHandle, path: String) -> Result<(), String> {
    let target = Path::new(&path);
    let folder = if target.is_dir() {
        target
    } else {
        target.parent().unwrap_or(target)
    };

    // Only open verified directories so `open_path` can never launch executables.
    if !folder.is_dir() {
        return Err("Output folder does not exist.".into());
    }

    app.opener()
        .open_path(folder.to_string_lossy().as_ref(), None::<&str>)
        .map_err(|e| format!("Failed to open output folder: {e}"))
}
