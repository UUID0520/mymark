use crate::config::IMAGE_EXTENSIONS;
use crate::encoding::{decode_bytes, encode_string, guess_encoding, FileEncoding};
use crate::filesystem::{
    atomic_write_bytes, clean_path_string, content_sha256_bytes, has_markdown_extension,
    is_image_file, is_same_path, normalize_lexical_path, system_time_ms,
};
use crate::i18n::t;
use crate::image_move::ImageEdit;
use crate::markdown::DiskBaseline;
use crate::uploader::{self, UploadPreferences};
use percent_encoding::percent_decode_str;
use pulldown_cmark::{Event, LinkType, Options, Parser, Tag};
use regex::{Captures, Regex};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::io::{self, Write};
use std::ops::Range;
use std::path::{Component, Path, PathBuf};
use std::sync::LazyLock;
use tempfile::NamedTempFile;
use url::Url;
use walkdir::WalkDir;

#[derive(Clone, Copy, Deserialize, PartialEq)]
#[serde(rename_all = "kebab-case")]
pub enum Operation {
    MoveSelected,
    TrashSelected,
    UploadSelected,
    CopyLocal,
    MoveLocal,
    Archive,
    DownloadRemote,
    UploadLocal,
}

impl Operation {
    fn selected(self) -> bool {
        matches!(
            self,
            Self::MoveSelected | Self::TrashSelected | Self::UploadSelected
        )
    }

    pub fn destructive(self) -> bool {
        matches!(
            self,
            Self::MoveSelected | Self::TrashSelected | Self::MoveLocal
        )
    }

    fn upload(self) -> bool {
        matches!(self, Self::UploadSelected | Self::UploadLocal)
    }

    pub fn needs_folder(self) -> bool {
        matches!(
            self,
            Self::CopyLocal | Self::MoveLocal | Self::Archive | Self::DownloadRemote
        )
    }

    fn permits(self, source: &Source) -> bool {
        match source {
            Source::Local(_) => self != Self::DownloadRemote,
            Source::Remote(_) => matches!(self, Self::DownloadRemote | Self::Archive),
        }
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Request {
    pub operation: Operation,
    pub document_id: String,
    pub pathname: String,
    markdown: String,
    site_root: Option<PathBuf>,
    image_offset: Option<usize>,
    upload_preferences: Option<UploadPreferences>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ResultSummary {
    markdown: String,
    succeeded: usize,
    failed: Vec<Failure>,
    persisted: bool,
}

#[derive(Serialize)]
struct Failure {
    source: String,
    reason: String,
}

#[derive(Clone, Eq, Ord, PartialEq, PartialOrd)]
enum Source {
    Local(PathBuf),
    Remote(String),
}

struct Reference {
    image: Range<usize>,
    destination: Option<Range<usize>>,
    url: String,
    html: bool,
    reference_title: Option<String>,
}

struct StagedImage {
    item: Item,
    key: String,
    source: PathBuf,
    original_metadata: fs::Metadata,
    copy: Option<PathBuf>,
    url: Option<String>,
    failed_cleanup: bool,
}

pub struct StagedOperation {
    path: PathBuf,
    raw: Vec<u8>,
    encoding: FileEncoding,
    saved: String,
    last_saved: String,
    previous: String,
    saved_refs: Vec<(Reference, String)>,
    images: Vec<StagedImage>,
    failures: Vec<Failure>,
    escape_urls: bool,
}

pub struct DiskRollback {
    raw: Vec<u8>,
    saved: String,
}

static HTML_IMAGE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r#"(?is)<!--.*?(?:-->|$)|<(?:script|style|textarea|pre)\b[^>]*>.*?(?:</(?:script|style|textarea|pre)\s*>|$)|(?P<img><img\b(?:[^>'\"]|\"[^\"]*\"|'[^']*')*>)"#).unwrap()
});
static ATTRIBUTE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r#"\s+([^\s=<>/]+)(?:\s*=\s*(?:\"([^\"]*)\"|'([^']*)'|([^\s<>]+)))?"#).unwrap()
});
static ENTITY: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"&(?:#([0-9]+)|#[xX]([0-9a-fA-F]+)|([A-Za-z][A-Za-z0-9]*));").unwrap()
});
static FRONT_MATTER: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?ms)^\x{FEFF}?---[ \t]*\r?\n(.*?)(?:^---|^\.\.\.)[ \t]*(?:\r?\n|$)").unwrap()
});

fn decode_entities(input: &str) -> String {
    ENTITY
        .replace_all(input, |c: &Captures<'_>| {
            let numeric = c.get(1).and_then(|m| m.as_str().parse().ok()).or_else(|| {
                c.get(2)
                    .and_then(|m| u32::from_str_radix(m.as_str(), 16).ok())
            });
            numeric
                .and_then(char::from_u32)
                .map(|ch| ch.to_string())
                .unwrap_or_else(|| {
                    match c.get(3).map(|m| m.as_str()) {
                        Some("amp" | "AMP") => "&",
                        Some("quot" | "QUOT") => "\"",
                        Some("apos") => "'",
                        Some("lt" | "LT") => "<",
                        Some("gt" | "GT") => ">",
                        _ => &c[0],
                    }
                    .to_owned()
                })
        })
        .into_owned()
}

fn decode_destination(raw: &str) -> String {
    let mut chars = raw.chars().peekable();
    let mut value = String::new();
    while let Some(ch) = chars.next() {
        if ch == '\\' && chars.peek().is_some_and(char::is_ascii_punctuation) {
            value.push(chars.next().unwrap());
        } else {
            value.push(ch);
        }
    }
    decode_entities(&value)
}

