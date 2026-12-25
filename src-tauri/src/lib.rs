mod document_storage;
mod document_watcher;
mod mcp_bridge;
mod mcp_registry;
mod webview_capture;
use tauri::Manager;

#[tauri::command]
fn resolve_mcp_request(
    id: String,
    response: serde_json::Value,
    state: tauri::State<'_, mcp_bridge::BridgeState>,
) -> Result<(), String> {
    state.resolve(id, response)
}

#[tauri::command]
fn set_document_session(
    session: serde_json::Value,
    state: tauri::State<'_, mcp_bridge::BridgeState>,
) -> Result<(), String> {
    state.set_document_session(session)
}

#[tauri::command]
fn read_document(path: String) -> Result<String, String> {
    std::fs::read_to_string(path).map_err(|error| error.to_string())
}

#[tauri::command]
fn read_document_at(path: String) -> Result<String, String> {
    document_storage::read_document_at(std::path::Path::new(&path))
}

#[tauri::command]
fn write_document(path: String, contents: String) -> Result<(), String> {
    document_storage::write_atomic(std::path::Path::new(&path), &contents)
}

#[tauri::command]
fn create_document(path: String, contents: String) -> Result<(), String> {
    document_storage::create_document(std::path::Path::new(&path), &contents)
}

#[tauri::command]
fn read_recovery(
    app: tauri::AppHandle,
    state: tauri::State<'_, document_storage::RecoveryState>,
) -> Result<Option<String>, String> {
    let directory = app
        .path()
        .app_config_dir()
        .map_err(|error| error.to_string())?;
    state.run(|| document_storage::read_recovery(&directory))
}

#[tauri::command]
fn write_recovery(
    app: tauri::AppHandle,
    state: tauri::State<'_, document_storage::RecoveryState>,
    contents: String,
) -> Result<(), String> {
    let directory = app
        .path()
        .app_config_dir()
        .map_err(|error| error.to_string())?;
    state.run(|| document_storage::write_recovery(&directory, &contents))
}

#[tauri::command]
fn clear_recovery(
    app: tauri::AppHandle,
    state: tauri::State<'_, document_storage::RecoveryState>,
) -> Result<(), String> {
    let directory = app
        .path()
        .app_config_dir()
        .map_err(|error| error.to_string())?;
    state.run(|| document_storage::clear_recovery(&directory))
}

#[tauri::command]
fn write_png(path: String, bytes: Vec<u8>) -> Result<(), String> {
    document_storage::write_atomic(std::path::Path::new(&path), &bytes)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            read_document,
            read_document_at,
            write_document,
            create_document,
            read_recovery,
            write_recovery,
            clear_recovery,
            write_png,
            resolve_mcp_request,
            set_document_session,
            webview_capture::capture_webview,
            document_watcher::start_watch,
            document_watcher::stop_watch
        ])
        .setup(|app| {
            app.manage(document_storage::RecoveryState::default());
            app.manage(document_watcher::WatchState::default());
            let bridge = mcp_bridge::BridgeState::start(app.handle().clone())
                .map_err(std::io::Error::other)?;
            app.manage(bridge);
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app, event| {
            if let tauri::RunEvent::Exit = event
                && let Some(bridge) = app.try_state::<mcp_bridge::BridgeState>()
            {
                let _ = bridge.cleanup();
            }
            if let tauri::RunEvent::Exit = event
                && let Ok(directory) = app.path().app_config_dir()
                && let Some(state) = app.try_state::<document_storage::RecoveryState>()
            {
                let _ = state.run(|| document_storage::clear_recovery(&directory));
            }
        });
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    // 書き込みの途中で失敗しても元の PNG を残すため、既存のファイルの中身を直接書き換えないことを確かめる。
    #[test]
    fn write_png_replaces_the_file_without_touching_the_original_contents() {
        let dir = std::env::temp_dir().join(format!("nodi-png-{}", uuid::Uuid::new_v4()));
        fs::create_dir(&dir).unwrap();
        let path = dir.join("frame.png");
        let original = dir.join("original.png");
        fs::write(&path, b"original").unwrap();
        fs::hard_link(&path, &original).unwrap();
        write_png(path.to_string_lossy().into_owned(), b"updated".to_vec()).unwrap();
        assert_eq!(fs::read(&path).unwrap(), b"updated");
        assert_eq!(fs::read(&original).unwrap(), b"original");
        assert_eq!(fs::read_dir(&dir).unwrap().count(), 2);
        fs::remove_dir_all(dir).unwrap();
    }
}
