use crate::encoding::{decode_bytes, encode_string, guess_encoding, FileEncoding};
use crate::filesystem::{
    atomic_write_bytes, clean_path_string, content_sha256_bytes, has_markdown_extension,
    is_same_path, move_path_no_overwrite, normalize_lexical_path,
    system_time_ms,
};
use crate::i18n::t;
use crate::markdown::DiskBaseline;
use percent_encoding::percent_decode_str;
use pulldown_cmark::{Event, LinkType, Options, Parser, Tag};
use regex::Regex;
use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::io::{self, Write};
use std::ops::Range;
use std::path::{Path, PathBuf};
use std::sync::LazyLock;
use tempfile::NamedTempFile;
use walkdir::WalkDir;

#[derive(Clone, Copy, PartialEq)]
pub enum ImageChoice {
    Keep,
    Move,
    Copy,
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
    pub filename_assets: bool,
    roots: Vec<PathBuf>,
}

enum FolderPlan {
    Detect,
    Restore(Option<(PathBuf, PathBuf)>),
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

fn filename_assets_folder(
    src: &Path,
    dest: &Path,
    refs: &[Reference],
    roots: &[PathBuf],
) -> Option<(PathBuf, PathBuf)> {
    let parent = src.parent()?;
    let old_name = format!("{}-assets", src.file_stem()?.to_str()?);
    let (old_base, old) = parent.ancestors().find_map(|base| {
        let folder = base.join(&old_name);
        if refs.iter().any(|r| r.path.starts_with(&folder)) && is_local_directory(&folder) {
            return Some((base, folder));
        }
        None
    })?;
    let new_base = if old_base == parent {
        dest.parent()?
    } else {
        roots.iter()
            .find(|root| dest.starts_with(root))
            .map(PathBuf::as_path)
            .or_else(|| dest.starts_with(old_base).then_some(old_base))
            .unwrap_or(dest.parent()?)
    };
    let new = new_base.join(format!("{}-assets", dest.file_stem()?.to_str()?));
    (!dest.starts_with(&old)).then_some((old, new))
}

fn is_local_directory(folder: &Path) -> bool {
    fs::symlink_metadata(folder).is_ok_and(|m| m.is_dir())
        && fs::canonicalize(folder)
            .is_ok_and(|p| is_same_path(&clean_path_string(&p), &clean_path_string(folder)))
}

fn typora_image_folder(src: &Path, dest: &Path, refs: &[Reference]) -> Option<(PathBuf, PathBuf)> {
    let old = src.with_extension("assets");
    let new = dest.with_extension("assets");
    (old != new
        && !dest.starts_with(&old)
        && is_local_directory(&old)
        && refs.iter().any(|r| r.path.starts_with(&old)))
        .then_some((old, new))
}

fn copy_asset(source: &Path, destination: &Path) -> Result<PathBuf, String> {
    let parent = destination
        .parent()
        .ok_or_else(|| t("imageMove.invalidPath"))?;
    let stem = destination
        .file_stem()
        .ok_or_else(|| t("imageMove.invalidPath"))?;
    if !fs::symlink_metadata(source).is_ok_and(|m| m.is_file())
        || !source.parent().is_some_and(is_local_directory)
    {
        return Err(format!("{}: {}", t("imageMove.invalidPath"), source.display()));
    }
    fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    if !is_local_directory(parent) {
        return Err(t("imageMove.invalidPath"));
    }
    let bytes = fs::read(source).map_err(|error| error.to_string())?;
    let mut staged = NamedTempFile::new_in(parent).map_err(|error| error.to_string())?;
    staged.write_all(&bytes).map_err(|error| error.to_string())?;
    staged.as_file().sync_all().map_err(|error| error.to_string())?;
    let mut output = destination.to_owned();
    for index in 2..=10_000 {
        let written = staged.persist_noclobber(&output);
        match written {
            Ok(_) => return Ok(output),
            Err(error) if error.error.kind() == io::ErrorKind::AlreadyExists => {
                if fs::symlink_metadata(&output).is_ok_and(|m| m.is_file() && m.len() == bytes.len() as u64)
                    && fs::read(&output).is_ok_and(|existing| existing == bytes)
                {
                    return Ok(output);
                }
                staged = error.file;
                let mut name = stem.to_os_string();
                name.push(format!("-{index}"));
                if let Some(extension) = destination.extension() {
                    name.push(".");
                    name.push(extension);
                }
                output = parent.join(name);
            }
            Err(error) => return Err(error.error.to_string()),
        }
    }
    Err(t("imageMove.conflict"))
}

fn copy_assets(
    paths: impl IntoIterator<Item = PathBuf>,
    (source, destination): &(PathBuf, PathBuf),
) -> Result<BTreeMap<PathBuf, PathBuf>, String> {
    let paths: BTreeSet<_> = paths
        .into_iter()
        .filter(|path| path.starts_with(source))
        .collect();
    paths
        .into_iter()
        .map(|path| {
            let tail = path.strip_prefix(source).map_err(|_| t("imageMove.invalidPath"))?;
            let copied = copy_asset(&path, &destination.join(tail))?;
            Ok((path, copied))
        })
        .collect()
}

fn rewrite_references(
    input: &str,
    old_base: &Path,
    new_base: &Path,
    moved: Option<&(PathBuf, PathBuf)>,
    copied: &BTreeMap<PathBuf, PathBuf>,
) -> Result<String, String> {
    let mut output = input.to_owned();
    for reference in references(input, old_base).into_iter().rev() {
        let mut path = reference.path;
        if let Some(copy) = copied.get(&path) {
            path = copy.clone();
        } else if let Some((old, new)) = moved {
            if let Ok(tail) = path.strip_prefix(old) {
                path = new.join(tail);
            }
        }
        let raw = &input[reference.range.clone()];
        let decoded = percent_decode_str(raw).decode_utf8_lossy().replace('\\', "/");
        if normalize_lexical_path(&new_base.join(decoded)) != path {
            let relative = relative_url(new_base, &path)?;
            let prefix = if raw.starts_with("./") && !relative.starts_with("../") {
                "./"
            } else {
                ""
            };
            output.replace_range(reference.range, &format!("{prefix}{relative}"));
        }
    }
    Ok(output)
}

pub fn copy_filename_assets(
    source: &Path,
    target: &Path,
    markdown: &str,
    roots: &[PathBuf],
) -> Result<String, String> {
    let source_base = source.parent().ok_or_else(|| t("imageMove.invalidPath"))?;
    let refs = references(markdown, source_base);
    let Some(folder) = filename_assets_folder(source, target, &refs, roots) else {
        return Ok(markdown.to_owned());
    };
    let target_base = target.parent().ok_or_else(|| t("imageMove.invalidPath"))?;
    if folder.0 == folder.1 {
        return rewrite_references(markdown, source_base, target_base, None, &BTreeMap::new());
    }
    let paths = WalkDir::new(&folder.0)
        .into_iter()
        .filter_map(|entry| match entry {
            Ok(entry) if entry.file_type().is_file() => Some(Ok(entry.into_path())),
            Ok(_) => None,
            Err(error) => Some(Err(error.to_string())),
        })
        .collect::<Result<Vec<_>, _>>()?;
    let copied = copy_assets(paths, &folder)?;
    rewrite_references(markdown, source_base, target_base, None, &copied)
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
    let Some(root) = roots
        .iter()
        .filter(|p| source.starts_with(p) && folder.starts_with(p))
        .min_by_key(|p| p.components().count())
        .map(PathBuf::as_path)
        .or_else(|| source.parent().filter(|parent| folder.starts_with(parent)))
    else {
        // A directory above the open project can serve documents outside the scan.
        return true;
    };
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
        roots: &[PathBuf],
        open: &[(PathBuf, String)],
    ) -> Result<Option<Self>, String> {
        Self::prepare_with_folder(source, target, live, FolderPlan::Detect, roots, open)
    }