fn destination_span(
    markdown: &str,
    source: Range<usize>,
    marker: &str,
    url: &str,
) -> Option<Range<usize>> {
    let raw = &markdown[source.clone()];
    let image_end = if marker == "](" {
        Some(image_alt_end(raw)?)
    } else {
        None
    };
    for (offset, _) in raw.match_indices(marker) {
        if image_end.is_some_and(|end| end != offset) {
            continue;
        }
        let tail = raw[offset + marker.len()..].trim_start();
        let start = source.end - tail.len();
        let brackets = tail.starts_with('<');
        let mut escaped = false;
        let mut depth = 0;
        let mut end = tail.len();
        for (i, ch) in tail.char_indices().skip(usize::from(brackets)) {
            if escaped {
                escaped = false;
                continue;
            }
            match ch {
                '\\' => escaped = true,
                '>' if brackets => {
                    end = i + 1;
                    break;
                }
                '(' if !brackets => depth += 1,
                ')' if !brackets && depth == 0 => {
                    end = i;
                    break;
                }
                ')' if !brackets => depth -= 1,
                ch if !brackets && ch.is_ascii_whitespace() => {
                    end = i;
                    break;
                }
                _ => (),
            }
        }
        let value = &tail[..end];
        let decoded = if brackets {
            value.strip_prefix('<')?.strip_suffix('>')?
        } else {
            value
        };
        if decode_destination(decoded) == url {
            return Some(start..start + end);
        }
    }
    None
}

fn references(markdown: &str) -> Vec<Reference> {
    let options = Options::ENABLE_TABLES
        | Options::ENABLE_FOOTNOTES
        | Options::ENABLE_YAML_STYLE_METADATA_BLOCKS
        | Options::ENABLE_MATH;
    let mut events = Parser::new_ext(markdown, options).into_offset_iter();
    let mut refs = Vec::new();
    while let Some((event, span)) = events.next() {
        match event {
            Event::Start(Tag::Image {
                dest_url,
                link_type,
                id,
                title,
            }) => {
                let destination = if link_type == LinkType::Inline {
                    destination_span(markdown, span.clone(), "](", &dest_url)
                } else {
                    events.reference_definitions().get(&id).and_then(|def| {
                        destination_span(markdown, def.span.clone(), "]:", &dest_url)
                    })
                };
                refs.push(Reference {
                    image: span,
                    destination,
                    url: dest_url.into_string(),
                    html: false,
                    reference_title: (link_type != LinkType::Inline).then(|| title.into_string()),
                });
            }
            Event::InlineHtml(_) | Event::Start(Tag::HtmlBlock) => {
                for captures in HTML_IMAGE.captures_iter(&markdown[span.clone()]) {
                    let Some(tag) = captures.name("img") else {
                        continue;
                    };
                    for attribute in ATTRIBUTE.captures_iter(tag.as_str()) {
                        if !attribute[1].eq_ignore_ascii_case("src") {
                            continue;
                        }
                        if let Some(value) = attribute
                            .get(2)
                            .or_else(|| attribute.get(3))
                            .or_else(|| attribute.get(4))
                        {
                            let start = span.start + tag.start() + value.start();
                            refs.push(Reference {
                                image: span.start + tag.start()..span.start + tag.end(),
                                destination: Some(start..start + value.as_str().len()),
                                url: decode_entities(value.as_str()),
                                html: true,
                                reference_title: None,
                            });
                        }
                        break;
                    }
                }
            }
            _ => (),
        }
    }
    refs
}

fn local_source(url: &str, base: Option<&Path>, root: Option<&Path>) -> Option<Source> {
    let url = url.split_once('?').map_or(url, |(path, _)| path);
    let decoded = percent_decode_str(url)
        .decode_utf8()
        .ok()?
        .replace('\\', "/");
    if decoded.contains('\0') {
        return None;
    }
    let path = Path::new(&decoded);
    if let Some(root) = root.filter(|_| url.starts_with('/') && !url.starts_with("//")) {
        let mut relative = PathBuf::new();
        for part in Path::new(decoded.trim_start_matches('/')).components() {
            match part {
                Component::Normal(name) => relative.push(name),
                Component::ParentDir => {
                    relative.pop();
                }
                Component::CurDir => (),
                _ => return None,
            }
        }
        return Some(Source::Local(normalize_lexical_path(&root.join(relative))));
    }
    let absolute = if path.is_absolute() {
        path.to_owned()
    } else {
        base?.join(path)
    };
    Some(Source::Local(normalize_lexical_path(&absolute)))
}

fn resolve(url: &str, base: Option<&Path>, root: Option<&Path>) -> Option<Source> {
    if url.is_empty() {
        return None;
    }
    let path = Path::new(url);
    if !path.is_absolute() || (url.starts_with('/') && !url.starts_with("//")) {
        if let Ok(mut parsed) = Url::parse(url) {
            return match parsed.scheme() {
                "http" | "https" => {
                    parsed.set_fragment(None);
                    Some(Source::Remote(parsed.into()))
                }
                "file" => parsed.to_file_path().ok().map(Source::Local),
                _ => None,
            };
        }
    }
    local_source(url, base, root)
}

fn local_key(path: &Path) -> String {
    let canonical = fs::canonicalize(path).unwrap_or_else(|_| path.to_owned());
    let path = clean_path_string(&canonical);
    if cfg!(windows) {
        path.to_lowercase()
    } else {
        path
    }
}

struct Item {
    source: Source,
    refs: Vec<Reference>,
}

pub struct Plan {
    request: Request,
    items: Vec<Item>,
}

