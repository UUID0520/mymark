use crate::encoding::{decode_bytes, encode_string, guess_encoding, FileEncoding};
use crate::filesystem::{
    atomic_write_bytes, clean_path_string, content_sha256_bytes, has_markdown_extension,
    is_same_path, normalize_lexical_path, system_time_ms,
};
use crate::i18n::t;
use crate::markdown::DiskBaseline;
use percent_encoding::percent_decode_str;
use pulldown_cmark::{Event, LinkType, Options, Parser, Tag};
use regex::Regex;
use std::collections::BTreeSet;
use std::fs;
use std::ops::Range;
use std::path::{Component, Path, PathBuf};
use std::sync::LazyLock;
use walkdir::WalkDir;

#[derive(Clone, Copy, PartialEq)]
pub enum ImageChoice {
    Keep,
    Move,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImageEdit {
    pub previous: String,
    pub markdown: String,
    pub saved_markdown: String,
    pub baseline: DiskBaseline,
}

pub struct ImageMove {
    source: PathBuf,
    target: PathBuf,
    raw: Vec<u8>,
    encoding: FileEncoding,
    disk: String,
    pub previous: String,
    pub paths: BTreeSet<String>,
    pub folder: Option<(PathBuf, PathBuf)>,
    pub shared: bool,
    roots: Vec<PathBuf>,
}

struct Reference {
    range: Range<usize>,
    path: PathBuf,
}

// Offsets let us edit just the destination, preserving labels, titles, delimiters and examples.
fn references(text: &str, base: &Path) -> Vec<Reference> {
    static IMG: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r#"(?is)<img\b[^>]*?\ssrc\s*=\s*(?:"([^"]+)"|'([^']+)')"#).unwrap()
    });
    let opts = Options::ENABLE_TABLES
        | Options::ENABLE_FOOTNOTES
        | Options::ENABLE_YAML_STYLE_METADATA_BLOCKS
        | Options::ENABLE_MATH;
    let mut events = Parser::new_ext(text, opts).into_offset_iter();
    let mut refs = Vec::new();
    let mut add = |start: usize, raw: &str| {
        let name = raw.split(['?', '#']).next().unwrap_or_default();
        if name.is_empty() || name.starts_with(['/', '\\']) || name.contains(':') {
            return;
        }
        let decoded = percent_decode_str(name)
            .decode_utf8_lossy()
            .replace('\\', "/");
        if decoded.starts_with('/') || decoded.contains(':') {
            return;
        }
        refs.push(Reference {
            range: start..start + name.len(),
            path: normalize_lexical_path(&base.join(decoded)),
        });
    };
    while let Some((event, span)) = events.next() {
        match event {
            Event::Start(Tag::Image {
                dest_url,
                link_type,
                id,
                ..
            }) => {
                let (offset, raw, delimiter) = if link_type == LinkType::Inline {
                    (span.start, &text[span], "](")
                } else {
                    let Some(def) = events.reference_definitions().get(&id) else {
                        continue;
                    };
                    (def.span.start, &text[def.span.clone()], "]:")
                };
                for (pos, _) in raw.match_indices(delimiter) {
                    let rest = raw[pos + 2..].trim_start();
                    let rest = rest.strip_prefix('<').unwrap_or(rest);
                    if rest.starts_with(dest_url.as_ref()) {
                        add(offset + raw.len() - rest.len(), &dest_url);
                        break;
                    }
                }
            }
            Event::InlineHtml(_) | Event::Html(_) => {
                let raw = &text[span.clone()];
                if raw.trim_start().starts_with("<!--") {
                    continue;
                }
                for cap in IMG.captures_iter(raw) {
                    if let Some(value) = cap.get(1).or_else(|| cap.get(2)) {
                        add(span.start + value.start(), value.as_str());
                    }
                }
            }
            _ => {}
        }
    }
    refs.sort_by_key(|r| r.range.start);
    refs.dedup_by_key(|r| r.range.start);
    refs
}

