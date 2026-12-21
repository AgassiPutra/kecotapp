use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::thread;
use std::time::Duration;

use tauri::{AppHandle, Manager};

use crate::models::{CompressionError, CompressionOptions, NativeCompressionResult};
use crate::state::TaskHandle;
use crate::utils::{
    build_temp_path, emit_progress, resolve_quality, resolve_unique_output_path, TempFileGuard,
};

#[derive(Debug, Clone)]
pub struct ResolvedGhostscript {
    pub executable: PathBuf,
    pub source: &'static str,
}

fn verify_executable(candidate: &Path) -> bool {
    let mut cmd = Command::new(candidate);
    cmd.arg("--version")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW
    }

    cmd.status().map(|s| s.success()).unwrap_or(false)
}

/// Layered Ghostscript resolver:
/// 1. Bundled sidecar / resources directory next to app executable
/// 2. System PATH (`gswin64c`, `gswin32c`, `gs`)
/// 3. Standard Windows installation directories (`C:\Program Files\gs\gs*\bin\gswin64c.exe`)
pub fn resolve_ghostscript(app: &AppHandle) -> Option<ResolvedGhostscript> {
    // Layer 1: Bundled binary next to exe or inside Tauri resource dir.
    let mut bundled_candidates: Vec<PathBuf> = Vec::new();
    let binary_names: &[&str] = if cfg!(target_os = "windows") {
        &[
            "gswin64c.exe",
            "gswin64c-x86_64-pc-windows-msvc.exe",
            "gswin32c.exe",
        ]
    } else {
        &["gs"]
    };

    if let Ok(exe_path) = std::env::current_exe() {
        if let Some(exe_dir) = exe_path.parent() {
            for name in binary_names {
                bundled_candidates.push(exe_dir.join(name));
                bundled_candidates.push(exe_dir.join("binaries").join(name));
                bundled_candidates.push(exe_dir.join("ghostscript").join(name));
            }
        }
    }

    if let Ok(res_dir) = app.path().resource_dir() {
        for name in binary_names {
            bundled_candidates.push(res_dir.join(name));
            bundled_candidates.push(res_dir.join("binaries").join(name));
            bundled_candidates.push(res_dir.join("ghostscript").join(name));
        }
    }

    for candidate in bundled_candidates {
        if candidate.is_file() && verify_executable(&candidate) {
            return Some(ResolvedGhostscript {
                executable: candidate,
                source: "bundled",
            });
        }
    }

    // Layer 2: System PATH lookup.
    let path_names: &[&str] = if cfg!(target_os = "windows") {
        &["gswin64c", "gswin32c", "gs"]
    } else {
        &["gs"]
    };

    for name in path_names {
        let candidate = PathBuf::from(name);
        if verify_executable(&candidate) {
            return Some(ResolvedGhostscript {
                executable: candidate,
                source: "system-path",
            });
        }
    }

    // Layer 3: Common Windows Program Files install locations.
    #[cfg(target_os = "windows")]
    {
        let roots = [
            (PathBuf::from(r"C:\Program Files\gs"), "gswin64c.exe"),
            (PathBuf::from(r"C:\Program Files (x86)\gs"), "gswin32c.exe"),
        ];

        for (root, bin_name) in roots {
            if let Ok(entries) = fs::read_dir(&root) {
                let mut versions: Vec<PathBuf> = entries
                    .filter_map(|e| e.ok().map(|entry| entry.path()))
                    .filter(|p| p.is_dir())
                    .collect();
                // Prefer newest installed version first.
                versions.sort();
                versions.reverse();

                for dir in versions {
                    let candidate = dir.join("bin").join(bin_name);
                    if candidate.is_file() && verify_executable(&candidate) {
                        return Some(ResolvedGhostscript {
                            executable: candidate,
                            source: "program-files",
                        });
                    }
                }
            }
        }
    }

    None
}

fn build_ghostscript_args(
    options: &CompressionOptions,
    output_path: &Path,
    input_path: &Path,
    override_pass: Option<(&str, u32, u8)>,
) -> Vec<String> {
    let (pdf_settings, default_dpi, quality, force_downsample) = match override_pass {
        Some((settings, dpi, q)) => (settings, dpi, q, true),
        None => {
            let (s, d) = match options.preset.as_str() {
                "extreme" => ("/screen", 96u32),
                "light" => ("/printer", 220u32),
                _ => ("/ebook", 150u32),
            };
            (
                s,
                d,
                resolve_quality(options),
                options.custom_quality.is_some() || options.rasterize_pdf,
            )
        }
    };

    let mut args = vec![
        "-sDEVICE=pdfwrite".to_string(),
        "-dCompatibilityLevel=1.4".to_string(),
        format!("-dPDFSETTINGS={pdf_settings}"),
        "-dNOPAUSE".to_string(),
        "-dQUIET".to_string(),
        "-dBATCH".to_string(),
        "-dSAFER".to_string(),
        "-dDetectDuplicateImages=true".to_string(),
        "-dCompressFonts=true".to_string(),
        "-dSubsetFonts=true".to_string(),
    ];

    if force_downsample {
        args.push("-dDownsampleColorImages=true".to_string());
        args.push("-dDownsampleGrayImages=true".to_string());
        args.push("-dColorImageDownsampleType=/Bicubic".to_string());
        args.push("-dGrayImageDownsampleType=/Bicubic".to_string());
        args.push(format!("-dColorImageResolution={default_dpi}"));
        args.push(format!("-dGrayImageResolution={default_dpi}"));
        args.push("-dAutoFilterColorImages=false".to_string());
        args.push("-dColorImageFilter=/DCTEncode".to_string());
        args.push(format!("-dJPEGQ={quality}"));
    }

    args.push(format!("-sOutputFile={}", output_path.to_string_lossy()));
    args.push(input_path.to_string_lossy().to_string());
    args
}