impl Plan {
    pub fn new(request: Request) -> Result<Self, String> {
        let operation = request.operation;
        let base = Path::new(&request.pathname)
            .parent()
            .filter(|p| p.is_absolute());
        if base.is_none() && !operation.upload() {
            return Err(t("images.errors.saveFirst"));
        }
        let root = request.site_root.as_deref();
        let refs = references(&request.markdown);
        let selected = if operation.selected() {
            let offset = request
                .image_offset
                .ok_or_else(|| t("images.errors.selectionChanged"))?;
            let reference = refs
                .iter()
                .find(|r| r.image.contains(&offset))
                .ok_or_else(|| t("images.errors.selectionChanged"))?;
            let source = resolve(&reference.url, base, root)
                .filter(|s| operation.permits(s))
                .ok_or_else(|| t("images.errors.notLocalImage"))?;
            Some((source_key(&source), offset))
        } else {
            None
        };
        let mut groups = BTreeMap::<String, Item>::new();
        for reference in refs {
            let Some(source) = resolve(&reference.url, base, root).filter(|s| operation.permits(s))
            else {
                continue;
            };
            let key = source_key(&source);
            if let Some((selected_key, offset)) = &selected {
                if selected_key != &key || (operation.upload() && !reference.image.contains(offset))
                {
                    continue;
                }
            }
            groups
                .entry(key)
                .or_insert_with(|| Item {
                    source,
                    refs: Vec::new(),
                })
                .refs
                .push(reference);
        }
        Ok(Self {
            request,
            items: groups.into_values().collect(),
        })
    }

    pub fn is_empty(&self) -> bool {
        self.items.is_empty()
    }

    pub fn previous(&self) -> &str {
        &self.request.markdown
    }

    pub fn stage_destructive(
        self,
        destination: Option<PathBuf>,
        shared: BTreeSet<String>,
        dot_prefix: bool,
        escape_urls: bool,
        baseline: &DiskBaseline,
    ) -> Result<StagedOperation, String> {
        let path = PathBuf::from(&self.request.pathname);
        if path.is_symlink() {
            return Err(t("images.errors.symlink"));
        }
        let raw = fs::read(&path).map_err(|e| e.to_string())?;
        if baseline.raw_sha256() != Some(&content_sha256_bytes(&raw)) {
            return Err(t("images.errors.documentChanged"));
        }
        let encoding = guess_encoding(&raw, true);
        let saved = decode_bytes(&raw, &encoding)?;
        if encode_string(&saved, &encoding)? != raw {
            return Err(t("imageMove.encoding"));
        }
        let mut staged = StagedOperation {
            path,
            raw,
            encoding,
            last_saved: saved.clone(),
            saved,
            previous: self.request.markdown,
            saved_refs: Vec::new(),
            images: Vec::new(),
            failures: Vec::new(),
            escape_urls,
        };
        let operation = self.request.operation;
        let base = staged
            .path
            .parent()
            .ok_or_else(|| t("images.errors.saveFirst"))?;
        let stored_root = front_matter_root(&staged.saved, &staged.path);
        let stored_refs = references(&staged.saved);
        if stored_root.is_none()
            && has_site_root(&staged.saved)
            && stored_refs.iter().any(|r| is_site_relative(&r.url))
        {
            return Err(t("images.errors.unsupportedReference"));
        }
        staged.saved_refs = stored_refs
            .into_iter()
            .filter_map(|r| {
                let source = resolve(&r.url, Some(base), stored_root.as_deref())?;
                Some((r, source_key(&source)))
            })
            .collect();
        let unresolved_keys: BTreeSet<_> = staged
            .saved_refs
            .iter()
            .filter(|(r, _)| r.destination.is_none())
            .map(|(_, key)| key.as_str())
            .collect();
        for item in self.items {
            let key = source_key(&item.source);
            let change = if shared.contains(&key) {
                Err(t("images.errors.shared"))
            } else if operation != Operation::TrashSelected
                && (unresolved_keys.contains(key.as_str())
                    || item.refs.iter().any(|r| r.destination.is_none()))
            {
                Err(t("images.errors.unsupportedReference"))
            } else {
                stage_image(
                    &item.source,
                    operation,
                    destination.as_deref(),
                    base,
                    dot_prefix,
                )
            };
            match change {
                Ok((source, original_metadata, url, copy)) => staged.images.push(StagedImage {
                    item,
                    key,
                    source,
                    original_metadata,
                    copy,
                    url,
                    failed_cleanup: false,
                }),
                Err(reason) => staged.failures.push(Failure {
                    source: item.refs[0].url.clone(),
                    reason,
                }),
            }
        }
        Ok(staged)
    }

    pub fn selected_path(&self) -> Option<&Path> {
        match &self.items.first()?.source {
            Source::Local(path) => Some(path),
            Source::Remote(_) => None,
        }
    }

    pub fn shared_sources(
        &self,
        roots: &[PathBuf],
        open: &[(PathBuf, String)],
    ) -> BTreeSet<String> {
        let targets: BTreeSet<_> = self.items.iter().map(|i| source_key(&i.source)).collect();
        let mut shared = BTreeSet::new();
        for (path, markdown) in open {
            if !is_same_path(&clean_path_string(path), &self.request.pathname) {
                find_shared(path, markdown, &targets, &mut shared);
            }
        }
        let document = Path::new(&self.request.pathname);
        let root = roots
            .iter()
            .filter(|root| document.starts_with(root))
            .min_by_key(|root| root.components().count())
            .map(PathBuf::as_path)
            .or_else(|| document.parent());
        if let Some(root) = root {
            for entry in WalkDir::new(root).into_iter().filter_entry(|e| {
                !e.file_type().is_dir()
                    || !matches!(
                        e.file_name().to_str(),
                        Some(".git" | "node_modules" | "target")
                    )
            }) {
                let Ok(entry) = entry else { return targets };
                if !entry.file_type().is_file()
                    || !has_markdown_extension(&entry.path().to_string_lossy())
                    || is_same_path(&clean_path_string(entry.path()), &self.request.pathname)
                {
                    continue;
                }
                let Ok(bytes) = fs::read(entry.path()) else {
                    return targets;
                };
                let Ok(markdown) = decode_bytes(&bytes, &guess_encoding(&bytes, true)) else {
                    return targets;
                };
                find_shared(entry.path(), &markdown, &targets, &mut shared);
            }
        }
        shared
    }

