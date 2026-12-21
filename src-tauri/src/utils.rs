use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use tauri::{AppHandle, Emitter};

use crate::models::{CompressionError, CompressionOptions, ProgressPayload};

pub const PROGRESS_EVENT: &str = "compression://progress";

pub fn emit_progress(app: &AppHandle, id: &str, progress: u8, stage: impl Into<String>) {
    let payload = ProgressPayload {
        id: id.to_string(),
        progress: progress.min(100),
        stage: stage.into(),
    };
    let _ = app.emit(PROGRESS_EVENT, payload);
}

pub fn resolve_quality(options: &CompressionOptions) -> u8 {
    if let Some(custom) = options.custom_quality {
        return custom.clamp(10, 100);
    }

    match options.preset.as_str() {
        "extreme" => 55,
        "light" => 90,
        _ => 75,
    }
}

/// Generates a non-destructive output path in the same directory as `source_path`
/// using the provided suffix and an optional override extension.
pub fn resolve_unique_path_with_ext(
    source_path: &Path,
    suffix_label: &str,
    override_ext: Option<&str>,
) -> Result<PathBuf, CompressionError> {
    let parent = source_path.parent().unwrap_or_else(|| Path::new("."));
    let stem = source_path
        .file_stem()
        .and_then(|s| s.to_str())
        .ok_or_else(|| CompressionError::Processing("Invalid source file name.".into()))?;
    let source_ext = source_path.extension().and_then(|e| e.to_str());
    let ext = override_ext.or(source_ext);

    let clean_suffix: String = suffix_label
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .collect();
    let suffix_tag = if clean_suffix.is_empty() {
        "edited".to_string()
    } else {
        clean_suffix
    };

    let expected_ending = format!("-{suffix_tag}");
    let base_stem = if stem.ends_with(&expected_ending) {
        stem.to_string()
    } else {
        format!("{stem}-{suffix_tag}")
    };

    let build_candidate = |suffix: Option<u32>| -> PathBuf {
        let name = match (suffix, ext) {
            (None, Some(e)) => format!("{base_stem}.{e}"),
            (None, None) => base_stem.clone(),
            (Some(n), Some(e)) => format!("{base_stem} ({n}).{e}"),
            (Some(n), None) => format!("{base_stem} ({n})"),
        };
        parent.join(name)
    };

    let first = build_candidate(None);
    if !first.exists() {
        return Ok(first);
    }

    for counter in 1..=9999 {
        let candidate = build_candidate(Some(counter));
        if !candidate.exists() {
            return Ok(candidate);
        }
    }

    Err(CompressionError::Processing(
        "Unable to determine a unique output filename.".into(),
    ))
}

pub fn resolve_unique_suffixed_path(
    source_path: &Path,
    suffix_label: &str,
) -> Result<PathBuf, CompressionError> {
    resolve_unique_path_with_ext(source_path, suffix_label, None)
}

/// Generates a non-destructive output path in the same directory as `source_path`:
/// `report.pdf` -> `report-compressed.pdf`, or `report-compressed (1).pdf` if taken.
pub fn resolve_unique_output_path(source_path: &Path) -> Result<PathBuf, CompressionError> {
    resolve_unique_suffixed_path(source_path, "compressed")
}

/// Creates a unique temporary file path in the destination directory so atomic rename
/// stays on the same filesystem mount.
pub fn build_temp_path(target_path: &Path, task_id: &str) -> PathBuf {
    let parent = target_path.parent().unwrap_or_else(|| Path::new("."));
    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let safe_id: String = task_id
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .take(12)
        .collect();
    parent.join(format!(".kecot-tmp-{safe_id}-{stamp}.part"))
}

/// RAII guard that automatically cleans up a temporary file on error or cancellation.
pub struct TempFileGuard {
    path: PathBuf,
    armed: bool,
}

impl TempFileGuard {
    pub fn new(path: PathBuf) -> Self {
        Self { path, armed: true }
    }

    pub fn path(&self) -> &Path {
        &self.path
    }

    pub fn disarm(&mut self) {
        self.armed = false;
    }
}

impl Drop for TempFileGuard {
    fn drop(&mut self) {
        if self.armed && self.path.exists() {
            let _ = fs::remove_file(&self.path);
        }
    }
}
