use serde::{Deserialize, Serialize};
use thiserror::Error;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompressionOptions {
    pub preset: String,
    pub custom_quality: Option<u8>,
    #[serde(default)]
    pub rasterize_pdf: bool,
    #[serde(default)]
    pub target_size_kb: Option<u64>,
    #[serde(default)]
    pub image_output_format: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProgressPayload {
    pub id: String,
    pub progress: u8,
    pub stage: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeCompressionResult {
    pub output_name: String,
    pub output_path: String,
    pub original_size: u64,
    pub compressed_size: u64,
    pub already_optimized: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopCapabilities {
    pub ghostscript_available: bool,
    pub ghostscript_path: Option<String>,
    pub ghostscript_source: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeFileInfo {
    pub source_path: String,
    pub name: String,
    pub size: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CommandErrorPayload {
    pub code: String,
    pub message: String,
}

#[derive(Debug, Error)]
pub enum CompressionError {
    #[error("Compression cancelled by user")]
    Cancelled,

    #[error("Ghostscript was not found on this system. Install Ghostscript or bundle it with the app to use native PDF compression.")]
    GhostscriptNotFound,

    #[error("Unsupported file category or format: {0}")]
    UnsupportedFormat(String),

    #[error("I/O error: {0}")]
    Io(#[from] std::io::Error),

    #[error("{0}")]
    Processing(String),
}

impl CompressionError {
    pub fn to_payload(&self) -> CommandErrorPayload {
        let code = match self {
            CompressionError::Cancelled => "CANCELLED",
            CompressionError::GhostscriptNotFound => "GS_NOT_FOUND",
            CompressionError::UnsupportedFormat(_) => "UNSUPPORTED_FORMAT",
            CompressionError::Io(_) => "IO_ERROR",
            CompressionError::Processing(_) => "PROCESSING_ERROR",
        };

        CommandErrorPayload {
            code: code.to_string(),
            message: self.to_string(),
        }
    }
}

impl From<CompressionError> for String {
    fn from(err: CompressionError) -> Self {
        serde_json::to_string(&err.to_payload()).unwrap_or_else(|_| err.to_string())
    }
}