    pub async fn execute(
        self,
        destination: Option<PathBuf>,
        shared: BTreeSet<String>,
        dot_prefix: bool,
        escape_urls: bool,
    ) -> ResultSummary {
        let mut markdown = self.request.markdown;
        let mut edits = BTreeMap::new();
        let mut succeeded = 0;
        let mut failed = Vec::new();
        let operation = self.request.operation;
        let base = Path::new(&self.request.pathname)
            .parent()
            .unwrap_or(Path::new(""));
        for item in self.items {
            let outcome = if shared.contains(&source_key(&item.source)) {
                Err(t("images.errors.shared"))
            } else if item.refs.iter().any(|r| {
                r.destination.is_none()
                    && (operation != Operation::UploadSelected || r.reference_title.is_none())
            }) {
                Err(t("images.errors.unsupportedReference"))
            } else {
                perform(
                    &item.source,
                    operation,
                    destination.as_deref(),
                    self.request.upload_preferences.as_ref(),
                    base,
                    dot_prefix,
                )
                .await
            };
            match outcome {
                Ok(Some(url)) => {
                    succeeded += 1;
                    for r in item.refs {
                        let replacement =
                            format_destination(&url, r.html, escape_urls || operation.upload());
                        if let Some(title) = r
                            .reference_title
                            .as_deref()
                            .filter(|_| operation == Operation::UploadSelected)
                        {
                            let raw = &markdown[r.image.clone()];
                            let replacement = inline_reference_image(raw, &replacement, title);
                            edits.insert(r.image.start, (r.image, replacement));
                        } else if let Some(target) = r.destination {
                            edits.insert(target.start, (target, replacement));
                        }
                    }
                }
                Ok(None) => {
                    succeeded += 1;
                    for r in item.refs {
                        edits.insert(r.image.start, (r.image, String::new()));
                    }
                }
                Err(reason) => failed.push(Failure {
                    source: item.refs[0].url.clone(),
                    reason,
                }),
            }
        }
        let mut boundary = markdown.len();
        for (_, (range, replacement)) in edits.into_iter().rev() {
            if range.end <= boundary {
                boundary = range.start;
                markdown.replace_range(range, &replacement);
            }
        }
        ResultSummary {
            markdown,
            succeeded,
            failed,
            persisted: false,
        }
    }
}

fn image_alt_end(raw: &str) -> Option<usize> {
    let mut level = 0;
    let mut escaped = false;
    for (index, ch) in raw.char_indices() {
        if escaped {
            escaped = false;
            continue;
        }
        match ch {
            '\\' => escaped = true,
            '[' => level += 1,
            ']' => {
                level -= 1;
                if level == 0 {
                    return Some(index);
                }
            }
            _ => (),
        }
    }
    None
}

fn inline_reference_image(raw: &str, url: &str, title: &str) -> String {
    let Some(end) = image_alt_end(raw) else {
        return raw.to_owned();
    };
    let title = if title.is_empty() {
        String::new()
    } else {
        format!(
            " \"{}\"",
            title
                .replace('\\', "\\\\")
                .replace('"', "\\\"")
                .replace('&', "&amp;")
        )
    };
    format!("{}({url}{title})", &raw[..=end])
}

impl StagedOperation {
    pub fn is_empty(&self) -> bool {
        self.images.is_empty()
    }

    pub fn previous(&self) -> &str {
        &self.previous
    }

    fn markdown(&self) -> String {
        rewrite(
            &self.previous,
            self.images
                .iter()
                .filter(|image| !image.failed_cleanup)
                .flat_map(|image| image.item.refs.iter().map(|r| (r, image.url.as_deref()))),
            self.escape_urls,
        )
    }

    fn saved_markdown(&self) -> String {
        let images: BTreeMap<_, _> = self
            .images
            .iter()
            .filter(|i| !i.failed_cleanup)
            .map(|i| (i.key.as_str(), i.url.as_deref()))
            .collect();
        rewrite(
            &self.saved,
            self.saved_refs.iter().filter_map(|(r, key)| {
                let url = images.get(key.as_str())?;
                Some((r, *url))
            }),
            self.escape_urls,
        )
    }

    pub fn write_references(
        &mut self,
        previous: &str,
    ) -> Result<(ImageEdit, DiskRollback), String> {
        let saved = self.saved_markdown();
        let bytes = encode_string(&saved, &self.encoding)?;
        self.replace_document_bytes(&bytes)?;
        let rollback = DiskRollback {
            raw: std::mem::replace(&mut self.raw, bytes),
            saved: std::mem::replace(&mut self.last_saved, saved),
        };
        Ok((self.edit(previous, &self.markdown()), rollback))
    }

    pub fn rollback(
        &mut self,
        rollback: DiskRollback,
        edit: &ImageEdit,
    ) -> Result<ImageEdit, String> {
        self.replace_document_bytes(&rollback.raw)?;
        self.raw = rollback.raw;
        self.last_saved = rollback.saved;
        Ok(self.edit(&edit.markdown, &edit.previous))
    }

