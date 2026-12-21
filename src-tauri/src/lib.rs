pub mod commands;
pub mod compressor;
pub mod models;
pub mod state;
pub mod utils;

use commands::compression::{
    cancel_compression, check_desktop_capabilities, compress_file, inspect_files,
    open_output_folder, read_file_for_fallback, reveal_in_folder, write_edited_pdf,
    write_fallback_output,
};
use state::AppState;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(AppState::default())
        .invoke_handler(tauri::generate_handler![
            check_desktop_capabilities,
            inspect_files,
            compress_file,
            cancel_compression,
            read_file_for_fallback,
            write_fallback_output,
            write_edited_pdf,
            reveal_in_folder,
            open_output_folder,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Kecot desktop application");
}