fn relative_url(from: &Path, to: &Path) -> Result<String, String> {
    let common = from
        .components()
        .zip(to.components())
        .take_while(|(a, b)| a == b)
        .count();
    if common == 0 {
        return Err(t("imageMove.differentDrive"));
    }
    let mut parts = vec!["..".to_string(); from.components().count() - common];
    for part in to.components().skip(common) {
        let s = part
            .as_os_str()
            .to_str()
            .ok_or_else(|| t("imageMove.invalidPath"))?;
        let escaped = s
            .replace('%', "%25")
            .replace(' ', "%20")
            .replace('#', "%23")
            .replace('?', "%3F")
            .replace('(', "%28")
            .replace(')', "%29")
            .replace('"', "%22")
            .replace('\'', "%27")
            .replace('<', "%3C")
            .replace('>', "%3E");
        parts.push(escaped);
    }
    Ok(parts.join("/"))
}

fn dedicated_folder(
    src: &Path,
    dest: &Path,
    template: &str,
    refs: &[Reference],
) -> Option<(PathBuf, PathBuf)> {
    let make = |path: &Path, pattern: &str| {
        let rel = pattern.replace("${filename}", path.file_stem()?.to_str()?);
        if !Path::new(&rel)
            .components()
            .all(|c| matches!(c, Component::Normal(_) | Component::CurDir))
        {
            return None;
        }
        Some(normalize_lexical_path(&path.parent()?.join(rel)))
    };
    for pattern in [template, "${filename}.assets"] {
        if !pattern.contains("${filename}") {
            continue;
        }
        let (Some(old), Some(new)) = (make(src, pattern), make(dest, pattern)) else {
            continue;
        };
        if old == new || dest.starts_with(&old) || !refs.iter().any(|r| r.path.starts_with(&old)) {
            continue;
        }
        if fs::symlink_metadata(&old).is_ok_and(|m| m.is_dir())
            && fs::canonicalize(&old)
                .is_ok_and(|p| is_same_path(&clean_path_string(&p), &clean_path_string(&old)))
        {
            return Some((old, new));
        }
    }
    None
}

fn shared_folder(
    folder: &Path,
    source: &Path,
    roots: &[PathBuf],
    open: &[(PathBuf, String)],
) -> bool {
    let uses = |file: &Path, text: &str| {
        file.parent().is_some_and(|base| {
            references(text, base)
                .iter()
                .any(|r| r.path.starts_with(folder))
        })
    };
    if open
        .iter()
        .any(|(file, text)| file != source && uses(file, text))
    {
        return true;
    }
    let root = roots
        .iter()
        .filter(|p| source.starts_with(p))
        .min_by_key(|p| p.components().count())
        .map(PathBuf::as_path)
        .unwrap_or_else(|| source.parent().unwrap());
    // An unreadable sibling might reference these files. In that case only offer to rebase.
    for entry in WalkDir::new(root).into_iter().filter_entry(|e| {
        !e.file_type().is_dir()
            || !matches!(
                e.file_name().to_str(),
                Some(".git" | "node_modules" | "target")
            )
    }) {
        let Ok(entry) = entry else { return true };
        let path = entry.path();
        if path == source
            || !entry.file_type().is_file()
            || !has_markdown_extension(&path.to_string_lossy())
        {
            continue;
        }
        if path.starts_with(folder) {
            return true;
        }
        let Ok(bytes) = fs::read(path) else {
            return true;
        };
        let Ok(text) = decode_bytes(&bytes, &guess_encoding(&bytes, true)) else {
            return true;
        };
        if uses(path, &text) {
            return true;
        }
    }
    false
}