    fn replace_document_bytes(&self, bytes: &[u8]) -> Result<(), String> {
        if fs::read(&self.path).map_err(|e| e.to_string())? != self.raw {
            return Err(t("images.errors.documentChanged"));
        }
        if bytes != self.raw {
            atomic_write_bytes(&clean_path_string(&self.path), bytes)?;
        }
        Ok(())
    }

    fn edit(&self, previous: &str, markdown: &str) -> ImageEdit {
        ImageEdit {
            previous: previous.to_owned(),
            markdown: markdown.to_owned(),
            saved_markdown: self.last_saved.replace("\r\n", "\n"),
            baseline: DiskBaseline::Present {
                exists: true,
                size_bytes: self.raw.len() as u64,
                mtime_ms: system_time_ms(fs::metadata(&self.path).and_then(|m| m.modified())),
                raw_sha256: content_sha256_bytes(&self.raw),
            },
        }
    }

    pub fn discard_staging(&self) {
        for path in self.images.iter().filter_map(|image| image.copy.as_ref()) {
            let _ = fs::remove_file(path);
        }
    }

    pub fn remove_originals(&mut self) -> Result<bool, String> {
        if fs::read(&self.path).map_err(|e| e.to_string())? != self.raw {
            return Err(t("images.errors.documentChanged"));
        }
        let mut changed = false;
        for image in &mut self.images {
            let outcome = fs::symlink_metadata(&image.source)
                .map_err(|e| e.to_string())
                .and_then(|meta| {
                    if meta.is_symlink()
                        || meta.len() != image.original_metadata.len()
                        || meta.modified().ok() != image.original_metadata.modified().ok()
                    {
                        return Err(t("images.errors.sourceChanged"));
                    }
                    match (&image.url, &image.copy) {
                        (None, _) => trash::delete(&image.source).map_err(|e| e.to_string()),
                        (Some(_), Some(_)) => {
                            fs::remove_file(&image.source).map_err(|e| e.to_string())
                        }
                        (Some(_), None) => Ok(()),
                    }
                });
            if let Err(reason) = outcome {
                self.failures.push(Failure {
                    source: image.item.refs[0].url.clone(),
                    reason,
                });
                image.failed_cleanup = true;
                changed = true;
            }
        }
        Ok(changed)
    }

    pub fn discard_failed_copies(&self) {
        for path in self
            .images
            .iter()
            .filter(|i| i.failed_cleanup)
            .filter_map(|i| i.copy.as_ref())
        {
            let _ = fs::remove_file(path);
        }
    }

    pub fn note_cleanup_error(&mut self, reason: String, all: bool) {
        for image in self.images.iter_mut().filter(|i| all || i.failed_cleanup) {
            let source = &image.item.refs[0].url;
            if let Some(failure) = self.failures.iter_mut().find(|f| f.source == *source) {
                failure.reason = format!("{}\n{reason}", failure.reason);
            } else {
                self.failures.push(Failure {
                    source: source.clone(),
                    reason: reason.clone(),
                });
            }
            image.failed_cleanup = true;
        }
    }

    pub fn result(self, persisted: Option<&str>) -> ResultSummary {
        ResultSummary {
            markdown: persisted
                .map(str::to_owned)
                .unwrap_or_else(|| self.markdown()),
            succeeded: self.images.iter().filter(|i| !i.failed_cleanup).count(),
            failed: self.failures,
            persisted: persisted.is_some(),
        }
    }
}

fn rewrite<'a>(
    original: &str,
    replacements: impl Iterator<Item = (&'a Reference, Option<&'a str>)>,
    escape_urls: bool,
) -> String {
    let changes: BTreeMap<_, _> = replacements
        .filter_map(|(reference, destination)| {
            let (range, replacement) = match destination {
                Some(url) => (
                    reference.destination.clone()?,
                    format_destination(url, reference.html, escape_urls),
                ),
                None => (reference.image.clone(), String::new()),
            };
            Some((range.start, (range, replacement)))
        })
        .collect();
    let mut markdown = original.to_owned();
    let mut boundary = markdown.len();
    for (range, replacement) in changes.into_values().rev() {
        if range.end <= boundary {
            boundary = range.start;
            markdown.replace_range(range, &replacement);
        }
    }
    markdown
}

fn source_key(source: &Source) -> String {
    match source {
        Source::Local(path) => local_key(path),
        Source::Remote(url) => url.clone(),
    }
}

fn find_shared(
    path: &Path,
    markdown: &str,
    targets: &BTreeSet<String>,
    shared: &mut BTreeSet<String>,
) {
    let base = path.parent();
    let root = front_matter_root(markdown, path);
    let unknown_root = root.is_none() && has_site_root(markdown);
    for reference in references(markdown) {
        if unknown_root && is_site_relative(&reference.url) {
            shared.extend(targets.iter().cloned());
            return;
        }
        if let Some(Source::Local(path)) = resolve(&reference.url, base, root.as_deref()) {
            let key = local_key(&path);
            if targets.contains(&key) {
                shared.insert(key);
            }
        }
    }
}

fn is_site_relative(url: &str) -> bool {
    url.starts_with('/') && !url.starts_with("//")
}

fn front_matter(markdown: &str) -> Option<&str> {
    let data = FRONT_MATTER.captures(markdown)?;
    (data.get(0)?.start() == 0)
        .then(|| data.get(1).map(|m| m.as_str()))
        .flatten()
}

fn has_site_root(markdown: &str) -> bool {
    front_matter(markdown).is_some_and(|body| body.contains("typora-root-url"))
}