fn run_ghostscript_pass(
    app: &AppHandle,
    task_id: &str,
    gs_exe: &Path,
    args: &[String],
    stage_label: &str,
    progress_start: u8,
    progress_cap: u8,
    handle: &TaskHandle,
) -> Result<(), CompressionError> {
    let mut cmd = Command::new(gs_exe);
    cmd.args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped());

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
    }

    let mut child = cmd.spawn().map_err(|e| {
        CompressionError::Processing(format!(
            "Failed to launch Ghostscript ({}): {e}",
            gs_exe.display()
        ))
    })?;

    handle.set_child_pid(Some(child.id()));

    let mut simulated_progress = progress_start;
    let status = loop {
        if handle.is_cancelled() {
            let _ = child.kill();
            let _ = child.wait();
            handle.set_child_pid(None);
            return Err(CompressionError::Cancelled);
        }

        match child.try_wait()? {
            Some(exit_status) => {
                handle.set_child_pid(None);
                break exit_status;
            }
            None => {
                if simulated_progress < progress_cap {
                    simulated_progress = (simulated_progress + 3).min(progress_cap);
                    emit_progress(app, task_id, simulated_progress, stage_label);
                }
                thread::sleep(Duration::from_millis(80));
            }
        }
    };

    if !status.success() {
        let mut stderr_text = String::new();
        if let Some(mut stderr) = child.stderr.take() {
            use std::io::Read;
            let _ = stderr.read_to_string(&mut stderr_text);
        }
        let detail = stderr_text.trim();
        return Err(CompressionError::Processing(if detail.is_empty() {
            format!("Ghostscript exited with status {status}")
        } else {
            format!("Ghostscript error: {detail}")
        }));
    }

    Ok(())
}

pub fn compress_pdf_file(
    app: &AppHandle,
    task_id: &str,
    source_path: &Path,
    options: &CompressionOptions,
    handle: &TaskHandle,
) -> Result<NativeCompressionResult, CompressionError> {
    if handle.is_cancelled() {
        return Err(CompressionError::Cancelled);
    }

    let gs = resolve_ghostscript(app).ok_or(CompressionError::GhostscriptNotFound)?;

    let original_size = fs::metadata(source_path)?.len();
    let final_path = resolve_unique_output_path(source_path)?;
    let temp_path = build_temp_path(&final_path, task_id);
    let mut temp_guard = TempFileGuard::new(temp_path);

    emit_progress(app, task_id, 12, "Launching Ghostscript");

    let args = build_ghostscript_args(options, temp_guard.path(), source_path, None);
    run_ghostscript_pass(
        app,
        task_id,
        &gs.executable,
        &args,
        "Optimizing PDF natively",
        18,
        70,
        handle,
    )?;

    let mut compressed_size = fs::metadata(temp_guard.path())?.len();

    // Progressive refinement when Target Size Mode is enabled and output still exceeds target.
    if let Some(target_kb) = options.target_size_kb {
        let target_bytes = target_kb.max(10) * 1024;
        if compressed_size > target_bytes {
            let refinement_passes = [
                ("/screen", 96u32, 60u8, 78u8),
                ("/screen", 72u32, 40u8, 92u8),
            ];

            for (settings, dpi, quality, cap) in refinement_passes {
                if handle.is_cancelled() {
                    return Err(CompressionError::Cancelled);
                }
                let retry_args = build_ghostscript_args(
                    options,
                    temp_guard.path(),
                    source_path,
                    Some((settings, dpi, quality)),
                );
                let label = format!("Fitting PDF under {target_kb} KB ({dpi} DPI)");
                if run_ghostscript_pass(
                    app,
                    task_id,
                    &gs.executable,
                    &retry_args,
                    &label,
                    cap.saturating_sub(10),
                    cap,
                    handle,
                )
                .is_ok()
                {
                    compressed_size = fs::metadata(temp_guard.path())?.len();
                    if compressed_size <= target_bytes {
                        break;
                    }
                }
            }
        }
    }

    let source_name = source_path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("document.pdf")
        .to_string();

    // Anti-bloat rule: discard temp file if output is not strictly smaller.
    if compressed_size == 0 || compressed_size >= original_size {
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