impl ImageMove {
    pub fn prepare(
        source: &Path,
        target: &Path,
        live: Option<&str>,
        template: &str,
        roots: &[PathBuf],
        open: &[(PathBuf, String)],
    ) -> Result<Option<Self>, String> {
        if !has_markdown_extension(&source.to_string_lossy())
            || !source.is_file()
            || source.is_symlink()
        {
            return Ok(None);
        }
        let base = source.parent().ok_or_else(|| t("imageMove.invalidPath"))?;
        let raw = fs::read(source).map_err(|e| e.to_string())?;
        let encoding = guess_encoding(&raw, true);
        let disk = decode_bytes(&raw, &encoding)?;
        let previous = live.unwrap_or(&disk).to_owned();
        let mut refs = references(&disk, base);
        if previous != disk {
            refs.extend(references(&previous, base));
        }
        if refs.is_empty() {
            return Ok(None);
        }
        let folder = dedicated_folder(source, target, template, &refs);
        let moving = source.parent() != target.parent();
        let paths: BTreeSet<_> = refs
            .iter()
            .filter(|r| {
                moving
                    || folder
                        .as_ref()
                        .is_some_and(|(old, _)| r.path.starts_with(old))
            })
            .map(|r| relative_url(base, &r.path))
            .collect::<Result<_, _>>()?;
        if paths.is_empty() {
            return Ok(None);
        }
        let shared = folder
            .as_ref()
            .is_some_and(|(old, _)| shared_folder(old, source, roots, open));
        Ok(Some(Self {
            source: source.to_owned(),
            target: target.to_owned(),
            raw,
            encoding,
            disk,
            previous,
            paths,
            folder,
            shared,
            roots: roots.to_vec(),
        }))
    }

    pub fn can_move(&self) -> bool {
        !self.shared
            && self.folder.as_ref().is_some_and(|(old, new)| {
                fs::symlink_metadata(old).is_ok_and(|m| m.is_dir())
                    && new.parent().is_some_and(Path::is_dir)
                    && fs::symlink_metadata(new)
                        .is_err_and(|e| e.kind() == std::io::ErrorKind::NotFound)
            })
    }

    pub fn matches_disk(&self, baseline: &DiskBaseline) -> bool {
        baseline.raw_sha256() == Some(&content_sha256_bytes(&self.raw))
    }

    fn rewrite(&self, input: &str, choice: ImageChoice) -> Result<String, String> {
        let old_base = self.source.parent().unwrap();
        let base = self
            .target
            .parent()
            .ok_or_else(|| t("imageMove.invalidPath"))?;
        let mut output = input.to_owned();
        for r in references(input, old_base).into_iter().rev() {
            let mut path = r.path;
            if let (ImageChoice::Move, Some((old, new))) = (choice, &self.folder) {
                if let Ok(tail) = path.strip_prefix(old) {
                    path = new.join(tail);
                }
            }
            let relative = relative_url(base, &path)?;
            let raw = &input[r.range.clone()];
            let decoded = percent_decode_str(raw)
                .decode_utf8_lossy()
                .replace('\\', "/");
            if normalize_lexical_path(&base.join(decoded)) != path {
                let prefix = if raw.starts_with("./") && !relative.starts_with("../") {
                    "./"
                } else {
                    ""
                };
                output.replace_range(r.range, &format!("{prefix}{relative}"));
            }
        }
        Ok(output)
    }

