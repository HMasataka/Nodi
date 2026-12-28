use atomicwrites::{AtomicFile, OverwriteBehavior};
use std::{
    fs,
    io::{self, Write},
    path::Path,
};

/// 一時ファイルに書き終えてから `path` に置く。途中で失敗しても、元のファイルは変わらない。
pub fn write_atomic_with(
    path: &Path,
    overwrite: OverwriteBehavior,
    write: impl FnOnce(&mut fs::File) -> io::Result<()>,
) -> io::Result<()> {
    AtomicFile::new(path, overwrite)
        .write(write)
        .map_err(io::Error::from)
}

pub fn write_atomic(path: &Path, contents: impl AsRef<[u8]>) -> Result<(), String> {
    write_atomic_with(path, OverwriteBehavior::AllowOverwrite, |file| {
        file.write_all(contents.as_ref())
    })
    .map_err(|error| error.to_string())
}

/// ファイルを削除する。はじめからない場合も成功とする。
pub fn remove_if_exists(path: &Path) -> Result<(), String> {
    match fs::remove_file(path) {
        Err(error) if error.kind() != io::ErrorKind::NotFound => Err(error.to_string()),
        _ => Ok(()),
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
        let result = write_atomic_with(&path, OverwriteBehavior::AllowOverwrite, |file| {
            file.write_all(b"partial")?;
            Err(io::Error::other("disk failure"))
        });
        assert!(result.is_err());
        assert_eq!(fs::read_to_string(&path).unwrap(), "original");
        write_atomic(&path, "updated").unwrap();
        assert_eq!(fs::read_to_string(&path).unwrap(), "updated");
        fs::remove_dir_all(dir).unwrap();
    }
}
