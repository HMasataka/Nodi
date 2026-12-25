use std::{
    collections::HashMap,
    io::Read,
    sync::{Arc, Mutex, mpsc},
    time::Duration,
};
use tauri::{AppHandle, Emitter, Manager};
use tiny_http::{Method, Response, Server, StatusCode};

/// MCP からのリクエスト本文の上限。埋め込むフォント（data URI で 16,000,000 文字まで）を送れるよう余裕を持たせる。
const MAX_REQUEST_BYTES: usize = 20_000_000;

// 失敗の種類。MCP サーバーは TARGET_UNAVAILABLE のときだけ接続先の選択を外す。
const TARGET_UNAVAILABLE: &str = "target_unavailable";
const REQUEST_TOO_LARGE: &str = "request_too_large";
const INVALID_REQUEST: &str = "invalid_request";

fn failure(status: u16, code: &str, error: &str) -> (u16, serde_json::Value) {
    (
        status,
        serde_json::json!({ "ok": false, "code": code, "error": error }),
    )
}

#[derive(Clone)]
pub struct BridgeState {
    pending: Arc<Mutex<HashMap<String, mpsc::Sender<serde_json::Value>>>>,
    registration: Arc<crate::mcp_registry::Registration>,
}

impl BridgeState {
    pub fn start(app: AppHandle) -> Result<Self, String> {
        let server = Server::http("127.0.0.1:0").map_err(|error| error.to_string())?;
        let port = server
            .server_addr()
            .to_ip()
            .ok_or("MCP ブリッジのポートを取得できません")?
            .port();
        let token = uuid::Uuid::new_v4().to_string();
        let directory = app
            .path()
            .app_config_dir()
            .map_err(|error| error.to_string())?;
        let registration = crate::mcp_registry::Registration::create(&directory, port, &token)?;

        let state = Self {
            pending: Arc::new(Mutex::new(HashMap::new())),
            registration: Arc::new(registration),
        };
        let bridge = state.clone();
        std::thread::spawn(move || {
            bridge.serve(&server, &token, |request| {
                app.emit("nodi:mcp-request", request).is_ok()
            });
        });
        Ok(state)
    }

    /// 要求を受け続ける。`emit` は要求をエディタに渡し、渡せたかを返す。
    fn serve(&self, server: &Server, token: &str, emit: impl Fn(serde_json::Value) -> bool) {
        for mut request in server.incoming_requests() {
            let reply = self.handle(&emit, token, &mut request);
            let response =
                Response::from_string(reply.1.to_string()).with_status_code(StatusCode(reply.0));
            let _ = request.respond(response);
        }
    }

    pub fn cleanup(&self) -> Result<(), String> {
        self.registration.remove()
    }

    fn handle(
        &self,
        emit: &impl Fn(serde_json::Value) -> bool,
        token: &str,
        request: &mut tiny_http::Request,
    ) -> (u16, serde_json::Value) {
        if request.method() != &Method::Post
            || !request
                .headers()
                .iter()
                .any(|header| header.field.equiv("X-Nodi-Token") && header.value.as_str() == token)
        {
            return failure(403, TARGET_UNAVAILABLE, "接続が許可されていません");
        }
        let mut body = Vec::new();
        if request
            .as_reader()
            .take(MAX_REQUEST_BYTES as u64 + 1)
            .read_to_end(&mut body)
            .is_err()
        {
            return failure(400, INVALID_REQUEST, "リクエストを読み取れません");
        }
        if body.len() > MAX_REQUEST_BYTES {
            return failure(413, REQUEST_TOO_LARGE, "リクエストが大きすぎます");
        }
        let Ok(payload) = serde_json::from_slice::<serde_json::Value>(&body) else {
            return failure(400, INVALID_REQUEST, "JSON を読み取れません");
        };
        if payload["instanceId"].as_str() != Some(self.registration.instance_id.as_str()) {
            return failure(409, TARGET_UNAVAILABLE, "対象のアプリが一致しません");
        }
        let id = uuid::Uuid::new_v4().to_string();
        let (sender, receiver) = mpsc::channel();
        let Ok(mut pending) = self.pending.lock() else {
            return failure(500, TARGET_UNAVAILABLE, "ブリッジを利用できません");
        };
        pending.insert(id.clone(), sender);
        drop(pending);
        if !emit(
            serde_json::json!({ "id": id, "method": payload["method"], "args": payload["args"], "documentSessionId": payload["documentSessionId"] }),
        ) {
            self.pending
                .lock()
                .ok()
                .map(|mut pending| pending.remove(&id));
            return failure(503, TARGET_UNAVAILABLE, "エディタに接続できません");
        }
        match receiver.recv_timeout(Duration::from_secs(15)) {
            Ok(mut response) => {
                if payload["method"] == "get_instance_info" && response["ok"] == true {
                    response["data"]["instanceId"] =
                        serde_json::json!(self.registration.instance_id);
                    response["data"]["pid"] = serde_json::json!(std::process::id());
                }
                (200, response)
            }
            Err(_) => {
                self.pending
                    .lock()
                    .ok()
                    .map(|mut pending| pending.remove(&id));
                failure(504, TARGET_UNAVAILABLE, "エディタから応答がありません")
            }
        }
    }