    pub fn execute(
        self,
        choice: ImageChoice,
        move_document: impl FnOnce() -> Result<(), String>,
    ) -> Result<ImageEdit, String> {
        if self.target.try_exists().map_err(|e| e.to_string())?
            || self.target.is_symlink()
            || (choice == ImageChoice::Move && !self.can_move())
        {
            return Err(t("imageMove.conflict"));
        }
        if fs::read(&self.source).map_err(|e| e.to_string())? != self.raw {
            return Err(t("imageMove.changed"));
        }
        let disk = self.rewrite(&self.disk, choice)?;
        let markdown = self.rewrite(&self.previous, choice)?;
        let changed = disk != self.disk;
        if changed && encode_string(&self.disk, &self.encoding)? != self.raw {
            return Err(t("imageMove.encoding"));
        }
        let bytes = if changed {
            encode_string(&disk, &self.encoding)?
        } else {
            self.raw
        };
        let folder = self.folder.filter(|_| choice == ImageChoice::Move);
        if let Some((old, new)) = &folder {
            // Another document can acquire a reference while the confirmation dialog is open.
            if shared_folder(old, &self.source, &self.roots, &[]) {
                return Err(t("imageMove.shared"));
            }
            fs::rename(old, new).map_err(|e| e.to_string())?;
        }
        let mut moved = false;
        let result = move_document().and_then(|()| {
            moved = true;
            if changed {
                atomic_write_bytes(&clean_path_string(&self.target), &bytes)?;
            }
            Ok(())
        });
        if let Err(error) = result {
            let mut errors = vec![error];
            let mut rollback = |from: &Path, to: &Path| {
                if to.exists() || to.is_symlink() {
                    errors.push(format!("{}: {}", t("imageMove.conflict"), to.display()));
                } else if let Err(e) = fs::rename(from, to) {
                    errors.push(format!("{} → {}: {e}", from.display(), to.display()));
                }
            };
            if moved {
                rollback(&self.target, &self.source);
            }
            if let Some((old, new)) = &folder {
                rollback(new, old);
            }
            return Err(errors.join("\n"));
        }
        let baseline = DiskBaseline::Present {
            exists: true,
            size_bytes: bytes.len() as u64,
            mtime_ms: system_time_ms(fs::metadata(&self.target).and_then(|m| m.modified())),
            raw_sha256: content_sha256_bytes(&bytes),
        };
        Ok(ImageEdit {
            previous: self.previous,
            markdown,
            saved_markdown: disk.replace("\r\n", "\n"),
            baseline,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::path::PathBuf;

    struct Fixture {
        root: tempfile::TempDir,
        src: PathBuf,
        dest: PathBuf,
        assets: PathBuf,
    }

    impl Fixture {
        fn new(text: &str) -> Self {
            let root = tempfile::tempdir().unwrap();
            let src = root.path().join("草稿/周报.md");
            let dest = root.path().join("归档/月报.md");
            let assets = src.with_extension("assets");
            fs::create_dir_all(&assets).unwrap();
            fs::create_dir_all(dest.parent().unwrap()).unwrap();
            fs::write(assets.join("图.png"), b"pixels").unwrap();
            fs::write(&src, text).unwrap();
            Self {
                root,
                src,
                dest,
                assets,
            }
        }

        fn plan(&self, live: Option<&str>) -> ImageMove {
            ImageMove::prepare(
                &self.src,
                &self.dest,
                live,
                "assets",
                &[self.root.path().into()],
                &[],
            )
            .unwrap()
            .unwrap()
        }

        fn apply(&self, choice: ImageChoice, live: Option<&str>) -> ImageEdit {
            self.plan(live)
                .execute(choice, || {
                    fs::rename(&self.src, &self.dest).map_err(|e| e.to_string())
                })
                .unwrap()
        }
    }

    #[test]
    fn keep_rebases_only_local_images_and_preserves_disk_format_and_unsaved_text() {
        let text = "\u{feff}![甲](周报.assets/图.png \"示例\")\r\n\r\n![乙](../公共/图.png)\r\n";
        let f = Fixture::new(text);
        let edit = f.apply(ImageChoice::Keep, Some("未保存 ![](周报.assets/图.png)"));
        assert_eq!(
            fs::read_to_string(&f.dest).unwrap(),
            "\u{feff}![甲](../草稿/周报.assets/图.png \"示例\")\r\n\r\n![乙](../公共/图.png)\r\n"
        );
        assert_eq!(edit.markdown, "未保存 ![](../草稿/周报.assets/图.png)");
        assert!(f.assets.join("图.png").exists());
    }

    #[test]
    fn rename_migrates_exclusive_directory_and_updates_reference_images_and_html() {
        let mut f = Fixture::new("![图][pic]\n\n[pic]: <周报.assets/图.png> \"图\"\n\n<img src=\"周报.assets/图.png\" width=\"32\">");
        f.dest = f.src.with_file_name("月报.md");
        f.apply(ImageChoice::Move, None);
        assert_eq!(fs::read_to_string(&f.dest).unwrap(),
            "![图][pic]\n\n[pic]: <月报.assets/图.png> \"图\"\n\n<img src=\"月报.assets/图.png\" width=\"32\">");
        assert!(!f.assets.exists());
        assert_eq!(
            fs::read(f.dest.with_extension("assets").join("图.png")).unwrap(),
            b"pixels"
        );
    }

    #[test]
    fn shared_assets_stay_in_place_when_another_document_uses_them() {
        let f = Fixture::new("![](周报.assets/图.png)");
        fs::write(
            f.dest.with_file_name("其他.md"),
            "![](../草稿/周报.assets/图.png)",
        )
        .unwrap();
        let plan = f.plan(None);
        assert!(plan.shared);
        assert!(!plan.can_move());
        f.apply(ImageChoice::Keep, None);
        assert!(f.assets.join("图.png").exists());
        assert_eq!(
            fs::read_to_string(&f.dest).unwrap(),
            "![](../草稿/周报.assets/图.png)"
        );
    }

    #[test]
    fn a_new_shared_reference_during_confirmation_prevents_migration() {
        let f = Fixture::new("![](周报.assets/图.png)");
        let plan = f.plan(None);
        assert!(plan.can_move());
        fs::write(
            f.dest.with_file_name("新增.md"),
            "![](../草稿/周报.assets/图.png)",
        )
        .unwrap();
        let result = plan.execute(ImageChoice::Move, || panic!("unexpected move"));
        assert!(result.is_err());
        assert!(f.src.exists() && f.assets.join("图.png").exists());
        assert!(!f.dest.exists());
    }

    #[test]
    fn failed_document_move_rolls_back_assets_and_never_overwrites_conflicts() {
        let f = Fixture::new("![](周报.assets/图.png)");
        let original = fs::read(&f.src).unwrap();
        let result = f
            .plan(None)
            .execute(ImageChoice::Move, || Err("locked".into()));
        assert!(result.is_err());
        assert!(f.assets.join("图.png").exists());
        assert_eq!(fs::read(&f.src).unwrap(), original);
        let plan = f.plan(None);
        fs::create_dir(f.dest.with_extension("assets")).unwrap();
        assert!(!f.plan(None).can_move());
        assert!(plan
            .execute(ImageChoice::Move, || panic!("conflict was ignored"))
            .is_err());
        assert!(f.assets.join("图.png").exists());
        assert!(!f.dest.exists());
    }

    #[test]
    fn preview_is_read_only_and_outdated_content_cannot_be_committed() {
        let f = Fixture::new("![](周报.assets/图.png)");
        let plan = f.plan(None);
        assert_eq!(plan.paths.len(), 1);
        assert!(f.src.exists() && f.assets.exists() && !f.dest.exists());
        fs::write(&f.src, "external edit").unwrap();
        assert!(plan
            .execute(ImageChoice::Keep, || panic!("stale edit"))
            .is_err());
        assert_eq!(fs::read_to_string(&f.src).unwrap(), "external edit");
    }

    #[test]
    fn remote_absolute_code_examples_and_ordinary_links_are_untouched() {
        let untouched = "![x](https://example.org/p.jpg) ![](/root/a.png) [link](foo.md) \x60![](x.png)\x60\n\n~~~md\n![](y.png)\n~~~\n";
        let f = Fixture::new(untouched);
        assert!(
            ImageMove::prepare(&f.src, &f.dest, None, "assets", &[], &[])
                .unwrap()
                .is_none()
        );
        fs::write(&f.src, format!("{untouched}\n![](img/a%20b.png?x=1#top)")).unwrap();
        f.apply(ImageChoice::Keep, None);
        assert_eq!(
            fs::read_to_string(&f.dest).unwrap(),
            format!("{untouched}\n![](../草稿/img/a%20b.png?x=1#top)")
        );
    }
}
