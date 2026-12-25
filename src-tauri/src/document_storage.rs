use atomicwrites::{AtomicFile, OverwriteBehavior};
use std::{
    fs,
    io::{self, Write},
    path::{Path, PathBuf},
    sync::Mutex,
};

const RECOVERY_FILE: &str = "document-recovery.json";

#[derive(Default)]
pub struct RecoveryState(Mutex<()>);

impl RecoveryState {
    pub fn run<T>(&self, operation: impl FnOnce() -> Result<T, String>) -> Result<T, String> {
        let _guard = self.0.lock().map_err(|error| error.to_string())?;
        operation()
    }
}

fn write_atomic_with<F>(path: &Path, write: F) -> Result<(), String>
where
    F: FnOnce(&mut fs::File) -> io::Result<()>,
{
    AtomicFile::new(path, OverwriteBehavior::AllowOverwrite)
        .write(write)
        .map_err(|error| error.to_string())
}

pub fn write_atomic(path: &Path, contents: impl AsRef<[u8]>) -> Result<(), String> {
    write_atomic_with(path, |file| file.write_all(contents.as_ref()))
}

/// 新しい `.nodi` ファイルを作る。同じ名前のファイルがあれば、上書きせずに失敗する。
pub fn create_document(path: &Path, contents: &str) -> Result<(), String> {
    check_document_path(path)?;
    if !path.parent().is_some_and(Path::is_dir) {
        return Err("保存先のフォルダがありません".into());
    }
    AtomicFile::new(path, OverwriteBehavior::DisallowOverwrite)
        .write(|file| file.write_all(contents.as_bytes()))
        .map_err(io::Error::from)
        .map_err(|error| match error.kind() {
            io::ErrorKind::AlreadyExists => {
                "同じ名前のファイルがあるため、上書きしていません".into()
            }
            _ => error.to_string(),
        })
}

/// 画面で選ばずにパスで指定された文書を読む。
pub fn read_document_at(path: &Path) -> Result<String, String> {
    check_document_path(path)?;
    fs::read_to_string(path).map_err(|error| error.to_string())
}

/// 画面で選んでいないパスは、アプリの作業フォルダに左右されず、文書以外のファイルを指さないものだけを受け付ける。
fn check_document_path(path: &Path) -> Result<(), String> {
    if !path.is_absolute() {
        return Err("Nodi が動いている OS での絶対パスを指定してください".into());
    }
    if !path
        .extension()
        .is_some_and(|extension| extension.eq_ignore_ascii_case("nodi"))
    {
        return Err("拡張子が .nodi のパスを指定してください".into());
    }
    Ok(())
}

fn recovery_path(config_dir: &Path) -> PathBuf {
    config_dir.join(RECOVERY_FILE)
}

pub fn read_recovery(config_dir: &Path) -> Result<Option<String>, String> {
    match fs::read_to_string(recovery_path(config_dir)) {
        Ok(contents) => Ok(Some(contents)),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error.to_string()),
    }
}

pub fn write_recovery(config_dir: &Path, contents: &str) -> Result<(), String> {
    fs::create_dir_all(config_dir).map_err(|error| error.to_string())?;
    write_atomic(&recovery_path(config_dir), contents)
}

pub fn clear_recovery(config_dir: &Path) -> Result<(), String> {
    match fs::remove_file(recovery_path(config_dir)) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(error.to_string()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn failed_write_keeps_existing_document() {
        let dir = std::env::temp_dir().join(format!("nodi-atomic-{}", uuid::Uuid::new_v4()));
        fs::create_dir(&dir).unwrap();
        let path = dir.join("design.nodi");
        write_atomic(&path, "original").unwrap();
        let result = write_atomic_with(&path, |file| {
            file.write_all(b"partial")?;
            Err(io::Error::other("disk failure"))
        });
        assert!(result.is_err());
        assert_eq!(fs::read_to_string(&path).unwrap(), "original");
        write_atomic(&path, "updated").unwrap();
        assert_eq!(fs::read_to_string(&path).unwrap(), "updated");
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn create_document_never_overwrites_an_existing_file() {
        let dir = std::env::temp_dir().join(format!("nodi-create-{}", uuid::Uuid::new_v4()));
        fs::create_dir(&dir).unwrap();
        let path = dir.join("design.nodi");
        create_document(&path, "first").unwrap();
        assert!(
            create_document(&path, "second")
                .unwrap_err()
                .contains("同じ名前")
        );
        assert_eq!(fs::read_to_string(&path).unwrap(), "first");
        assert_eq!(fs::read_dir(&dir).unwrap().count(), 1);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn create_document_rejects_unusable_paths() {
        let dir = std::env::temp_dir().join(format!("nodi-paths-{}", uuid::Uuid::new_v4()));
        fs::create_dir(&dir).unwrap();
        let cases = [
            (PathBuf::from("design.nodi"), "絶対パス"),
            (dir.join("design.json"), "拡張子"),
            (dir.join(".nodi"), "拡張子"),
            (
                dir.join("missing").join("design.nodi"),
                "フォルダがありません",
            ),
        ];
        for (path, message) in cases {
            assert!(create_document(&path, "").unwrap_err().contains(message));
        }
        assert!(
            read_document_at(Path::new("design.nodi"))
                .unwrap_err()
                .contains("絶対パス")
        );
        assert!(
            read_document_at(&dir.join("design.json"))
                .unwrap_err()
                .contains("拡張子")
        );
        assert_eq!(fs::read_dir(&dir).unwrap().count(), 0);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn recovery_survives_until_normal_exit_clears_it() {
        let dir = std::env::temp_dir().join(format!("nodi-recovery-{}", uuid::Uuid::new_v4()));
        let state = RecoveryState::default();
        assert_eq!(read_recovery(&dir).unwrap(), None);
        state.run(|| write_recovery(&dir, "unsaved")).unwrap();
        assert_eq!(read_recovery(&dir).unwrap().as_deref(), Some("unsaved"));
        state.run(|| clear_recovery(&dir)).unwrap();
        assert_eq!(read_recovery(&dir).unwrap(), None);
        clear_recovery(&dir).unwrap();
        fs::remove_dir_all(dir).unwrap();
    }
}