fn front_matter_root(markdown: &str, document: &Path) -> Option<PathBuf> {
    let root = front_matter(markdown)?
        .lines()
        .find_map(|line| {
            let (key, value) = line.split_once(':')?;
            matches!(
                key.trim_end(),
                "typora-root-url" | "'typora-root-url'" | "\"typora-root-url\""
            )
            .then_some(value)
        })?
        .trim();
    let root = if let Some(rest) = root.strip_prefix('\'') {
        rest.rsplit_once('\'')?.0.replace("''", "'")
    } else if root.starts_with('"') {
        let close = root.rfind('"')?;
        serde_json::from_str(&root[..=close]).ok()?
    } else {
        root.split(" #").next()?.trim_end().to_owned()
    };
    if root.is_empty()
        || root.starts_with(['[', '{', '>', '|'])
        || root.contains(['\0', '\r', '\n'])
    {
        return None;
    }
    let root = root.replace("${filename}", document.file_stem()?.to_str()?);
    let path = Path::new(&root);
    if !path.is_absolute() && Url::parse(&root).is_ok() {
        return None;
    }
    let resolved = if path.is_absolute() {
        path.to_owned()
    } else {
        document.parent()?.join(path)
    };
    Some(normalize_lexical_path(&resolved))
}

fn format_destination(url: &str, html: bool, escape_urls: bool) -> String {
    if html {
        url.replace('&', "&amp;")
            .replace('"', "&quot;")
            .replace('\'', "&#39;")
            .replace('<', "&lt;")
            .replace('>', "&gt;")
            .replace(' ', "%20")
    } else if !escape_urls && url.contains([' ', '(', ')']) {
        format!("<{}>", url.replace('&', "&amp;"))
    } else {
        url.replace('&', "&amp;")
            .replace(' ', "%20")
            .replace('(', "%28")
            .replace(')', "%29")
    }
}

fn relative_destination(base: &Path, target: &Path, dot_prefix: bool) -> Result<String, String> {
    let common = base
        .components()
        .zip(target.components())
        .take_while(|(a, b)| {
            a == b
                || (cfg!(windows)
                    && a.as_os_str()
                        .to_string_lossy()
                        .eq_ignore_ascii_case(&b.as_os_str().to_string_lossy()))
        })
        .count();
    if common == 0 {
        let path = Url::from_file_path(target).map_err(|_| t("imageMove.invalidPath"))?;
        return Ok(path.into());
    }
    let mut parts = vec!["..".to_owned(); base.components().count() - common];
    if dot_prefix && parts.is_empty() {
        parts.push(".".to_owned());
    }
    for part in target.components().skip(common) {
        let name = part
            .as_os_str()
            .to_str()
            .ok_or_else(|| t("imageMove.invalidPath"))?;
        let name = name
            .replace('%', "%25")
            .replace('#', "%23")
            .replace('?', "%3F")
            .replace('<', "%3C")
            .replace('>', "%3E")
            .replace('"', "%22")
            .replace('\'', "%27")
            .replace('\\', "%5C")
            .replace('\n', "%0A")
            .replace('\r', "%0D");
        parts.push(name);
    }
    Ok(parts.join("/"))
}

async fn perform(
    source: &Source,
    operation: Operation,
    destination: Option<&Path>,
    prefs: Option<&UploadPreferences>,
    base: &Path,
    dot_prefix: bool,
) -> Result<Option<String>, String> {
    match source {
        Source::Local(path) => {
            if operation.upload() {
                let prefs = prefs.ok_or_else(|| t("images.errors.uploaderMissing"))?;
                return uploader::upload_from_path(path.clone(), prefs.clone())
                    .await
                    .map(Some);
            }
            let source = source.clone();
            let destination = destination.map(Path::to_owned);
            let base = base.to_owned();
            tokio::task::spawn_blocking(move || {
                stage_image(
                    &source,
                    operation,
                    destination.as_deref(),
                    &base,
                    dot_prefix,
                )
                .map(|(_, _, url, _)| url)
            })
            .await
            .map_err(|e| e.to_string())?
        }
        Source::Remote(url) => {
            let destination = destination.ok_or_else(|| t("images.errors.missingFolder"))?;
            let response = crate::net_fetch::fetch_image(url, true, false).await;
            let data = response.data.ok_or_else(|| {
                response
                    .error
                    .unwrap_or_else(|| t("images.errors.download"))
            })?;
            let ext = image_extension(response.mime.as_deref().unwrap_or_default())
                .ok_or_else(|| t("images.errors.downloadType"))?;
            if ext != "svg" && image::guess_format(&data).ok().is_none() {
                return Err(t("images.errors.downloadType"));
            }
            let name = download_filename(url, ext);
            let output = destination.join(name);
            let base = base.to_owned();
            tokio::task::spawn_blocking(move || {
                let path = persist_image(&output, true, |file| file.write_all(&data))?;
                relative_destination(&base, &path, dot_prefix).map(Some)
            })
            .await
            .map_err(|e| e.to_string())?
        }
    }
}

fn image_extension(mime: &str) -> Option<&'static str> {
    match mime.split(';').next()?.trim().to_ascii_lowercase().as_str() {
        "image/jpeg" => Some("jpg"),
        "image/png" => Some("png"),
        "image/gif" => Some("gif"),
        "image/svg+xml" => Some("svg"),
        "image/webp" => Some("webp"),
        _ => None,
    }
}

fn download_filename(url: &str, ext: &str) -> String {
    let parsed = Url::parse(url).ok();
    let name = parsed
        .as_ref()
        .and_then(|url| url.path_segments()?.next_back())
        .unwrap_or("");
    let raw = percent_decode_str(name).decode_utf8_lossy();
    let stem = Path::new(raw.as_ref())
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("");
    let safe: String = stem
        .chars()
        .take(100)
        .map(|ch| {
            if ch.is_control() || "<>:\"/\\|?*".contains(ch) {
                '_'
            } else {
                ch
            }
        })
        .collect();
    let safe = safe.trim_matches([' ', '.']);
    let safe = if safe.is_empty() { "image" } else { safe };
    format!("{safe}.{ext}")
}