    pub fn prepare_undo(
        source: &Path,
        target: &Path,
        live: Option<&str>,
        folder: Option<(PathBuf, PathBuf)>,
        roots: &[PathBuf],
        open: &[(PathBuf, String)],
    ) -> Result<Option<Self>, String> {
        Self::prepare_with_folder(source, target, live, FolderPlan::Restore(folder), roots, open)
    }

    fn prepare_with_folder(
        source: &Path,
        target: &Path,
        live: Option<&str>,
        folder_plan: FolderPlan,
        roots: &[PathBuf],
        open: &[(PathBuf, String)],
    ) -> Result<Option<Self>, String> {
        let markdown_path = match &folder_plan {
            FolderPlan::Detect => source,
            FolderPlan::Restore(_) => target,
        };
        if !has_markdown_extension(&markdown_path.to_string_lossy()) || !source.is_file() || source.is_symlink() {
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
        let (folder, restoring_folder, filename_assets) = match folder_plan {
            FolderPlan::Detect => match filename_assets_folder(source, target, &refs, roots) {
                Some(folder) if folder.0 != folder.1 => (Some(folder), false, true),
                _ => (typora_image_folder(source, target, &refs), false, false),
            },
            FolderPlan::Restore(folder) => {
                let restoring = folder.is_some();
                (folder, restoring, false)
            }
        };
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
        if paths.is_empty() && !restoring_folder {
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
            filename_assets,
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
        let old_base = self.source.parent().ok_or_else(|| t("imageMove.invalidPath"))?;
        let new_base = self.target.parent().ok_or_else(|| t("imageMove.invalidPath"))?;
        let copied = if let (ImageChoice::Copy, Some(folder)) = (choice, &self.folder) {
            let paths = references(&self.disk, old_base).into_iter()
                .chain(references(&self.previous, old_base)).map(|reference| reference.path);
            copy_assets(paths, folder)?
        } else {
            BTreeMap::new()
        };
        let folder = self.folder.filter(|_| choice == ImageChoice::Move);
        let disk = rewrite_references(&self.disk, old_base, new_base, folder.as_ref(), &copied)?;
        let markdown = rewrite_references(&self.previous, old_base, new_base, folder.as_ref(), &copied)?;
        let changed = disk != self.disk;
        if changed && encode_string(&self.disk, &self.encoding)? != self.raw {
            return Err(t("imageMove.encoding"));
        }
        let bytes = if changed {
            encode_string(&disk, &self.encoding)?
        } else {
            self.raw
        };
        if let Some((old, new)) = &folder {
            // Another document can acquire a reference while the confirmation dialog is open.
            if shared_folder(old, &self.source, &self.roots, &[]) {
                return Err(t("imageMove.shared"));
            }
            move_path_no_overwrite(&clean_path_string(old), &clean_path_string(new))?;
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
                let result = move_path_no_overwrite(&clean_path_string(from), &clean_path_string(to));
                if let Err(e) = result {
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
    fn rename_moves_the_filename_assets_folder_along_with_unsaved_references() {
        let markdown = "![](周报-assets/图.png)";
        let mut f = Fixture::new(markdown);
        let assets = f.src.with_file_name("周报-assets");
        fs::rename(&f.assets, &assets).unwrap();
        f.dest = f.src.with_file_name("月报.md");
        let live = format!("未保存 {markdown}");
        let plan = f.plan(Some(&live));
        assert!(plan.filename_assets && plan.can_move());
        let edit = f.apply(ImageChoice::Move, Some(&live));
        assert_eq!(edit.markdown, "未保存 ![](月报-assets/图.png)");
        assert_eq!(fs::read_to_string(&f.dest).unwrap(), "![](月报-assets/图.png)");
        assert!(!assets.exists());
        assert_eq!(fs::read(f.dest.with_file_name("月报-assets").join("图.png")).unwrap(), b"pixels");
    }

    #[test]
    fn save_as_copies_assets_and_reuses_a_conflict_copy_on_retry() {
        let markdown = "![](周报-assets/图.png)";
        let f = Fixture::new(markdown);
        let source_assets = f.src.with_file_name("周报-assets");
        fs::rename(&f.assets, &source_assets).unwrap();
        let destination_assets = f.dest.with_file_name("月报-assets");
        fs::create_dir(&destination_assets).unwrap();
        fs::write(destination_assets.join("图.png"), b"other pixels").unwrap();
        for _ in 0..2 {
            let rewritten = copy_filename_assets(&f.src, &f.dest, markdown, &[]).unwrap();
            assert_eq!(rewritten, "![](月报-assets/图-2.png)");
        }
        assert_eq!(fs::read_to_string(&f.src).unwrap(), markdown);
        assert_eq!(fs::read(source_assets.join("图.png")).unwrap(), b"pixels");
        assert_eq!(fs::read(destination_assets.join("图.png")).unwrap(), b"other pixels");
        assert_eq!(fs::read(destination_assets.join("图-2.png")).unwrap(), b"pixels");
        assert_eq!(fs::read_dir(destination_assets).unwrap().count(), 2);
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
    fn undo_restores_the_recorded_folder_and_rebases_current_dirty_references() {
        let mut f = Fixture::new("![](周报.assets/图.png)\n");
        f.src = fs::canonicalize(f.src).unwrap();
        f.dest = fs::canonicalize(f.dest.parent().unwrap()).unwrap().join("月报.md");
        f.assets = f.src.with_extension("assets");
        f.apply(ImageChoice::Move, None);
        let new_folder = f.dest.with_extension("assets");
        let reverse = ImageMove::prepare_undo(
            &f.dest,
            &f.src,
            Some("New unsaved text\n![](月报.assets/图.png)\n"),
            Some((new_folder.clone(), f.assets.clone())),
            &[],
            &[],
        ).unwrap().unwrap();
        let edit = reverse.execute(ImageChoice::Move, || {
            move_path_no_overwrite(&clean_path_string(&f.dest), &clean_path_string(&f.src))
        }).unwrap();
        assert_eq!(edit.markdown, "New unsaved text\n![](周报.assets/图.png)\n");
        assert_eq!(fs::read_to_string(&f.src).unwrap(), "![](周报.assets/图.png)\n");
        assert!(f.assets.join("图.png").is_file());
        assert!(!new_folder.exists());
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
            ImageMove::prepare(&f.src, &f.dest, None, &[], &[])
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
