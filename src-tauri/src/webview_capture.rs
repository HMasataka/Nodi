use std::{sync::mpsc, time::Duration};

/// OS の撮影が終わるのを待つ上限。MCP の応答の上限（15 秒）より短くし、待ちすぎたことを撮影の失敗として返す。
const CAPTURE_TIMEOUT: Duration = Duration::from_secs(10);

type CaptureResult = Result<Vec<u8>, String>;

/// 呼び出し元の WebView に今表示している内容を、OS の WebView の撮影機能で PNG にする。
/// 撮るのは WebView 全体で、キャンバスの切り出しはフロントエンドで行う。
#[tauri::command]
pub async fn capture_webview(webview: tauri::Webview) -> Result<tauri::ipc::Response, String> {
    let (sender, receiver) = mpsc::channel::<CaptureResult>();
    start_capture(&webview, sender)?;
    let png = tauri::async_runtime::spawn_blocking(move || {
        receiver
            .recv_timeout(CAPTURE_TIMEOUT)
            .map_err(|_| "編集画面の撮影が終わりませんでした".to_string())?
    })
    .await
    .map_err(|error| error.to_string())??;
    Ok(tauri::ipc::Response::new(png))
}

#[cfg(windows)]
fn start_capture(
    webview: &tauri::Webview,
    sender: mpsc::Sender<CaptureResult>,
) -> Result<(), String> {
    webview
        .with_webview(move |platform| {
            // with_webview の処理は UI のスレッドで動く。撮影の完了もこのスレッドへ通知される。
            if let Err(error) =
                windows_capture::capture_preview(&platform.controller(), sender.clone())
            {
                let _ = sender.send(Err(error.message()));
            }
        })
        .map_err(|error| error.to_string())
}

#[cfg(not(windows))]
fn start_capture(
    _webview: &tauri::Webview,
    _sender: mpsc::Sender<CaptureResult>,
) -> Result<(), String> {
    Err("この OS では編集画面を撮影できません（対応しているのは Windows）".to_string())
}

#[cfg(windows)]
mod windows_capture {
    use std::sync::mpsc;

    use webview2_com::{
        CapturePreviewCompletedHandler,
        Microsoft::Web::WebView2::Win32::{
            COREWEBVIEW2_CAPTURE_PREVIEW_IMAGE_FORMAT_PNG, ICoreWebView2Controller,
        },
    };
    use windows::Win32::{
        Foundation::E_OUTOFMEMORY,
        System::Com::IStream,
        UI::Shell::{IStream_Read, IStream_Reset, IStream_Size, SHCreateMemStream},
    };

    use super::CaptureResult;

    pub fn capture_preview(
        controller: &ICoreWebView2Controller,
        sender: mpsc::Sender<CaptureResult>,
    ) -> windows::core::Result<()> {
        unsafe {
            let webview = controller.CoreWebView2()?;
            let stream =
                SHCreateMemStream(None).ok_or_else(|| windows::core::Error::from(E_OUTOFMEMORY))?;
            let written = stream.clone();
            let handler = CapturePreviewCompletedHandler::create(Box::new(move |result| {
                let png = result
                    .and_then(|()| read_all(&written))
                    .map_err(|error| error.message());
                let _ = sender.send(png);
                Ok(())
            }));
            webview.CapturePreview(
                COREWEBVIEW2_CAPTURE_PREVIEW_IMAGE_FORMAT_PNG,
                &stream,
                &handler,
            )
        }
    }

    fn read_all(stream: &IStream) -> windows::core::Result<Vec<u8>> {
        unsafe {
            let size = IStream_Size(stream)?;
            let length =
                u32::try_from(size).map_err(|_| windows::core::Error::from(E_OUTOFMEMORY))?;
            let mut bytes = vec![0u8; length as usize];
            IStream_Reset(stream)?;
            IStream_Read(stream, bytes.as_mut_ptr().cast(), length)?;
            Ok(bytes)
        }
    }
}
