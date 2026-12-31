//! 客户端资源清单里预览用得到的那部分。
//!
//! 清单一行一个文件：`res:/路径,<下载路径>,md5,大小,压缩后大小`，路径不分大小写。

use std::collections::{BTreeMap, HashMap, HashSet};

/// 预览会读的目录：模型和配方、背景场景、弹药模型、公用贴图、残骸破洞的贴图、特效、占位徽标和炮台底座。
const FOLDERS: &[&str] = &[
    "res:/dx9/model/",
    "res:/dx9/scene/",
    "res:/dx9/texture/decal/",
    "res:/graphics/generic/",
    "res:/texture/",
    "res:/fisfx/",
    "res:/ui/texture/preview/",
];
const FILES: &[&str] = &[
    "res:/ui/texture/defaultalliance.dds",
    "res:/ui/texture/defaultcorporation.dds",
];
/// 配方、模型、贴图、体积云。声音、视频和别的界面图片都不转发。
const EXTENSIONS: &[&str] = &[".black", ".gr2", ".dds", ".vta"];

/// 目录里的文件：文件名 → (下载路径, 压缩后多少字节)。
pub type Folder = BTreeMap<String, (String, u64)>;

#[derive(Debug, Default)]
pub struct Index {
    pub build: String,
    folders: HashMap<String, Folder>,
    files: HashSet<String>,
}

fn allowed(path: &str) -> bool {
    EXTENSIONS.iter().any(|end| path.ends_with(end))
        && (FOLDERS.iter().any(|folder| path.starts_with(folder)) || FILES.contains(&path))
}

/// 下载路径要拼进网址和本机目录，只认“两位目录/哈希名”。
pub fn is_download_path(value: &str) -> bool {
    value.split_once('/').is_some_and(|(folder, name)| {
        folder.len() == 2
            && folder.bytes().all(|b| b.is_ascii_hexdigit())
            && (16..=80).contains(&name.len())
            && name.bytes().all(|b| b.is_ascii_hexdigit() || b == b'_')
    })
}

impl Index {
    pub fn parse(build: &str, text: &str) -> Self {
        let mut index = Self {
            build: build.to_owned(),
            ..Self::default()
        };
        for line in text.lines() {
            let mut fields = line.trim().split(',');
            let (Some(path), Some(file)) = (fields.next(), fields.next()) else {
                continue;
            };
            let path = path.to_ascii_lowercase();
            if !allowed(&path) || !is_download_path(file) {
                continue;
            }
            let packed = fields.nth(2).and_then(|n| n.parse().ok()).unwrap_or(0);
            let Some((folder, name)) = path.rsplit_once('/') else {
                continue;
            };
            index
                .folders
                .entry(folder.to_owned())
                .or_default()
                .insert(name.to_owned(), (file.to_owned(), packed));
            index.files.insert(file.to_owned());
        }
        index
    }

    /// 存回清单的格式，重启后直接读，不用再下载整份。
    pub fn to_text(&self) -> String {
        let mut text = String::new();
        for (folder, files) in &self.folders {
            for (name, (file, packed)) in files {
                text.push_str(&format!("{folder}/{name},{file},,,{packed}\n"));
            }
        }
        text
    }

    pub fn folder(&self, path: &str) -> Option<&Folder> {
        self.folders
            .get(path.trim_end_matches('/').to_ascii_lowercase().as_str())
    }

    pub fn has(&self, file: &str) -> bool {
        self.files.contains(file)
    }

    pub fn len(&self) -> usize {
        self.files.len()
    }

    pub fn is_empty(&self) -> bool {
        self.files.is_empty()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const A: &str = "0a/0a11223344556677_00112233445566778899aabbccddeeff";
    const B: &str = "0b/0b11223344556677_00112233445566778899aabbccddeeff";

    fn index() -> Index {
        Index::parse(
            "7",
            &format!(
                "res:/dx9/Model/Ship/a.gr2,{A},x,100,40\r\n\
                 res:/dx9/model/ship/b.dds,{B},x,10,9\n\
                 res:/dx9/model/ship/readme.txt,{A},x,1,1\n\
                 res:/dx9/texture/decal/inside_cube.dds,{A},x,1,1\n\
                 res:/dx9/texture/other/a.dds,{A},x,1,1\n\
                 res:/audio/a.dds,{A},x,1,1\n\
                 res:/ui/texture/icons/a.dds,{A},x,1,1\n\
                 res:/ui/texture/DefaultAlliance.dds,{B},x,10,9\n\
                 res:/fisfx/vdb/unique/damagedgate/a_lowdetail.vta,{A},x,1,1\n\
                 res:/dx9/model/ship/c.dds,../../etc/passwd,x,1,1\n\
                 broken\n"
            ),
        )
    }

    #[test]
    fn keeps_only_what_the_preview_reads() {
        let index = index();
        let folder = index.folder("res:/DX9/model/ship/").unwrap();
        assert_eq!(folder.len(), 2);
        assert_eq!(folder["a.gr2"], (A.to_owned(), 40));
        assert_eq!(index.folder("res:/dx9/texture/decal").unwrap().len(), 1);
        assert!(index.folder("res:/dx9/texture/other").is_none());
        assert!(index.folder("res:/audio").is_none());
        assert!(index.folder("res:/ui/texture/icons").is_none());
        assert_eq!(
            index
                .folder("res:/fisfx/vdb/unique/damagedgate")
                .unwrap()
                .len(),
            1
        );
        assert_eq!(index.folder("res:/ui/texture").unwrap().len(), 1);
        assert!(index.has(A) && index.has(B));
        assert_eq!(index.len(), 2);
    }

    #[test]
    fn survives_being_saved() {
        let index = index();
        let again = Index::parse("7", &index.to_text());
        assert_eq!(
            again.folder("res:/dx9/model/ship"),
            index.folder("res:/dx9/model/ship")
        );
        assert_eq!(again.len(), index.len());
    }

    #[test]
    fn download_paths_are_strict() {
        assert!(is_download_path(A));
        for bad in [
            "",
            "0a",
            "0a/",
            "0a/..",
            "../0a11223344556677",
            "0a/0a11223344556677/x",
            "0a/0a1122334455667g",
            "0a\\0a11223344556677",
        ] {
            assert!(!is_download_path(bad), "{bad}");
        }
    }
}