    pub fn resolve(&self, id: String, response: serde_json::Value) -> Result<(), String> {
        let sender = self
            .pending
            .lock()
            .map_err(|error| error.to_string())?
            .remove(&id)
            .ok_or("期限切れのリクエストです")?;
        sender.send(response).map_err(|error| error.to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{io::Write, net::TcpStream};

    const TOKEN: &str = "test-token";

    /// 本物の HTTP サーバーでブリッジを動かす。`editor` は画面の代わりに要求を受け、応答を返す。
    fn start_bridge(
        editor: impl Fn(&BridgeState, serde_json::Value) + Send + 'static,
    ) -> (u16, BridgeState, std::path::PathBuf) {
        let directory = std::env::temp_dir().join(format!("nodi-bridge-{}", uuid::Uuid::new_v4()));
        let server = Server::http("127.0.0.1:0").unwrap();
        let port = server.server_addr().to_ip().unwrap().port();
        let registration =
            crate::mcp_registry::Registration::create(&directory, port, TOKEN).unwrap();
        let state = BridgeState {
            pending: Arc::new(Mutex::new(HashMap::new())),
            registration: Arc::new(registration),
        };
        let bridge = state.clone();
        std::thread::spawn(move || {
            let editor_bridge = bridge.clone();
            bridge.serve(&server, TOKEN, move |request| {
                editor(&editor_bridge, request);
                true
            });
        });
        (port, state, directory)
    }

    fn reply_ok(bridge: &BridgeState, request: serde_json::Value) {
        let id = request["id"].as_str().unwrap().to_string();
        let response = serde_json::json!({ "ok": true, "data": { "method": request["method"] } });
        bridge.resolve(id, response).unwrap();
    }

    fn post(port: u16, token: &str, body: &[u8]) -> (u16, serde_json::Value) {
        let mut stream = TcpStream::connect(("127.0.0.1", port)).unwrap();
        write!(
            stream,
            "POST / HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\nX-Nodi-Token: {token}\r\nContent-Length: {}\r\n\r\n",
            body.len()
        )
        .unwrap();
        stream.write_all(body).unwrap();
        let mut response = String::new();
        stream.read_to_string(&mut response).unwrap();
        let status = response.split(' ').nth(1).unwrap().parse().unwrap();
        let (_, contents) = response.split_once("\r\n\r\n").unwrap();
        (status, serde_json::from_str(contents).unwrap())
    }

    fn request_body(bridge: &BridgeState, method: &str) -> Vec<u8> {
        serde_json::json!({ "instanceId": bridge.registration.instance_id, "method": method, "args": {} })
            .to_string()
            .into_bytes()
    }

    #[test]
    fn rejections_tell_whether_the_target_is_unavailable() {
        let (port, bridge, directory) = start_bridge(reply_ok);
        let oversized = vec![b' '; MAX_REQUEST_BYTES + 5_000_000];
        let other_app = br#"{"instanceId":"other","method":"get_state"}"#;
        let cases: [(&str, &[u8], u16, &str, &str); 5] = [
            (TOKEN, &oversized, 413, "request_too_large", "大きすぎます"),
            (
                TOKEN,
                b"{\"name\":\"\xff\"}",
                400,
                "invalid_request",
                "JSON",
            ),
            (TOKEN, b"{", 400, "invalid_request", "JSON"),
            ("wrong", b"{}", 403, "target_unavailable", "許可"),
            (TOKEN, other_app, 409, "target_unavailable", "一致しません"),
        ];
        for (token, body, status, code, message) in cases {
            let (actual_status, response) = post(port, token, body);
            assert_eq!(
                (actual_status, response["code"].as_str()),
                (status, Some(code))
            );
            assert_eq!(response["ok"], false);
            assert!(response["error"].as_str().unwrap().contains(message));
        }
        let (status, response) = post(port, TOKEN, &request_body(&bridge, "get_state"));
        assert_eq!((status, &response["ok"]), (200, &serde_json::json!(true)));
        std::fs::remove_dir_all(directory).unwrap();
    }
}