fn stage_image(
    source: &Source,
    operation: Operation,
    destination: Option<&Path>,
    base: &Path,
    dot_prefix: bool,
) -> Result<(PathBuf, fs::Metadata, Option<String>, Option<PathBuf>), String> {
    let Source::Local(path) = source else {
        return Err(t("images.errors.notLocalImage"));
    };
    if !is_image_file(&clean_path_string(path)) {
        return Err(t("images.errors.notLocalImage"));
    }
    let metadata = fs::symlink_metadata(path).map_err(|e| e.to_string())?;
    if operation.destructive() && metadata.is_symlink() {
        return Err(t("images.errors.symlink"));
    }
    if operation == Operation::TrashSelected {
        return Ok((path.clone(), metadata, None, None));
    }
    let destination = destination.ok_or_else(|| t("images.errors.missingFolder"))?;
    let is_batch = operation != Operation::MoveSelected;
    let output = if is_batch {
        destination.join(path.file_name().ok_or_else(|| t("imageMove.invalidPath"))?)
    } else {
        destination.to_owned()
    };
    let ext = output
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    if !IMAGE_EXTENSIONS.contains(&ext.as_str()) {
        return Err(t("images.errors.notLocalImage"));
    }
    let in_place = clean_path_string(path) == clean_path_string(&output);
    if in_place {
        let url = relative_destination(base, &output, dot_prefix)?;
        return Ok((path.clone(), metadata, Some(url), None));
    }
    relative_destination(base, &output, dot_prefix)?;
    let saved = persist_image(&output, is_batch, |target| {
        io::copy(&mut fs::File::open(path)?, target).map(|_| ())
    })?;
    let url = relative_destination(base, &saved, dot_prefix)?;
    Ok((path.clone(), metadata, Some(url), Some(saved)))
}

fn persist_image(
    output: &Path,
    permit_suffix: bool,
    write: impl FnOnce(&mut fs::File) -> io::Result<()>,
) -> Result<PathBuf, String> {
    let parent = output
        .parent()
        .ok_or_else(|| t("images.errors.missingFolder"))?;
    let mut temp = NamedTempFile::new_in(parent).map_err(|e| e.to_string())?;
    write(temp.as_file_mut()).map_err(|e| e.to_string())?;
    temp.as_file().sync_all().map_err(|e| e.to_string())?;
    let stem = output
        .file_stem()
        .and_then(|s| s.to_str())
        .ok_or_else(|| t("imageMove.invalidPath"))?;
    let ext = output
        .extension()
        .and_then(|s| s.to_str())
        .ok_or_else(|| t("imageMove.invalidPath"))?;
    let mut path = output.to_owned();
    for n in 2..=10_000 {
        match temp.persist_noclobber(&path) {
            Ok(_) => return Ok(path),
            Err(e) if e.error.kind() == io::ErrorKind::AlreadyExists && permit_suffix => {
                temp = e.file;
                path = parent.join(format!("{stem}-{n}.{ext}"));
            }
            Err(e) if e.error.kind() == io::ErrorKind::AlreadyExists => {
                return Err(t("images.errors.conflict"))
            }
            Err(e) => return Err(e.error.to_string()),
        }
    }
    Err(t("images.errors.conflict"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Cursor, Read};
    use std::net::TcpListener;
    use std::time::Duration;

    fn request(operation: Operation, path: &Path, markdown: &str) -> Request {
        Request {
            operation,
            document_id: "test".to_owned(),
            pathname: clean_path_string(path),
            markdown: markdown.to_owned(),
            site_root: None,
            image_offset: None,
            upload_preferences: None,
        }
    }

    fn baseline(bytes: &[u8]) -> DiskBaseline {
        DiskBaseline::Present {
            exists: true,
            size_bytes: bytes.len() as u64,
            mtime_ms: 0.0,
            raw_sha256: content_sha256_bytes(bytes),
        }
    }

    #[test]
    fn move_stages_files_and_rewrites_the_saved_and_draft_references_independently() {
        let dir = tempfile::tempdir().unwrap();
        let doc = dir.path().join("guide.md");
        let image = dir.path().join("old name%.png");
        let target = dir.path().join("new name#.png");
        let saved = "# Saved\r\n\r\n![old](<old name%25.png> \"title\")\r\n";
        let draft =
            "# Draft\n\n![old](old%20name%25.png \"title\")\n\n<img src=\"./old%20name%25.png\">\n";
        fs::write(&doc, saved).unwrap();
        fs::write(&image, b"test image data").unwrap();
        let mut req = request(Operation::MoveSelected, &doc, draft);
        req.image_offset = draft.find("![old]");
        let mut stage = Plan::new(req)
            .unwrap()
            .stage_destructive(
                Some(target.clone()),
                BTreeSet::new(),
                true,
                false,
                &baseline(saved.as_bytes()),
            )
            .unwrap();
        assert!(image.exists());
        assert!(target.exists());
        assert_eq!(fs::read_to_string(&doc).unwrap(), saved);
        let (edit, rollback) = stage.write_references(draft).unwrap();
        assert_eq!(
            fs::read_to_string(&doc).unwrap(),
            "# Saved\r\n\r\n![old](<./new name%23.png> \"title\")\r\n"
        );
        assert_eq!(edit.markdown, "# Draft\n\n![old](<./new name%23.png> \"title\")\n\n<img src=\"./new%20name%23.png\">\n");
        let reverse = stage.rollback(rollback, &edit).unwrap();
        assert_eq!(reverse.markdown, draft);
        assert_eq!(fs::read_to_string(&doc).unwrap(), saved);
        assert!(image.exists());

        stage.write_references(draft).unwrap();
        assert!(!stage.remove_originals().unwrap());
        assert!(!image.exists());
        assert!(target.exists());
    }

    #[test]
    fn keep_shared_site_images_and_reject_stale_document_bases() {
        let dir = tempfile::tempdir().unwrap();
        let doc = dir.path().join("guide.md");
        let image = dir.path().join("shared.png");
        let saved = "![old](shared.png)";
        fs::write(&doc, saved).unwrap();
        fs::write(&image, "image").unwrap();
        fs::write(
            dir.path().join("other.md"),
            "---\ntypora-root-url: '.'\n---\n\n![](/shared.png)",
        )
        .unwrap();
        let mut req = request(Operation::TrashSelected, &doc, saved);
        req.image_offset = Some(0);
        let plan = Plan::new(req).unwrap();
        let shared = plan.shared_sources(&[], &[]);
        assert!(shared.contains(&local_key(&image)));
        let stage = plan
            .stage_destructive(None, shared, false, true, &baseline(saved.as_bytes()))
            .unwrap();
        assert!(stage.is_empty());
        assert_eq!(stage.result(None).failed.len(), 1);
        assert!(image.exists());

        let plan = Plan::new(request(Operation::MoveLocal, &doc, saved)).unwrap();
        fs::write(&doc, "external edit").unwrap();
        assert!(plan
            .stage_destructive(
                Some(dir.path().to_owned()),
                BTreeSet::new(),
                false,
                true,
                &baseline(saved.as_bytes())
            )
            .is_err());
    }

    #[tokio::test]
    async fn archive_deduplicates_local_references_and_keeps_a_failed_download() {
        let mut png = Cursor::new(Vec::new());
        image::RgbaImage::from_pixel(2, 2, image::Rgba([40, 80, 120, 255]))
            .write_to(&mut png, image::ImageFormat::Png)
            .unwrap();
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let dir = tempfile::tempdir().unwrap();
        let target = dir.path().join("archive");
        fs::create_dir(&target).unwrap();
        fs::write(dir.path().join("photo.png"), png.get_ref()).unwrap();
        let server = std::thread::spawn(move || {
            for connection in listener.incoming().take(2) {
                let mut client = connection.unwrap();
                client
                    .set_read_timeout(Some(Duration::from_secs(5)))
                    .unwrap();
                let mut request = [0; 2048];
                let len = client.read(&mut request).unwrap();
                if String::from_utf8_lossy(&request[..len]).contains("GET /ok ") {
                    write!(client, "HTTP/1.1 200 OK\r\nContent-Type: image/png\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", png.get_ref().len()).unwrap();
                    client.write_all(png.get_ref()).unwrap();
                } else {
                    client.write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").unwrap();
                }
            }
        });
        let markdown = format!("![a](photo.png) ![b][ref]\n\n[ref]: ./photo.png\n\n![ok](http://{addr}/ok) ![failed](http://{addr}/not-found)\n\n`![code](missing.png)`");
        let plan = Plan::new(request(
            Operation::Archive,
            &dir.path().join("guide.md"),
            &markdown,
        ))
        .unwrap();
        let result = plan
            .execute(Some(target.clone()), BTreeSet::new(), false, true)
            .await;
        assert_eq!(result.succeeded, 2);
        assert_eq!(result.failed.len(), 1);
        assert!(result
            .markdown
            .contains("![a](archive/photo.png) ![b][ref]"));
        assert!(result.markdown.contains("[ref]: archive/photo.png"));
        assert!(result.markdown.contains("![ok](archive/ok.png)"));
        assert!(result
            .markdown
            .contains(&format!("![failed](http://{addr}/not-found)")));
        assert!(result.markdown.contains("`![code](missing.png)`"));
        assert_eq!(fs::read_dir(target).unwrap().count(), 2);
        server.join().unwrap();
    }

    #[tokio::test]
    async fn selected_and_batch_upload_only_replace_successful_local_references() {
        let dir = tempfile::tempdir().unwrap();
        let doc = dir.path().join("guide.md");
        let asset = dir.path().join("photo.png");
        image::RgbaImage::from_pixel(2, 2, image::Rgba([40, 80, 120, 255]))
            .save(&asset)
            .unwrap();
        let markdown = "![only this][photo] ![same photo][photo] ![missing](missing.png) ![remote](https://example.test/existing.png)\n\n[photo]: photo.png \"Caption\"";
        let prefs = uploader::tests::fake_uploader(dir.path());
        let mut selected = request(Operation::UploadSelected, &doc, markdown);
        selected.image_offset = Some(0);
        selected.upload_preferences = Some(prefs.clone());
        let result = Plan::new(selected)
            .unwrap()
            .execute(None, BTreeSet::new(), false, true)
            .await;
        assert_eq!(result.succeeded, 1);
        assert!(result.markdown.starts_with(
            "![only this](https://example.test/mymark.png \"Caption\") ![same photo][photo]"
        ));
        assert!(result.markdown.ends_with("[photo]: photo.png \"Caption\""));

        let mut batch = request(Operation::UploadLocal, &doc, markdown);
        batch.upload_preferences = Some(prefs);
        let result = Plan::new(batch)
            .unwrap()
            .execute(None, BTreeSet::new(), false, true)
            .await;
        assert_eq!(result.succeeded, 1);
        assert_eq!(result.failed.len(), 1);
        assert!(result
            .markdown
            .contains("![missing](missing.png) ![remote](https://example.test/existing.png)"));
        assert!(result
            .markdown
            .ends_with("[photo]: https://example.test/mymark.png \"Caption\""));
        assert!(asset.exists());
    }
}
