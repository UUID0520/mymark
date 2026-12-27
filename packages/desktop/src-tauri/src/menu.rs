use std::collections::{BTreeMap, HashMap};
use std::sync::{Arc, Mutex};
use serde::{Deserialize, Serialize};
use tauri::menu::{
    CheckMenuItem, ContextMenu, Menu, MenuItem, PredefinedMenuItem, Submenu, SubmenuBuilder,
};
use tauri::{AppHandle, LogicalPosition, Manager, Position, WebviewWindow, Wry};
use crate::i18n::{t, t_with};
use crate::keyboard::KeybindingsManager;
use crate::lock_unpoisoned;
use crate::pandoc::PANDOC_EXPORT_FORMATS;
use crate::preferences::PreferencesStore;
use crate::recent_documents::{RecentDocument, RecentDocumentsStore};
use crate::shell_ops::{add_recent_document_os, clear_recent_documents_os};

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct SelectionFormatState {
    pub formats: Option<HashMap<String, bool>>,
    #[serde(default)]
    pub selection: serde_json::Value,
    #[serde(default)]
    pub affiliation: serde_json::Value,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct MenuTemplateItem {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    #[serde(default, rename = "type", skip_serializing_if = "Option::is_none")]
    pub item_type: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub accelerator: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub enabled: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub visible: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub checked: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub header: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub role: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub submenu: Option<Vec<MenuTemplateItem>>,
}

pub const DOCUMENT_IMAGE_ITEMS: &[(&str, &str)] = &[
    ("edit.images.copy-local", "images.copyLocal"),
    ("edit.images.move-local", "images.moveLocal"),
    ("edit.images.archive", "images.archive"),
    ("edit.images.download-remote", "images.downloadRemote"),
    ("edit.images.upload-local", "images.uploadLocal"),
];

const PARA_HEADING_ITEMS: &[(&str, &str, &str, &str)] = &[
    ("paragraphMenuItem", "paragraph.paragraph", "menu.paragraph.paragraph", "p"),
    ("heading1MenuItem", "paragraph.heading-1", "menu.paragraph.heading1", "atx-heading1"),
    ("heading2MenuItem", "paragraph.heading-2", "menu.paragraph.heading2", "atx-heading2"),
    ("heading3MenuItem", "paragraph.heading-3", "menu.paragraph.heading3", "atx-heading3"),
    ("heading4MenuItem", "paragraph.heading-4", "menu.paragraph.heading4", "atx-heading4"),
    ("heading5MenuItem", "paragraph.heading-5", "menu.paragraph.heading5", "atx-heading5"),
    ("heading6MenuItem", "paragraph.heading-6", "menu.paragraph.heading6", "atx-heading6"),
];

const PARA_BLOCK_ITEMS: &[(&str, &str, &str, &str)] = &[
    ("tableMenuItem", "paragraph.table", "menu.paragraph.table", "table"),
    ("codeFencesMenuItem", "paragraph.code-fence", "menu.paragraph.codeFences", "code-fence"),
    ("quoteBlockMenuItem", "paragraph.quote-block", "menu.paragraph.quoteBlock", "block-quote"),
    ("githubAlertsMenuItem", "paragraph.github-alerts", "menu.paragraph.githubAlerts", "alert"),
    ("mathBlockMenuItem", "paragraph.math-formula", "menu.paragraph.mathBlock", "math-block"),
    ("htmlBlockMenuItem", "paragraph.html-block", "menu.paragraph.htmlBlock", "html-block"),
];

const PARA_LIST_ITEMS: &[(&str, &str, &str, &str)] = &[
    ("orderListMenuItem", "paragraph.order-list", "menu.paragraph.orderedList", "order-list"),
    ("bulletListMenuItem", "paragraph.bullet-list", "menu.paragraph.bulletList", "bullet-list"),
    ("taskListMenuItem", "paragraph.task-list", "menu.paragraph.taskList", "task-list"),
];

const PARA_TRAILING_ITEMS: &[(&str, &str, &str, &str)] = &[
    ("horizontalLineMenuItem", "paragraph.horizontal-line", "menu.paragraph.horizontalRule", "thematic-break"),
    ("frontMatterMenuItem", "paragraph.front-matter", "menu.paragraph.frontMatter", "frontmatter"),
];

const FORMAT_STYLE_ITEMS: &[(&str, &str, &str, &str)] = &[
    ("strongMenuItem", "format.strong", "menu.format.bold", "strong"),
    ("emphasisMenuItem", "format.emphasis", "menu.format.italic", "em"),
    ("underlineMenuItem", "format.underline", "menu.format.underline", "u"),
    ("superscriptMenuItem", "format.superscript", "menu.format.superscript", "sup"),
    ("subscriptMenuItem", "format.subscript", "menu.format.subscript", "sub"),
    ("highlightMenuItem", "format.highlight", "menu.format.highlight", "mark"),
];

const FORMAT_INLINE_ITEMS: &[(&str, &str, &str, &str)] = &[
    ("inlineCodeMenuItem", "format.inline-code", "menu.format.inlineCode", "inline_code"),
    ("inlineMathMenuItem", "format.inline-math", "menu.format.inlineMath", "inline_math"),
];

const FORMAT_EXTRA_ITEMS: &[(&str, &str, &str, &str)] = &[
    ("strikeMenuItem", "format.strike", "menu.format.strikethrough", "del"),
    ("hyperlinkMenuItem", "format.hyperlink", "menu.format.hyperlink", "link"),
    ("imageMenuItem", "format.image", "menu.format.image", "image"),
];

const LIGHT_THEMES: &[(&str, &str)] = &[
    ("light", "menu.theme.cadmiumLight"),
    ("ayu-light", "menu.theme.ayuLight"),
    ("catppuccin-latte", "menu.theme.catppuccinLatte"),
    ("everforest-light", "menu.theme.everforestLight"),
    ("graphite", "menu.theme.graphiteLight"),
    ("gruvbox-light", "menu.theme.gruvboxLight"),
    ("rose-pine-dawn", "menu.theme.rosePineDawn"),
    ("solarized-light", "menu.theme.solarizedLight"),
    ("tokyo-night-light", "menu.theme.tokyoNightLight"),
    ("ulysses", "menu.theme.ulyssesLight"),
];

const DARK_THEMES: &[(&str, &str)] = &[
    ("dark", "menu.theme.cadmiumDark"),
    ("ayu-dark", "menu.theme.ayuDark"),
    ("ayu-mirage", "menu.theme.ayuMirage"),
    ("catppuccin-mocha", "menu.theme.catppuccinMocha"),
    ("cyberdream", "menu.theme.cyberdream"),
    ("dracula", "menu.theme.dracula"),
    ("everforest-dark", "menu.theme.everforestDark"),
    ("gruvbox-dark", "menu.theme.gruvboxDark"),
    ("horizon-dark", "menu.theme.horizonDark"),
    ("kanagawa", "menu.theme.kanagawa"),
    ("material-dark", "menu.theme.materialDark"),
    ("monokai-pro", "menu.theme.monokaiPro"),
    ("nightfox", "menu.theme.nightfox"),
    ("nord", "menu.theme.nord"),
    ("one-dark", "menu.theme.oneDark"),
    ("oxocarbon-dark", "menu.theme.oxocarbonDark"),
    ("palenight", "menu.theme.palenight"),
    ("rose-pine", "menu.theme.rosePine"),
    ("rose-pine-moon", "menu.theme.rosePineMoon"),
    ("solarized-dark", "menu.theme.solarizedDark"),
    ("synthwave-84", "menu.theme.synthwave84"),
    ("tokyo-night", "menu.theme.tokyoNight"),
    ("tokyo-night-storm", "menu.theme.tokyoNightStorm"),
];

fn all_paragraph_items() -> impl Iterator<Item = &'static (&'static str, &'static str, &'static str, &'static str)> {
    PARA_HEADING_ITEMS
        .iter()
        .chain(PARA_BLOCK_ITEMS)
        .chain(PARA_LIST_ITEMS)
        .chain(PARA_TRAILING_ITEMS)
}

fn all_format_check_items() -> impl Iterator<Item = &'static (&'static str, &'static str, &'static str, &'static str)> {
    FORMAT_STYLE_ITEMS
        .iter()
        .chain(FORMAT_INLINE_ITEMS)
        .chain(FORMAT_EXTRA_ITEMS)
}

fn effective_enabled(flags: &PreservedMenuFlags, state_key: &str, base: bool) -> bool {
    if flags.reading_mode && READING_MODE_IDS.contains(&state_key) {
        false
    } else {
        base
    }
}

fn clean_accelerator(accel: Option<String>) -> Option<String> {
    accel.filter(|s| !s.trim().is_empty())
}

fn tpl_item(id: &str, label: String, enabled: bool, accel: Option<String>) -> MenuTemplateItem {
    MenuTemplateItem {
        id: Some(id.to_string()),
        label: Some(label),
        enabled: Some(enabled),
        accelerator: clean_accelerator(accel),
        ..Default::default()
    }
}

fn tpl_check(
    id: &str,
    label: String,
    enabled: bool,
    checked: bool,
    accel: Option<String>,
) -> MenuTemplateItem {
    MenuTemplateItem {
        id: Some(id.to_string()),
        label: Some(label),
        item_type: Some("checkbox".to_string()),
        enabled: Some(enabled),
        checked: Some(checked),
        accelerator: clean_accelerator(accel),
        ..Default::default()
    }
}

fn tpl_separator() -> MenuTemplateItem {
    MenuTemplateItem {
        item_type: Some("separator".to_string()),
        ..Default::default()
    }
}

fn tpl_header(id: &str, label: String) -> MenuTemplateItem {
    MenuTemplateItem {
        id: Some(id.to_string()),
        label: Some(label),
        enabled: Some(false),
        header: Some(true),
        ..Default::default()
    }
}

fn tpl_submenu(
    id: &str,
    label: String,
    enabled: bool,
    submenu: Vec<MenuTemplateItem>,
) -> MenuTemplateItem {
    MenuTemplateItem {
        id: Some(id.to_string()),
        label: Some(label),
        item_type: Some("submenu".to_string()),
        enabled: Some(enabled),
        submenu: Some(submenu),
        ..Default::default()
    }
}

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct MenuPopupPosition {
    pub x: Option<f64>,
    pub y: Option<f64>,
}

const READING_MODE_IDS: &[&str] = &[
    "saveMenuItem",
    "saveAsMenuItem",
    "moveToMenuItem",
    "file.rename-file",
    "convertToMenuItem",
    "importMenuItem",
    "undoMenuItem",
    "redoMenuItem",
    "cutMenuItem",
    "pasteMenuItem",
    "pasteAsPlainTextMenuItem",
    "duplicateMenuItem",
    "createParagraphMenuItem",
    "deleteParagraphMenuItem",
    "replaceMenuItem",
    "screenshotMenuItem",
    "lineEndingMenuItem",
    "paragraphMenu",
    "formatMenu",
    "sourceCodeModeMenuItem",
    "typewriterModeMenuItem",
    "focusModeMenuItem",
];

pub(crate) const WYSIWYG_EDIT_ITEMS: &[(&str, &str)] = &[
    ("edit.move-block-up", "menu.edit.moveBlockUp"),
    ("edit.move-block-down", "menu.edit.moveBlockDown"),
    ("edit.delete-range", "menu.edit.deleteRange"),
    ("edit.select-table-cell", "menu.edit.selectTableCell"),
    ("edit.select-table-row", "menu.edit.selectTableRow"),
];

fn wysiwyg_edits_enabled(flags: &PreservedMenuFlags) -> bool {
    flags.has_document && !flags.reading_mode && !flags.source_code_mode
}

fn normalize_muda_accelerator(accel: Option<String>) -> Option<String> {
    let raw = accel?;
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    let parts: Vec<String> = trimmed
        .split('+')
        .map(|part| match part.trim() {
            "Plus" => "Equal".into(),
            "," => "Comma".into(),
            "`" => "Backquote".into(),
            "-" => "Minus".into(),
            "=" => "Equal".into(),
            "_" => "Shift+Minus".into(),
            "PageUp" => "PageUp".into(),
            "PageDown" => "PageDown".into(),
            other => other.to_string(),
        })
        .collect();
    Some(parts.join("+"))
}

fn new_item(
    app: &AppHandle<Wry>,
    id: &str,
    label: &str,
    enabled: bool,
    accel: Option<String>,
) -> tauri::Result<MenuItem<Wry>> {
    let mapped = normalize_muda_accelerator(accel);
    if let Some(ref a) = mapped {
        if let Ok(item) = MenuItem::with_id(app, id, label, enabled, Some(a.as_str())) {
            return Ok(item);
        }
    }
    MenuItem::with_id(app, id, label, enabled, None::<&str>)
}

fn new_check(
    app: &AppHandle<Wry>,
    id: &str,
    label: &str,
    enabled: bool,
    checked: bool,
    accel: Option<String>,
) -> tauri::Result<CheckMenuItem<Wry>> {
    let mapped = normalize_muda_accelerator(accel);
    if let Some(ref a) = mapped {
        if let Ok(item) =
            CheckMenuItem::with_id(app, id, label, enabled, checked, Some(a.as_str()))
        {
            return Ok(item);
        }
    }
    CheckMenuItem::with_id(app, id, label, enabled, checked, None::<&str>)
}

#[derive(Debug, Clone)]
struct PreservedMenuFlags {
    is_settings: bool,
    native_attached: bool,
    source_code_mode: bool,
    reading_mode: bool,
    has_document: bool,
    typewriter: bool,
    focus: bool,
    sidebar: bool,
    tab_bar: bool,
    toc: bool,
    always_on_top: bool,
    line_ending: String,
    format_disabled: bool,
    current_formats: HashMap<String, bool>,
    current_paragraph: String,
}

impl PreservedMenuFlags {
    fn new(is_settings: bool, native_attached: bool, source_code_mode: bool) -> Self {
        Self {
            is_settings,
            native_attached,
            source_code_mode,
            reading_mode: false,
            has_document: !is_settings,
            typewriter: false,
            focus: false,
            sidebar: false,
            tab_bar: false,
            toc: false,
            always_on_top: false,
            line_ending: if cfg!(windows) {
                "crlf".to_string()
            } else {
                "lf".to_string()
            },
            format_disabled: false,
            current_formats: HashMap::new(),
            current_paragraph: String::new(),
        }
    }
}

pub struct WindowMenuState {
    flags: PreservedMenuFlags,
    pub menu: Option<Menu<Wry>>,
    pub items: HashMap<String, MenuItem<Wry>>,
    pub checks: HashMap<String, CheckMenuItem<Wry>>,
    pub submenus: HashMap<String, Submenu<Wry>>,
    pub recent_submenu: Option<Submenu<Wry>>,
    pub recent_items: Vec<MenuItem<Wry>>,
    pub underlying_enabled: HashMap<String, bool>,
}

impl WindowMenuState {
    fn empty(flags: PreservedMenuFlags) -> Self {
        Self {
            flags,
            menu: None,
            items: HashMap::new(),
            checks: HashMap::new(),
            submenus: HashMap::new(),
            recent_submenu: None,
            recent_items: Vec::new(),
            underlying_enabled: HashMap::new(),
        }
    }

    fn set_enabled_base(&mut self, id: &str, enabled: bool) {
        self.underlying_enabled.insert(id.to_string(), enabled);
        if self.flags.reading_mode && READING_MODE_IDS.contains(&id) {
            return;
        }
        if let Some(it) = self.items.get(id) {
            let _ = it.set_enabled(enabled);
        }
        if let Some(chk) = self.checks.get(id) {
            let _ = chk.set_enabled(enabled);
        }
        if let Some(sub) = self.submenus.get(id) {
            let _ = sub.set_enabled(enabled);
        }
    }

    fn set_checked(&self, id: &str, checked: bool) {
        if let Some(chk) = self.checks.get(id) {
            let _ = chk.set_checked(checked);
        }
    }

    fn sync_preserved_flags_to_widgets(&mut self) {
        let f = self.flags.clone();
        self.set_checked("sideBarMenuItem", f.sidebar);
        self.set_checked("tabBarMenuItem", f.tab_bar);
        self.set_checked("tableOfContentsMenuItem", f.toc);
        self.set_checked("typewriterModeMenuItem", f.typewriter);
        self.set_checked("focusModeMenuItem", f.focus);
        self.set_checked("sourceCodeModeMenuItem", f.source_code_mode);
        self.set_checked("readOnlyModeMenuItem", f.reading_mode);
        self.set_checked("alwaysOnTopMenuItem", f.always_on_top);
        self.set_checked("crlfLineEndingMenuItem", f.line_ending == "crlf");
        self.set_checked("lfLineEndingMenuItem", f.line_ending != "crlf");
        self.set_enabled_base("typewriterModeMenuItem", !f.source_code_mode);
        self.set_enabled_base("focusModeMenuItem", !f.source_code_mode);
        for &(state_key, _, _, fmt_key) in all_format_check_items() {
            self.set_enabled_base(state_key, !f.format_disabled);
            let checked = f.current_formats.get(fmt_key).copied().unwrap_or(false);
            self.set_checked(state_key, checked);
        }
        self.set_enabled_base("clearFormatMenuItem", !f.format_disabled);
        for &(state_key, _, _, aff_kind) in all_paragraph_items() {
            self.set_checked(state_key, f.current_paragraph == aff_kind);
        }
        self.apply_reading_mode(f.reading_mode, f.has_document);
    }

    pub fn apply_reading_mode(&mut self, reading: bool, has_document: bool) {
        self.flags.reading_mode = reading;
        self.flags.has_document = has_document;
        self.set_checked("readOnlyModeMenuItem", reading);
        self.set_enabled_base("file.save-copy", has_document);
        for &id in READING_MODE_IDS {
            let base = self.underlying_enabled.get(id).copied().unwrap_or(true);
            let eff = if reading { false } else { base };
            if let Some(it) = self.items.get(id) {
                let _ = it.set_enabled(eff);
            }
            if let Some(chk) = self.checks.get(id) {
                let _ = chk.set_enabled(eff);
            }
            if let Some(sub) = self.submenus.get(id) {
                let _ = sub.set_enabled(eff);
            }
        }
        self.sync_wysiwyg_edit_items();
    }

    fn sync_wysiwyg_edit_items(&self) {
        let enabled = wysiwyg_edits_enabled(&self.flags);
        for &(id, _) in WYSIWYG_EDIT_ITEMS {
            if let Some(item) = self.items.get(id) {
                let _ = item.set_enabled(enabled);
            }
        }
    }
}

pub struct AppMenuManager {
    preferences: Arc<PreferencesStore>,
    keybindings: Arc<KeybindingsManager>,
    recent_docs: Arc<RecentDocumentsStore>,
    windows: Mutex<HashMap<String, WindowMenuState>>,
    editor_titles: Mutex<BTreeMap<u64, String>>,
}

fn theme_item_state(
    id: &str,
    active_theme: &str,
    follow: bool,
    sys_dark: bool,
    is_dark: bool,
) -> (bool, bool) {
    // When following system appearance, only themes matching the current OS polarity are selectable.
    let enabled = !follow || is_dark == sys_dark;
    let checked = enabled && active_theme == id;
    (enabled, checked)
}

impl AppMenuManager {
    fn resolve_active_theme(&self, follow: bool, sys_dark: bool) -> String {
        if follow {
            if sys_dark {
                self.preferences.get_string("darkModeTheme", "dark")
            } else {
                self.preferences.get_string("lightModeTheme", "light")
            }
        } else {
            self.preferences.get_string("theme", "light")
        }
    }

    pub fn new(
        preferences: Arc<PreferencesStore>,
        keybindings: Arc<KeybindingsManager>,
        recent_docs: Arc<RecentDocumentsStore>,
    ) -> Self {
        Self {
            preferences,
            keybindings,
            recent_docs,
            windows: Mutex::new(HashMap::new()),
            editor_titles: Mutex::new(BTreeMap::new()),
        }
    }

    pub fn add_recently_used_document(&self, app: &AppHandle<Wry>, file_path: &str) {
        add_recent_document_os(file_path);
        let docs = self.recent_docs.add(file_path);
        self.refresh_recent_submenus(app, &docs);
    }

    pub fn relocate_recently_used_documents(
        &self,
        app: &AppHandle<Wry>,
        old_path: &str,
        new_path: &str,
    ) {
        let docs = self.recent_docs.relocate(old_path, new_path);
        self.refresh_recent_submenus(app, &docs);
    }

    pub fn remove_recently_used_document(&self, app: &AppHandle<Wry>, file_path: &str) {
        let docs = self.recent_docs.remove(file_path);
        self.refresh_recent_submenus(app, &docs);
    }

    pub fn get_recently_used_documents(&self) -> Vec<String> {
        self.recent_docs
            .read()
            .into_iter()
            .map(|d| d.pathname)
            .collect()
    }

    pub fn clear_recently_used_documents(&self, app: &AppHandle<Wry>) {
        clear_recent_documents_os();
        self.recent_docs.clear();
        self.refresh_recent_submenus(app, &[]);
    }

    fn refresh_recent_submenus(&self, app: &AppHandle<Wry>, docs: &[RecentDocument]) {
        let mut guard = lock_unpoisoned(&self.windows);
        for state in guard.values_mut() {
            let Some(sub) = state.recent_submenu.clone() else {
                continue;
            };
            while let Ok(Some(item)) = sub.remove_at(0) {
                let _ = item;
            }
            state.recent_items.clear();
            for doc in docs.iter().take(12) {
                let id = format!("recent.open:{}", doc.pathname);
                if let Ok(it) = new_item(app, &id, &doc.pathname, true, None) {
                    let _ = sub.append(&it);
                    state.recent_items.push(it);
                }
            }
            if docs.len() > 12 {
                if let Ok(more) = new_item(
                    app,
                    "file.open-recent-more",
                    &t("menu.file.openRecentMore"),
                    true,
                    None,
                ) {
                    let _ = sub.append(&more);
                    state.recent_items.push(more);
                }
            }
            if !docs.is_empty() {
                if let Ok(sep) = PredefinedMenuItem::separator(app) {
                    let _ = sub.append(&sep);
                }
            }
            if let Ok(clr) = new_item(
                app,
                "file.clear-recent",
                &t("menu.file.clearRecentlyUsed"),
                true,
                None,
            ) {
                let _ = sub.append(&clr);
                state.recent_items.push(clr);
            }
        }
    }

    /// Registers a settings window; builds the native menu immediately only when
    /// `attach_native` is true (defers allocation in custom titlebar mode).
    pub fn register_settings_window(
        &self,
        app: &AppHandle<Wry>,
        label: &str,
        attach_native: bool,
    ) -> tauri::Result<Option<Menu<Wry>>> {
        let flags = PreservedMenuFlags::new(true, attach_native, false);
        if attach_native {
            let state = self.construct_settings_state(app, label, flags)?;
            let menu = state.menu.clone();
            lock_unpoisoned(&self.windows).insert(label.to_string(), state);
            Ok(menu)
        } else {
            lock_unpoisoned(&self.windows)
                .insert(label.to_string(), WindowMenuState::empty(flags));
            Ok(None)
        }
    }

    /// Registers an editor window; builds the native menu immediately only when
    /// `attach_native` is true (defers allocation in custom titlebar mode).
    pub fn register_editor_window(
        &self,
        app: &AppHandle<Wry>,
        label: &str,
        source_code_mode: bool,
        attach_native: bool,
    ) -> tauri::Result<Option<Menu<Wry>>> {
        let flags = PreservedMenuFlags::new(false, attach_native, source_code_mode);
        if attach_native {
            let state = self.construct_editor_state(app, label, flags)?;
            let menu = state.menu.clone();
            lock_unpoisoned(&self.windows).insert(label.to_string(), state);
            Ok(menu)
        } else {
            lock_unpoisoned(&self.windows)
                .insert(label.to_string(), WindowMenuState::empty(flags));
            Ok(None)
        }
    }

    fn construct_settings_state(
        &self,
        app: &AppHandle<Wry>,
        label: &str,
        flags: PreservedMenuFlags,
    ) -> tauri::Result<WindowMenuState> {
        let mut items = HashMap::new();
        let mut checks = HashMap::new();
        let mut submenus = HashMap::new();
        let menu = Menu::new(app)?;

        let file_sub = self.build_file_submenu(app, &mut items, &mut checks, &mut submenus)?;
        let edit_sub = SubmenuBuilder::new(app, t("menu.edit.edit"))
            .item(&new_item(app, "pref.cut", &t("menu.edit.cut"), true, self.keybindings.get_accelerator("edit.cut"))?)
            .item(&new_item(app, "pref.copy", &t("menu.edit.copy"), true, self.keybindings.get_accelerator("edit.copy"))?)
            .item(&new_item(app, "pref.paste", &t("menu.edit.paste"), true, self.keybindings.get_accelerator("edit.paste"))?)
            .separator()
            .item(&new_item(app, "pref.selectAll", &t("menu.edit.selectAll"), true, self.keybindings.get_accelerator("edit.select-all"))?)
            .build()?;
        let win_sub = self.build_window_submenu(app, label, &mut items, &mut checks)?;
        submenus.insert("windowMenu".into(), win_sub.clone());
        let theme_sub = self.build_theme_submenu(app, &mut checks)?;
        let help_sub = self.build_help_submenu(app, &mut items)?;

        let (file_m, recent_sub, recent_items) = file_sub;
        menu.append(&file_m)?;
        menu.append(&edit_sub)?;
        menu.append(&win_sub)?;
        menu.append(&theme_sub)?;
        menu.append(&help_sub)?;
        if !cfg!(target_os = "macos") {
            let settings_it = new_item(
                app,
                "file.preferences",
                &t("menu.settings"),
                true,
                self.keybindings.get_accelerator("file.preferences"),
            )?;
            menu.append(&settings_it)?;
        }

        let mut state = WindowMenuState {
            flags,
            menu: Some(menu),
            items,
            checks,
            submenus,
            recent_submenu: Some(recent_sub),
            recent_items,
            underlying_enabled: HashMap::new(),
        };
        state.sync_preserved_flags_to_widgets();
        Ok(state)
    }

    fn construct_editor_state(
        &self,
        app: &AppHandle<Wry>,
        label: &str,
        flags: PreservedMenuFlags,
    ) -> tauri::Result<WindowMenuState> {
        let mut items = HashMap::new();
        let mut checks = HashMap::new();
        let mut submenus = HashMap::new();
        let menu = Menu::new(app)?;

        if cfg!(target_os = "macos") {
            let mt_sub = self.build_macos_app_submenu(app, &mut items)?;
            menu.append(&mt_sub)?;
        }

        let (file_sub, recent_sub, recent_items) =
            self.build_file_submenu(app, &mut items, &mut checks, &mut submenus)?;
        let edit_sub = self.build_edit_submenu(app, &mut items, &mut checks, &mut submenus)?;
        let para_sub = self.build_paragraph_submenu(app, &mut checks)?;
        submenus.insert("paragraphMenu".into(), para_sub.clone());
        let fmt_sub = self.build_format_submenu(app, &mut items, &mut checks)?;
        submenus.insert("formatMenu".into(), fmt_sub.clone());
        let win_sub = self.build_window_submenu(app, label, &mut items, &mut checks)?;
        submenus.insert("windowMenu".into(), win_sub.clone());
        let theme_sub = self.build_theme_submenu(app, &mut checks)?;
        let view_sub = self.build_view_submenu(app, &mut items, &mut checks)?;
        let help_sub = self.build_help_submenu(app, &mut items)?;

        menu.append(&file_sub)?;
        menu.append(&edit_sub)?;
        menu.append(&para_sub)?;
        menu.append(&fmt_sub)?;
        menu.append(&win_sub)?;
        menu.append(&theme_sub)?;
        menu.append(&view_sub)?;
        menu.append(&help_sub)?;
        if !cfg!(target_os = "macos") {
            let settings_it = new_item(
                app,
                "file.preferences",
                &t("menu.settings"),
                true,
                self.keybindings.get_accelerator("file.preferences"),
            )?;
            menu.append(&settings_it)?;
        }

        let mut state = WindowMenuState {
            flags,
            menu: Some(menu),
            items,
            checks,
            submenus,
            recent_submenu: Some(recent_sub),
            recent_items,
            underlying_enabled: HashMap::new(),
        };
        state.sync_preserved_flags_to_widgets();
        Ok(state)
    }

    pub fn remove_window(self: &Arc<Self>, app: &AppHandle<Wry>, label: &str, numeric_id: u64) {
        lock_unpoisoned(&self.windows).remove(label);
        let removed = lock_unpoisoned(&self.editor_titles).remove(&numeric_id);
        if removed.is_some() {
            self.refresh_editor_window_menus(app);
        }
    }

    pub fn update_editor_window(self: &Arc<Self>, app: &AppHandle<Wry>, numeric_id: u64, title: String) {
        let changed = {
            let menus = lock_unpoisoned(&self.windows);
            if !menus.contains_key(&format!("editor-{numeric_id}")) {
                return;
            }
            let mut windows = lock_unpoisoned(&self.editor_titles);
            if windows.get(&numeric_id) == Some(&title) {
                false
            } else {
                windows.insert(numeric_id, title);
                true
            }
        };
        if changed {
            self.refresh_editor_window_menus(app);
        }
    }

    fn editor_window_items(&self, label: &str) -> Vec<(String, String, bool)> {
        lock_unpoisoned(&self.editor_titles)
            .iter()
            .map(|(number, title)| {
                let current = label == format!("editor-{number}");
                let title = if title.is_empty() {
                    t_with("menu.window.editorWindow", &[("number", &number.to_string())])
                } else {
                    title.clone()
                };
                (format!("window.activate:{number}"), title, current)
            })
            .collect()
    }

    fn refresh_editor_window_menus(self: &Arc<Self>, app: &AppHandle<Wry>) {
        let manager = Arc::clone(self);
        let app_handle = app.clone();
        let _ = app.run_on_main_thread(move || {
            let menus: Vec<_> = lock_unpoisoned(&manager.windows)
                .iter()
                .filter_map(|(label, state)| {
                    state.submenus.get("windowMenu").map(|menu| (label.clone(), menu.clone()))
                })
                .collect();
            for (label, menu) in menus {
                if let Ok(items) = menu.items() {
                    for item in items.iter().rev().filter(|i| i.id().0.starts_with("window.activate:")) {
                        let _ = menu.remove(item);
                    }
                }
                let _ = manager.append_editor_window_items(&app_handle, &menu, &label);
            }
        });
    }

    fn append_editor_window_items(
        &self,
        app: &AppHandle<Wry>,
        menu: &Submenu<Wry>,
        label: &str,
    ) -> tauri::Result<()> {
        for (id, title, current) in self.editor_window_items(label) {
            let item = new_check(app, &id, &title, !current, current, None)?;
            menu.append(&item)?;
        }
        Ok(())
    }

    pub fn get_window_menu(&self, label: &str) -> Option<Menu<Wry>> {
        lock_unpoisoned(&self.windows)
            .get(label)
            .and_then(|s| s.menu.clone())
    }

    pub fn rebuild_all(&self, app: &AppHandle<Wry>) {
        let existing: Vec<(String, PreservedMenuFlags, bool)> = lock_unpoisoned(&self.windows)
            .iter()
            .map(|(k, v)| (k.clone(), v.flags.clone(), v.menu.is_some()))
            .collect();
        for (label, flags, was_built) in existing {
            if !flags.native_attached && !was_built {
                // Deferred menu hasn't been constructed yet; it will build with current prefs on demand.
                continue;
            }
            let built = if flags.is_settings {
                self.construct_settings_state(app, &label, flags.clone())
            } else {
                self.construct_editor_state(app, &label, flags.clone())
            };
            if let Ok(state) = built {
                let native_menu = if flags.native_attached {
                    state.menu.clone()
                } else {
                    None
                };
                lock_unpoisoned(&self.windows).insert(label.clone(), state);
                if let Some(menu) = native_menu {
                    if let Some(win) = app.get_webview_window(&label) {
                        let _ = win.set_menu(menu);
                    }
                }
            }
        }
    }

    pub fn popup_application_menu(
        &self,
        app: &AppHandle<Wry>,
        window: &WebviewWindow<Wry>,
        x: f64,
        y: f64,
    ) {
        let label = window.label().to_string();
        let menu_opt = {
            let guard = lock_unpoisoned(&self.windows);
            guard.get(&label).and_then(|s| s.menu.clone())
        };
        let menu = match menu_opt {
            Some(m) => Some(m),
            None => {
                let flags = {
                    let guard = lock_unpoisoned(&self.windows);
                    guard.get(&label).map(|s| s.flags.clone())
                };
                let Some(flags) = flags else {
                    return;
                };
                let built = if flags.is_settings {
                    self.construct_settings_state(app, &label, flags)
                } else {
                    self.construct_editor_state(app, &label, flags)
                };
                match built {
                    Ok(state) => {
                        let m = state.menu.clone();
                        lock_unpoisoned(&self.windows).insert(label, state);
                        m
                    }
                    Err(err) => {
                        log::warn!("Failed to lazily build application menu: {}", err);
                        None
                    }
                }
            }
        };
        if let Some(menu) = menu {
            let _ = menu.popup_at(
                window.as_ref().window(),
                Position::Logical(LogicalPosition::new(x, y)),
            );
        }
    }

    pub fn update_sidebar_menu(&self, label: &str, visible: bool) {
        if let Some(state) = lock_unpoisoned(&self.windows).get_mut(label) {
            state.flags.sidebar = visible;
            state.set_checked("sideBarMenuItem", visible);
        }
    }

    pub fn update_line_ending_menu(&self, label: &str, line_ending: &str) {
        if let Some(state) = lock_unpoisoned(&self.windows).get_mut(label) {
            state.flags.line_ending = line_ending.to_string();
            state.set_checked("crlfLineEndingMenuItem", line_ending == "crlf");
            state.set_checked("lfLineEndingMenuItem", line_ending != "crlf");
        }
    }

    pub fn get_application_menu_template(&self, label: &str) -> Vec<MenuTemplateItem> {
        let Some(flags) = lock_unpoisoned(&self.windows)
            .get(label)
            .map(|s| s.flags.clone())
        else {
            return Vec::new();
        };
        if flags.is_settings {
            let kb = &self.keybindings;
            let mut top = vec![
                self.build_file_submenu_template(&flags),
                tpl_submenu(
                    "edit",
                    t("menu.edit.edit"),
                    true,
                    vec![
                        tpl_item("pref.cut", t("menu.edit.cut"), true, kb.get_accelerator("edit.cut")),
                        tpl_item("pref.copy", t("menu.edit.copy"), true, kb.get_accelerator("edit.copy")),
                        tpl_item("pref.paste", t("menu.edit.paste"), true, kb.get_accelerator("edit.paste")),
                        tpl_separator(),
                        tpl_item("pref.selectAll", t("menu.edit.selectAll"), true, kb.get_accelerator("edit.select-all")),
                    ],
                ),
                self.build_window_submenu_template(label, &flags),
                self.build_theme_submenu_template(),
                self.build_help_submenu_template(),
            ];
            if !cfg!(target_os = "macos") {
                top.push(tpl_separator());
                top.push(tpl_item(
                    "file.preferences",
                    t("menu.settings"),
                    true,
                    kb.get_accelerator("file.preferences"),
                ));
            }
            top
        } else {
            let mut top = Vec::with_capacity(if cfg!(target_os = "macos") { 9 } else { 10 });
            if cfg!(target_os = "macos") {
                top.push(self.build_macos_app_submenu_template());
            }
            top.push(self.build_file_submenu_template(&flags));
            top.push(self.build_edit_submenu_template(&flags));
            top.push(self.build_paragraph_submenu_template(&flags));
            top.push(self.build_format_submenu_template(&flags));
            top.push(self.build_window_submenu_template(label, &flags));
            top.push(self.build_theme_submenu_template());
            top.push(self.build_view_submenu_template(&flags));
            top.push(self.build_help_submenu_template());
            if !cfg!(target_os = "macos") {
                top.push(tpl_separator());
                top.push(tpl_item(
                    "file.preferences",
                    t("menu.settings"),
                    true,
                    self.keybindings.get_accelerator("file.preferences"),
                ));
            }
            top
        }
    }

    pub fn update_format_menu(&self, label: &str, is_disabled: bool, payload: &SelectionFormatState) {
        let mut guard = lock_unpoisoned(&self.windows);
        let Some(state) = guard.get_mut(label) else {
            return;
        };
        let formats = payload.formats.clone().unwrap_or_default();
        // Persist live selection state even when native menu widgets are deferred in custom titlebar mode.
        state.flags.format_disabled = is_disabled;
        state.flags.current_formats = formats;
        for &(state_key, _, _, fmt_key) in all_format_check_items() {
            state.set_enabled_base(state_key, !is_disabled);
            let checked = state
                .flags
                .current_formats
                .get(fmt_key)
                .copied()
                .unwrap_or(false);
            state.set_checked(state_key, checked);
        }
        state.set_enabled_base("clearFormatMenuItem", !is_disabled);
    }

    pub fn update_paragraph_menu(&self, label: &str, payload: &SelectionFormatState) {
        let mut guard = lock_unpoisoned(&self.windows);
        let Some(state) = guard.get_mut(label) else {
            return;
        };
        let aff_type = payload
            .affiliation
            .get("type")
            .and_then(|v| v.as_str())
            .unwrap_or("");
        state.flags.current_paragraph = aff_type.to_string();
        for &(state_key, _, _, kind) in all_paragraph_items() {
            state.set_checked(state_key, aff_type == kind);
        }
    }

    pub fn update_view_layout(&self, label: &str, change: &serde_json::Value) {
        let mut guard = lock_unpoisoned(&self.windows);
        let Some(state) = guard.get_mut(label) else {
            return;
        };
        if let Some(v) = change.get("showSideBar").and_then(|b| b.as_bool()) {
            state.flags.sidebar = v;
            state.set_checked("sideBarMenuItem", v);
        }
        if let Some(v) = change.get("showTabBar").and_then(|b| b.as_bool()) {
            state.flags.tab_bar = v;
            state.set_checked("tabBarMenuItem", v);
        }
        if let Some(v) = change.get("showToc").and_then(|b| b.as_bool()) {
            state.flags.toc = v;
            state.set_checked("tableOfContentsMenuItem", v);
        }
        if let Some(v) = change.get("typewriter").and_then(|b| b.as_bool()) {
            state.flags.typewriter = v;
            state.set_checked("typewriterModeMenuItem", v);
        }
        if let Some(v) = change.get("focus").and_then(|b| b.as_bool()) {
            state.flags.focus = v;
            state.set_checked("focusModeMenuItem", v);
        }
        if let Some(v) = change.get("sourceCode").and_then(|b| b.as_bool()) {
            state.flags.source_code_mode = v;
            state.set_checked("sourceCodeModeMenuItem", v);
            state.set_enabled_base("typewriterModeMenuItem", !v);
            state.set_enabled_base("focusModeMenuItem", !v);
            state.sync_wysiwyg_edit_items();
        }
    }

    pub fn update_reading_mode(&self, label: &str, reading: bool, has_document: bool) {
        if let Some(state) = lock_unpoisoned(&self.windows).get_mut(label) {
            state.apply_reading_mode(reading, has_document);
        }
    }

    pub fn update_always_on_top(&self, label: &str, flag: bool) {
        if let Some(state) = lock_unpoisoned(&self.windows).get_mut(label) {
            state.flags.always_on_top = flag;
            state.set_checked("alwaysOnTopMenuItem", flag);
        }
    }

    pub fn update_source_code_mode(&self, label: &str, enabled: bool) {
        if let Some(state) = lock_unpoisoned(&self.windows).get_mut(label) {
            state.flags.source_code_mode = enabled;
            state.set_checked("sourceCodeModeMenuItem", enabled);
            state.set_enabled_base("typewriterModeMenuItem", !enabled);
            state.set_enabled_base("focusModeMenuItem", !enabled);
            state.sync_wysiwyg_edit_items();
        }
    }

    pub fn update_theme_checks(&self) {
        let follow = self.preferences.get_bool("followSystemTheme", false);
        let sys_dark = crate::preferences::should_use_dark_colors();
        let active = self.resolve_active_theme(follow, sys_dark);
        let guard = lock_unpoisoned(&self.windows);
        for state in guard.values() {
            for &id in crate::config::THEME_IDS {
                let key = format!("theme.{}", id);
                let is_dark = crate::config::is_dark_theme_id(Some(id));
                let (enabled, checked) = theme_item_state(id, &active, follow, sys_dark, is_dark);
                state.set_checked(&key, checked);
                if let Some(chk) = state.checks.get(&key) {
                    let _ = chk.set_enabled(enabled);
                }
            }
        }
    }

    fn build_macos_app_submenu(
        &self,
        app: &AppHandle<Wry>,
        items: &mut HashMap<String, MenuItem<Wry>>,
    ) -> tauri::Result<Submenu<Wry>> {
        let about = new_item(app, "help.about", &t("menu.marktext.about"), true, None)?;
        let prefs = new_item(
            app,
            "file.preferences",
            &t("menu.marktext.preferences"),
            true,
            self.keybindings.get_accelerator("file.preferences"),
        )?;
        let services = Submenu::with_id(app, "mt.services", &t("menu.marktext.services"), true)?;
        let hide = new_item(app, "mt.hide", &t("menu.marktext.hide"), true, self.keybindings.get_accelerator("mt.hide"))?;
        let hide_others = new_item(app, "mt.hide-others", &t("menu.marktext.hideOthers"), true, self.keybindings.get_accelerator("mt.hide-others"))?;
        let show_all = new_item(app, "mt.show-all", &t("menu.marktext.showAll"), true, None)?;
        let quit = new_item(app, "file.quit", &t("menu.marktext.quit"), true, self.keybindings.get_accelerator("file.quit"))?;
        items.insert("mt.about".into(), about.clone());
        SubmenuBuilder::new(app, t("menu.marktext.title"))
            .item(&about)
            .item(&prefs)
            .separator()
            .item(&services)
            .separator()
            .item(&hide)
            .item(&hide_others)
            .item(&show_all)
            .separator()
            .item(&quit)
            .build()
    }

    fn build_file_submenu(
        &self,
        app: &AppHandle<Wry>,
        items: &mut HashMap<String, MenuItem<Wry>>,
        checks: &mut HashMap<String, CheckMenuItem<Wry>>,
        submenus: &mut HashMap<String, Submenu<Wry>>,
    ) -> tauri::Result<(Submenu<Wry>, Submenu<Wry>, Vec<MenuItem<Wry>>)> {
        let kb = &self.keybindings;
        let auto_save = self.preferences.get_bool("autoSave", false);
        let reading_close_hint = t("readingMode.closeSave");
        let reading_export_hint = t("readingMode.exportSource");
        let _ = (reading_close_hint, reading_export_hint);

        let new_tab = new_item(app, "file.new-tab", &t("menu.file.newTab"), true, kb.get_accelerator("file.new-tab"))?;
        let new_win = new_item(app, "file.new-window", &t("menu.file.newWindow"), true, kb.get_accelerator("file.new-window"))?;
        let open_file = new_item(app, "file.open-file", &t("menu.file.openFile"), true, kb.get_accelerator("file.open-file"))?;
        let open_folder = new_item(app, "file.open-folder", &t("menu.file.openFolder"), true, kb.get_accelerator("file.open-folder"))?;

        let recent_sub = Submenu::with_id(app, "file.open-recent", &t("menu.file.openRecent"), true)?;
        let mut recent_items = Vec::new();
        let docs = self.recent_docs.read();
        for doc in docs.iter().take(12) {
            let it = new_item(app, &format!("recent.open:{}", doc.pathname), &doc.pathname, true, None)?;
            recent_sub.append(&it)?;
            recent_items.push(it);
        }
        if docs.len() > 12 {
            let more = new_item(app, "file.open-recent-more", &t("menu.file.openRecentMore"), true, None)?;
            recent_sub.append(&more)?;
            recent_items.push(more);
        }
        if !docs.is_empty() {
            recent_sub.append(&PredefinedMenuItem::separator(app)?)?;
        }
        let clr = new_item(app, "file.clear-recent", &t("menu.file.clearRecentlyUsed"), true, None)?;
        recent_sub.append(&clr)?;
        recent_items.push(clr);

        let drafts = new_item(app, "file.recover-drafts", &t("drafts.title"), true, None)?;
        let save = new_item(app, "file.save", &t("menu.file.save"), true, kb.get_accelerator("file.save"))?;
        let save_as = new_item(app, "file.save-as", &t("menu.file.saveAs"), true, kb.get_accelerator("file.save-as"))?;
        let save_copy = new_item(app, "file.save-copy", &t("menu.file.saveCopy"), true, kb.get_accelerator("file.save-copy"))?;
        let auto_save_chk = new_check(app, "file.auto-save", &t("menu.file.autoSave"), true, auto_save, None)?;
        let move_to = new_item(app, "file.move-file", &t("menu.file.moveTo"), true, kb.get_accelerator("file.move-file"))?;
        let rename = new_item(app, "file.rename-file", &t("menu.file.rename"), true, kb.get_accelerator("file.rename-file"))?;
        let undo_file = new_item(app, "file.undo-file-operation", &t("menu.file.undoFileOperation"), true, kb.get_accelerator("file.undo-file-operation"))?;

        let export_html = new_item(app, "file.export-html", &t("menu.file.exportHtml"), true, None)?;
        let export_pdf = new_item(app, "file.export-file.pdf", &t("menu.file.exportPdf"), true, kb.get_accelerator("file.export-file.pdf"))?;
        let export_image = new_item(app, "file.export-image", &t("menu.file.exportImage"), true, None)?;
        let show_pandoc_convert = self.preferences.get_bool("showPandocConvert", false);
        let mut export_builder = SubmenuBuilder::new(app, t("menu.file.export"))
            .item(&export_html)
            .item(&export_pdf)
            .item(&export_image);
        if show_pandoc_convert {
            let mut pandoc_sub = SubmenuBuilder::new(app, t("menu.file.convertWithPandoc"));
            for fmt in PANDOC_EXPORT_FORMATS {
                let item = new_item(app, &format!("file.export-pandoc.{}", fmt.id), fmt.label, true, None)?;
                pandoc_sub = pandoc_sub.item(&item);
            }
            let pandoc_built = pandoc_sub.build()?;
            submenus.insert("convertToMenuItem".into(), pandoc_built.clone());
            export_builder = export_builder.item(&pandoc_built);
        }
        let export_sub = export_builder.build()?;

        let import_it = new_item(app, "file.import", &t("menu.file.import"), true, None)?;
        let print_it = new_item(app, "file.print", &t("menu.file.print"), true, kb.get_accelerator("file.print"))?;
        let close_tab = new_item(app, "file.close-tab", &t("menu.file.closeTab"), true, kb.get_accelerator("file.close-tab"))?;
        let reopen = new_item(app, "file.reopen-closed-document", &t("menu.file.reopenClosedDocument"), true, kb.get_accelerator("file.reopen-closed-document"))?;
        let close_win = new_item(app, "file.close-window", &t("menu.file.closeWindow"), true, kb.get_accelerator("file.close-window"))?;
        let quit = new_item(app, "file.quit", &t("menu.file.quit"), true, kb.get_accelerator("file.quit"))?;

        items.insert("saveMenuItem".into(), save.clone());
        items.insert("saveAsMenuItem".into(), save_as.clone());
        items.insert("file.save-copy".into(), save_copy.clone());
        items.insert("moveToMenuItem".into(), move_to.clone());
        items.insert("file.rename-file".into(), rename.clone());
        items.insert("importMenuItem".into(), import_it.clone());
        checks.insert("autoSaveMenuItem".into(), auto_save_chk.clone());

        let file_sub = SubmenuBuilder::new(app, t("menu.file.file"))
            .item(&new_tab)
            .item(&new_win)
            .separator()
            .item(&open_file)
            .item(&open_folder)
            .item(&recent_sub)
            .item(&drafts)
            .separator()
            .item(&save)
            .item(&save_as)
            .item(&save_copy)
            .item(&auto_save_chk)
            .separator()
            .item(&move_to)
            .item(&rename)
            .item(&undo_file)
            .separator()
            .item(&export_sub)
            .item(&import_it)
            .item(&print_it)
            .separator()
            .item(&close_tab)
            .item(&reopen)
            .item(&close_win)
            .item(&quit)
            .build()?;

        Ok((file_sub, recent_sub, recent_items))
    }

    fn build_edit_submenu(
        &self,
        app: &AppHandle<Wry>,
        items: &mut HashMap<String, MenuItem<Wry>>,
        checks: &mut HashMap<String, CheckMenuItem<Wry>>,
        submenus: &mut HashMap<String, Submenu<Wry>>,
    ) -> tauri::Result<Submenu<Wry>> {
        let kb = &self.keybindings;
        let undo = new_item(app, "edit.undo", &t("menu.edit.undo"), true, kb.get_accelerator("edit.undo"))?;
        let redo = new_item(app, "edit.redo", &t("menu.edit.redo"), true, kb.get_accelerator("edit.redo"))?;
        let cut = new_item(app, "edit.cut", &t("menu.edit.cut"), true, kb.get_accelerator("edit.cut"))?;
        let copy = new_item(app, "edit.copy", &t("menu.edit.copy"), true, kb.get_accelerator("edit.copy"))?;
        let paste = new_item(app, "edit.paste", &t("menu.edit.paste"), true, kb.get_accelerator("edit.paste"))?;
        let copy_rich = new_item(app, "edit.copy-as-rich", &t("menu.edit.copyAsRich"), true, kb.get_accelerator("edit.copy-as-rich"))?;
        let copy_html = new_item(app, "edit.copy-as-html", &t("menu.edit.copyAsHtml"), true, kb.get_accelerator("edit.copy-as-html"))?;
        let paste_plain = new_item(app, "edit.paste-as-plaintext", &t("menu.edit.pasteAsPlainText"), true, kb.get_accelerator("edit.paste-as-plaintext"))?;
        let select_all = new_item(app, "edit.select-all", &t("menu.edit.selectAll"), true, kb.get_accelerator("edit.select-all"))?;
        let duplicate = new_item(app, "edit.duplicate", &t("menu.edit.duplicate"), true, kb.get_accelerator("edit.duplicate"))?;
        let create_para = new_item(app, "edit.create-paragraph", &t("menu.edit.createParagraph"), true, kb.get_accelerator("edit.create-paragraph"))?;
        let delete_para = new_item(app, "edit.delete-paragraph", &t("menu.edit.deleteParagraph"), true, kb.get_accelerator("edit.delete-paragraph"))?;
        let find = new_item(app, "edit.find", &t("menu.edit.find"), true, kb.get_accelerator("edit.find"))?;
        let find_next = new_item(app, "edit.find-next", &t("menu.edit.findNext"), true, kb.get_accelerator("edit.find-next"))?;
        let find_prev = new_item(app, "edit.find-previous", &t("menu.edit.findPrevious"), true, kb.get_accelerator("edit.find-previous"))?;
        let replace = new_item(app, "edit.replace", &t("menu.edit.replace"), true, kb.get_accelerator("edit.replace"))?;
        let find_folder = new_item(app, "edit.find-in-folder", &t("menu.edit.findInFolder"), true, kb.get_accelerator("edit.find-in-folder"))?;
        let screenshot = new_item(app, "edit.screenshot", &t("menu.edit.screenshot"), true, kb.get_accelerator("edit.screenshot"))?;

        let crlf = new_check(app, "edit.line-ending.crlf", &t("menu.edit.lineEndingCrlf"), true, cfg!(windows), None)?;
        let lf = new_check(app, "edit.line-ending.lf", &t("menu.edit.lineEndingLf"), true, !cfg!(windows), None)?;
        let le_sub = SubmenuBuilder::new(app, t("menu.edit.lineEnding"))
            .item(&crlf)
            .item(&lf)
            .build()?;

        items.insert("undoMenuItem".into(), undo.clone());
        items.insert("redoMenuItem".into(), redo.clone());
        items.insert("cutMenuItem".into(), cut.clone());
        items.insert("pasteMenuItem".into(), paste.clone());
        items.insert("pasteAsPlainTextMenuItem".into(), paste_plain.clone());
        items.insert("duplicateMenuItem".into(), duplicate.clone());
        items.insert("createParagraphMenuItem".into(), create_para.clone());
        items.insert("deleteParagraphMenuItem".into(), delete_para.clone());
        items.insert("replaceMenuItem".into(), replace.clone());
        items.insert("screenshotMenuItem".into(), screenshot.clone());
        checks.insert("crlfLineEndingMenuItem".into(), crlf);
        checks.insert("lfLineEndingMenuItem".into(), lf);
        submenus.insert("lineEndingMenuItem".into(), le_sub.clone());

        let mut edit_menu = SubmenuBuilder::new(app, t("menu.edit.edit"))
            .item(&undo)
            .item(&redo)
            .separator()
            .item(&cut)
            .item(&copy)
            .item(&paste)
            .separator()
            .item(&copy_rich)
            .item(&copy_html)
            .item(&paste_plain)
            .separator()
            .item(&select_all)
            .separator()
            .item(&duplicate)
            .item(&create_para)
            .item(&delete_para);

        // A native accelerator would intercept these shortcuts even while an input field has focus.
        for &(id, label) in WYSIWYG_EDIT_ITEMS {
            let item = new_item(app, id, &t(label), true, None)?;
            edit_menu = edit_menu.item(&item);
            items.insert(id.into(), item);
        }

        let mut images = SubmenuBuilder::new(app, t("images.title"));
        for &(id, label) in DOCUMENT_IMAGE_ITEMS {
            let item = new_item(app, id, &t(label), true, None)?;
            images = images.item(&item);
        }
        let images = images.build()?;

        edit_menu
            .separator()
            .item(&find)
            .item(&find_next)
            .item(&find_prev)
            .item(&replace)
            .separator()
            .item(&find_folder)
            .item(&images)
            .separator()
            .item(&screenshot)
            .separator()
            .item(&le_sub)
            .build()
    }

    fn build_paragraph_submenu(
        &self,
        app: &AppHandle<Wry>,
        checks: &mut HashMap<String, CheckMenuItem<Wry>>,
    ) -> tauri::Result<Submenu<Wry>> {
        let kb = &self.keybindings;
        let mut builder = SubmenuBuilder::new(app, t("menu.paragraph.paragraph"));
        for &(check_id, cmd_id, i18n_key, _) in PARA_HEADING_ITEMS {
            let chk = new_check(app, cmd_id, &t(i18n_key), true, false, kb.get_accelerator(cmd_id))?;
            checks.insert(check_id.into(), chk.clone());
            builder = builder.item(&chk);
        }
        builder = builder
            .separator()
            .item(&new_item(app, "paragraph.upgrade-heading", &t("menu.paragraph.promoteHeading"), true, kb.get_accelerator("paragraph.upgrade-heading"))?)
            .item(&new_item(app, "paragraph.degrade-heading", &t("menu.paragraph.demoteHeading"), true, kb.get_accelerator("paragraph.degrade-heading"))?)
            .separator();

        let show_github_alerts = self.preferences.get_bool("githubAlerts", false);
        let show_tex_math = self.preferences.get_bool("texMathDollars", true);
        for &(check_id, cmd_id, i18n_key, _) in PARA_BLOCK_ITEMS {
            let visible = match cmd_id {
                "paragraph.github-alerts" => show_github_alerts,
                "paragraph.math-formula" => show_tex_math,
                _ => true,
            };
            if !visible {
                continue;
            }
            let chk = new_check(app, cmd_id, &t(i18n_key), true, false, kb.get_accelerator(cmd_id))?;
            checks.insert(check_id.into(), chk.clone());
            builder = builder.item(&chk);
        }
        builder = builder
            .item(&new_item(app, "paragraph.table-of-contents", &t("menu.paragraph.tableOfContents"), true, kb.get_accelerator("paragraph.table-of-contents"))?)
            .separator();

        for &(check_id, cmd_id, i18n_key, _) in PARA_LIST_ITEMS {
            let chk = new_check(app, cmd_id, &t(i18n_key), true, false, kb.get_accelerator(cmd_id))?;
            checks.insert(check_id.into(), chk.clone());
            builder = builder.item(&chk);
        }
        builder = builder
            .separator()
            .item(&new_item(app, "paragraph.loose-list-item", &t("menu.paragraph.looseListItem"), true, kb.get_accelerator("paragraph.loose-list-item"))?)
            .separator();

        for &(check_id, cmd_id, i18n_key, _) in PARA_TRAILING_ITEMS {
            let chk = new_check(app, cmd_id, &t(i18n_key), true, false, kb.get_accelerator(cmd_id))?;
            checks.insert(check_id.into(), chk.clone());
            builder = builder.item(&chk);
        }
        builder.build()
    }

    fn build_format_submenu(
        &self,
        app: &AppHandle<Wry>,
        items: &mut HashMap<String, MenuItem<Wry>>,
        checks: &mut HashMap<String, CheckMenuItem<Wry>>,
    ) -> tauri::Result<Submenu<Wry>> {
        let kb = &self.keybindings;
        let mut builder = SubmenuBuilder::new(app, t("menu.format.format"));
        for &(check_id, cmd_id, i18n_key, _) in FORMAT_STYLE_ITEMS {
            let chk = new_check(app, cmd_id, &t(i18n_key), true, false, kb.get_accelerator(cmd_id))?;
            checks.insert(check_id.into(), chk.clone());
            builder = builder.item(&chk);
        }
        builder = builder.separator();
        let show_tex_math = self.preferences.get_bool("texMathDollars", true);
        for &(check_id, cmd_id, i18n_key, _) in FORMAT_INLINE_ITEMS {
            if cmd_id == "format.inline-math" && !show_tex_math {
                continue;
            }
            let chk = new_check(app, cmd_id, &t(i18n_key), true, false, kb.get_accelerator(cmd_id))?;
            checks.insert(check_id.into(), chk.clone());
            builder = builder.item(&chk);
        }
        builder = builder.separator();
        let strike = new_check(app, "format.strike", &t("menu.format.strikethrough"), true, false, kb.get_accelerator("format.strike"))?;
        let hyperlink = new_check(app, "format.hyperlink", &t("menu.format.hyperlink"), true, false, kb.get_accelerator("format.hyperlink"))?;
        let image = new_check(app, "format.image", &t("menu.format.image"), true, false, kb.get_accelerator("format.image"))?;
        let clear_fmt = new_item(app, "format.clear-format", &t("menu.format.clearFormat"), true, kb.get_accelerator("format.clear-format"))?;
        checks.insert("strikeMenuItem".into(), strike.clone());
        checks.insert("hyperlinkMenuItem".into(), hyperlink.clone());
        checks.insert("imageMenuItem".into(), image.clone());
        items.insert("clearFormatMenuItem".into(), clear_fmt.clone());

        builder
            .item(&strike)
            .separator()
            .item(&hyperlink)
            .item(&image)
            .separator()
            .item(&clear_fmt)
            .build()
    }

    fn build_window_submenu(
        &self,
        app: &AppHandle<Wry>,
        label: &str,
        items: &mut HashMap<String, MenuItem<Wry>>,
        checks: &mut HashMap<String, CheckMenuItem<Wry>>,
    ) -> tauri::Result<Submenu<Wry>> {
        let kb = &self.keybindings;
        let min = new_item(app, "window.minimize", &t("menu.window.minimize"), true, kb.get_accelerator("window.minimize"))?;
        let aot = new_check(app, "window.toggle-always-on-top", &t("menu.window.alwaysOnTop"), true, false, kb.get_accelerator("window.toggle-always-on-top"))?;
        let zoom_in = new_item(app, "window.zoomIn", &t("menu.window.zoomIn"), true, kb.get_accelerator("window.zoomIn"))?;
        let zoom_out = new_item(app, "window.zoomOut", &t("menu.window.zoomOut"), true, kb.get_accelerator("window.zoomOut"))?;
        let full = new_item(app, "window.toggle-full-screen", &t("menu.window.fullScreen"), true, kb.get_accelerator("window.toggle-full-screen"))?;
        let bring = new_item(app, "window.bring-all-to-front", &t("menu.window.bringAllToFront"), true, None)?;
        let cycle = new_item(app, "window.cycle", &t("menu.window.cycle"), true, kb.get_accelerator("window.cycle"))?;
        items.insert("minimizeMenuItem".into(), min.clone());
        checks.insert("alwaysOnTopMenuItem".into(), aot.clone());

        let menu = SubmenuBuilder::new(app, t("menu.window.title"))
            .item(&min)
            .item(&aot)
            .separator()
            .item(&zoom_in)
            .item(&zoom_out)
            .separator()
            .item(&full)
            .item(&bring)
            .separator()
            .item(&cycle)
            .build()?;
        self.append_editor_window_items(app, &menu, label)?;
        Ok(menu)
    }

    fn build_theme_submenu(
        &self,
        app: &AppHandle<Wry>,
        checks: &mut HashMap<String, CheckMenuItem<Wry>>,
    ) -> tauri::Result<Submenu<Wry>> {
        let follow = self.preferences.get_bool("followSystemTheme", false);
        let sys_dark = crate::preferences::should_use_dark_colors();
        let active = self.resolve_active_theme(follow, sys_dark);
        let mut builder = SubmenuBuilder::new(app, t("menu.theme.theme"));

        if follow {
            let notice = new_item(app, "theme.follow-disabled", &t("menu.theme.followThemDisabled"), false, None)?;
            builder = builder.item(&notice).separator();
        }

        let light_header = new_item(app, "theme.header.light", &t("menu.theme.lightThemes"), false, None)?;
        builder = builder.item(&light_header);
        for &(id, key) in LIGHT_THEMES {
            let (enabled, checked) = theme_item_state(id, &active, follow, sys_dark, false);
            let chk = new_check(app, &format!("theme.{}", id), &t(key), enabled, checked, None)?;
            checks.insert(format!("theme.{}", id), chk.clone());
            builder = builder.item(&chk);
        }

        builder = builder.separator();
        let dark_header = new_item(app, "theme.header.dark", &t("menu.theme.darkThemes"), false, None)?;
        builder = builder.item(&dark_header);
        for &(id, key) in DARK_THEMES {
            let (enabled, checked) = theme_item_state(id, &active, follow, sys_dark, true);
            let chk = new_check(app, &format!("theme.{}", id), &t(key), enabled, checked, None)?;
            checks.insert(format!("theme.{}", id), chk.clone());
            builder = builder.item(&chk);
        }
        builder.build()
    }

    fn build_view_submenu(
        &self,
        app: &AppHandle<Wry>,
        items: &mut HashMap<String, MenuItem<Wry>>,
        checks: &mut HashMap<String, CheckMenuItem<Wry>>,
    ) -> tauri::Result<Submenu<Wry>> {
        let kb = &self.keybindings;
        let cmd_pal = new_item(app, "view.command-palette", &t("menu.view.commandPalette"), true, kb.get_accelerator("view.command-palette"))?;
        let read_only = new_check(app, "view.read-only-mode", &t("menu.view.readOnlyMode"), true, false, kb.get_accelerator("view.read-only-mode"))?;
        let src_mode = new_check(app, "view.source-code-mode", &t("menu.view.sourceCodeMode"), true, false, kb.get_accelerator("view.source-code-mode"))?;
        let type_mode = new_check(app, "view.typewriter-mode", &t("menu.view.typewriterMode"), true, false, kb.get_accelerator("view.typewriter-mode"))?;
        let focus_mode = new_check(app, "view.focus-mode", &t("menu.view.focusMode"), true, false, kb.get_accelerator("view.focus-mode"))?;
        let sidebar = new_check(app, "view.toggle-sidebar", &t("menu.view.toggleSidebar"), true, false, kb.get_accelerator("view.toggle-sidebar"))?;
        let toc = new_check(app, "view.toggle-toc", &t("menu.view.toggleTableOfContents"), true, false, kb.get_accelerator("view.toggle-toc"))?;
        let tabbar = new_check(app, "view.toggle-tabbar", &t("menu.view.toggleTabbar"), true, false, kb.get_accelerator("view.toggle-tabbar"))?;
        let reload_img = new_item(app, "view.reload-images", &t("menu.view.reloadImages"), true, kb.get_accelerator("view.reload-images"))?;
        let devtools = new_item(app, "view.toggle-dev-tools", &t("menu.view.showDeveloperTools"), true, kb.get_accelerator("view.toggle-dev-tools"))?;
        let reload_win = new_item(app, "view.dev-reload", &t("menu.view.reloadWindow"), true, kb.get_accelerator("view.dev-reload"))?;

        checks.insert("readOnlyModeMenuItem".into(), read_only.clone());
        checks.insert("sourceCodeModeMenuItem".into(), src_mode.clone());
        checks.insert("typewriterModeMenuItem".into(), type_mode.clone());
        checks.insert("focusModeMenuItem".into(), focus_mode.clone());
        checks.insert("sideBarMenuItem".into(), sidebar.clone());
        checks.insert("tableOfContentsMenuItem".into(), toc.clone());
        checks.insert("tabBarMenuItem".into(), tabbar.clone());
        items.insert("commandPaletteMenuItem".into(), cmd_pal.clone());

        SubmenuBuilder::new(app, t("menu.view.view"))
            .item(&cmd_pal)
            .separator()
            .item(&read_only)
            .item(&src_mode)
            .item(&type_mode)
            .item(&focus_mode)
            .separator()
            .item(&sidebar)
            .item(&toc)
            .item(&tabbar)
            .separator()
            .item(&reload_img)
            .separator()
            .item(&devtools)
            .item(&reload_win)
            .build()
    }

    fn build_help_submenu(
        &self,
        app: &AppHandle<Wry>,
        items: &mut HashMap<String, MenuItem<Wry>>,
    ) -> tauri::Result<Submenu<Wry>> {
        let about = new_item(app, "help.about", &t("menu.help.about"), true, None)?;
        items.insert("aboutMenuItem".into(), about.clone());

        SubmenuBuilder::new(app, t("menu.help.help"))
            .item(&about)
            .build()
    }

    fn build_macos_app_submenu_template(&self) -> MenuTemplateItem {
        let kb = &self.keybindings;
        tpl_submenu(
            "mt.app",
            t("menu.marktext.title"),
            true,
            vec![
                tpl_item("help.about", t("menu.marktext.about"), true, None),
                tpl_item("file.preferences", t("menu.marktext.preferences"), true, kb.get_accelerator("file.preferences")),
                tpl_separator(),
                tpl_submenu("mt.services", t("menu.marktext.services"), true, Vec::new()),
                tpl_separator(),
                tpl_item("mt.hide", t("menu.marktext.hide"), true, kb.get_accelerator("mt.hide")),
                tpl_item("mt.hide-others", t("menu.marktext.hideOthers"), true, kb.get_accelerator("mt.hide-others")),
                tpl_item("mt.show-all", t("menu.marktext.showAll"), true, None),
                tpl_separator(),
                tpl_item("file.quit", t("menu.marktext.quit"), true, kb.get_accelerator("file.quit")),
            ],
        )
    }

    fn build_file_submenu_template(&self, flags: &PreservedMenuFlags) -> MenuTemplateItem {
        let kb = &self.keybindings;
        let auto_save = self.preferences.get_bool("autoSave", false);
        let docs = self.recent_docs.read();
        let mut recent_items = Vec::new();
        for doc in docs.iter().take(12) {
            recent_items.push(tpl_item(
                &format!("recent.open:{}", doc.pathname),
                doc.pathname.clone(),
                true,
                None,
            ));
        }
        if docs.len() > 12 {
            recent_items.push(tpl_item(
                "file.open-recent-more",
                t("menu.file.openRecentMore"),
                true,
                None,
            ));
        }
        if !docs.is_empty() {
            recent_items.push(tpl_separator());
        }
        recent_items.push(tpl_item(
            "file.clear-recent",
            t("menu.file.clearRecentlyUsed"),
            true,
            None,
        ));

        let mut export_items = vec![
            tpl_item("file.export-html", t("menu.file.exportHtml"), true, None),
            tpl_item(
                "file.export-file.pdf",
                t("menu.file.exportPdf"),
                true,
                kb.get_accelerator("file.export-file.pdf"),
            ),
            tpl_item("file.export-image", t("menu.file.exportImage"), true, None),
        ];
        if self.preferences.get_bool("showPandocConvert", false) {
            let pandoc_items = PANDOC_EXPORT_FORMATS
                .iter()
                .map(|fmt| {
                    tpl_item(
                        &format!("file.export-pandoc.{}", fmt.id),
                        fmt.label.to_string(),
                        true,
                        None,
                    )
                })
                .collect();
            export_items.push(tpl_submenu(
                "convertToMenuItem",
                t("menu.file.convertWithPandoc"),
                effective_enabled(flags, "convertToMenuItem", true),
                pandoc_items,
            ));
        }

        tpl_submenu(
            "file",
            t("menu.file.file"),
            true,
            vec![
                tpl_item("file.new-tab", t("menu.file.newTab"), true, kb.get_accelerator("file.new-tab")),
                tpl_item("file.new-window", t("menu.file.newWindow"), true, kb.get_accelerator("file.new-window")),
                tpl_separator(),
                tpl_item("file.open-file", t("menu.file.openFile"), true, kb.get_accelerator("file.open-file")),
                tpl_item("file.open-folder", t("menu.file.openFolder"), true, kb.get_accelerator("file.open-folder")),
                tpl_submenu("file.open-recent", t("menu.file.openRecent"), true, recent_items),
                tpl_item("file.recover-drafts", t("drafts.title"), true, None),
                tpl_separator(),
                tpl_item("file.save", t("menu.file.save"), effective_enabled(flags, "saveMenuItem", true), kb.get_accelerator("file.save")),
                tpl_item("file.save-as", t("menu.file.saveAs"), effective_enabled(flags, "saveAsMenuItem", true), kb.get_accelerator("file.save-as")),
                tpl_item("file.save-copy", t("menu.file.saveCopy"), flags.has_document, kb.get_accelerator("file.save-copy")),
                tpl_check("file.auto-save", t("menu.file.autoSave"), true, auto_save, None),
                tpl_separator(),
                tpl_item("file.move-file", t("menu.file.moveTo"), effective_enabled(flags, "moveToMenuItem", true), kb.get_accelerator("file.move-file")),
                tpl_item("file.rename-file", t("menu.file.rename"), effective_enabled(flags, "file.rename-file", true), kb.get_accelerator("file.rename-file")),
                tpl_item("file.undo-file-operation", t("menu.file.undoFileOperation"), true, kb.get_accelerator("file.undo-file-operation")),
                tpl_separator(),
                tpl_submenu("file.export", t("menu.file.export"), true, export_items),
                tpl_item("file.import", t("menu.file.import"), effective_enabled(flags, "importMenuItem", true), None),
                tpl_item("file.print", t("menu.file.print"), true, kb.get_accelerator("file.print")),
                tpl_separator(),
                tpl_item("file.close-tab", t("menu.file.closeTab"), true, kb.get_accelerator("file.close-tab")),
                tpl_item("file.reopen-closed-document", t("menu.file.reopenClosedDocument"), true, kb.get_accelerator("file.reopen-closed-document")),
                tpl_item("file.close-window", t("menu.file.closeWindow"), true, kb.get_accelerator("file.close-window")),
                tpl_item("file.quit", t("menu.file.quit"), true, kb.get_accelerator("file.quit")),
            ],
        )
    }

    fn build_edit_submenu_template(&self, flags: &PreservedMenuFlags) -> MenuTemplateItem {
        let kb = &self.keybindings;
        let line_ending_items = vec![
            tpl_check("edit.line-ending.crlf", t("menu.edit.lineEndingCrlf"), true, flags.line_ending == "crlf", None),
            tpl_check("edit.line-ending.lf", t("menu.edit.lineEndingLf"), true, flags.line_ending != "crlf", None),
        ];
        tpl_submenu(
            "edit",
            t("menu.edit.edit"),
            true,
            [
                tpl_item("edit.undo", t("menu.edit.undo"), effective_enabled(flags, "undoMenuItem", true), kb.get_accelerator("edit.undo")),
                tpl_item("edit.redo", t("menu.edit.redo"), effective_enabled(flags, "redoMenuItem", true), kb.get_accelerator("edit.redo")),
                tpl_separator(),
                tpl_item("edit.cut", t("menu.edit.cut"), effective_enabled(flags, "cutMenuItem", true), kb.get_accelerator("edit.cut")),
                tpl_item("edit.copy", t("menu.edit.copy"), true, kb.get_accelerator("edit.copy")),
                tpl_item("edit.paste", t("menu.edit.paste"), effective_enabled(flags, "pasteMenuItem", true), kb.get_accelerator("edit.paste")),
                tpl_separator(),
                tpl_item("edit.copy-as-rich", t("menu.edit.copyAsRich"), true, kb.get_accelerator("edit.copy-as-rich")),
                tpl_item("edit.copy-as-html", t("menu.edit.copyAsHtml"), true, kb.get_accelerator("edit.copy-as-html")),
                tpl_item("edit.paste-as-plaintext", t("menu.edit.pasteAsPlainText"), effective_enabled(flags, "pasteAsPlainTextMenuItem", true), kb.get_accelerator("edit.paste-as-plaintext")),
                tpl_separator(),
                tpl_item("edit.select-all", t("menu.edit.selectAll"), true, kb.get_accelerator("edit.select-all")),
                tpl_separator(),
                tpl_item("edit.duplicate", t("menu.edit.duplicate"), effective_enabled(flags, "duplicateMenuItem", true), kb.get_accelerator("edit.duplicate")),
                tpl_item("edit.create-paragraph", t("menu.edit.createParagraph"), effective_enabled(flags, "createParagraphMenuItem", true), kb.get_accelerator("edit.create-paragraph")),
                tpl_item("edit.delete-paragraph", t("menu.edit.deleteParagraph"), effective_enabled(flags, "deleteParagraphMenuItem", true), kb.get_accelerator("edit.delete-paragraph")),
            ]
            .into_iter()
            .chain(WYSIWYG_EDIT_ITEMS.iter().map(|&(id, label)| {
                tpl_item(id, t(label), wysiwyg_edits_enabled(flags), kb.get_accelerator(id))
            }))
            .chain([
                tpl_separator(),
                tpl_item("edit.find", t("menu.edit.find"), true, kb.get_accelerator("edit.find")),
                tpl_item("edit.find-next", t("menu.edit.findNext"), true, kb.get_accelerator("edit.find-next")),
                tpl_item("edit.find-previous", t("menu.edit.findPrevious"), true, kb.get_accelerator("edit.find-previous")),
                tpl_item("edit.replace", t("menu.edit.replace"), effective_enabled(flags, "replaceMenuItem", true), kb.get_accelerator("edit.replace")),
                tpl_separator(),
                tpl_item("edit.find-in-folder", t("menu.edit.findInFolder"), true, kb.get_accelerator("edit.find-in-folder")),
                tpl_submenu("edit.images", t("images.title"), true, DOCUMENT_IMAGE_ITEMS.iter()
                    .map(|&(id, label)| tpl_item(id, t(label), true, None)).collect()),
                tpl_separator(),
                tpl_item("edit.screenshot", t("menu.edit.screenshot"), effective_enabled(flags, "screenshotMenuItem", true), kb.get_accelerator("edit.screenshot")),
                tpl_separator(),
                tpl_submenu(
                    "lineEndingMenuItem",
                    t("menu.edit.lineEnding"),
                    effective_enabled(flags, "lineEndingMenuItem", true),
                    line_ending_items,
                ),
            ])
            .collect(),
        )
    }

    fn build_paragraph_submenu_template(&self, flags: &PreservedMenuFlags) -> MenuTemplateItem {
        let kb = &self.keybindings;
        let show_github_alerts = self.preferences.get_bool("githubAlerts", false);
        let show_tex_math = self.preferences.get_bool("texMathDollars", true);
        let mut items = Vec::new();
        for &(_, cmd_id, i18n_key, kind) in PARA_HEADING_ITEMS {
            items.push(tpl_check(cmd_id, t(i18n_key), true, flags.current_paragraph == kind, kb.get_accelerator(cmd_id)));
        }
        items.push(tpl_separator());
        items.push(tpl_item("paragraph.upgrade-heading", t("menu.paragraph.promoteHeading"), true, kb.get_accelerator("paragraph.upgrade-heading")));
        items.push(tpl_item("paragraph.degrade-heading", t("menu.paragraph.demoteHeading"), true, kb.get_accelerator("paragraph.degrade-heading")));
        items.push(tpl_separator());
        for &(_, cmd_id, i18n_key, kind) in PARA_BLOCK_ITEMS {
            let visible = match cmd_id {
                "paragraph.github-alerts" => show_github_alerts,
                "paragraph.math-formula" => show_tex_math,
                _ => true,
            };
            if !visible {
                continue;
            }
            items.push(tpl_check(cmd_id, t(i18n_key), true, flags.current_paragraph == kind, kb.get_accelerator(cmd_id)));
        }
        items.push(tpl_item("paragraph.table-of-contents", t("menu.paragraph.tableOfContents"), true, kb.get_accelerator("paragraph.table-of-contents")));
        items.push(tpl_separator());
        for &(_, cmd_id, i18n_key, kind) in PARA_LIST_ITEMS {
            items.push(tpl_check(cmd_id, t(i18n_key), true, flags.current_paragraph == kind, kb.get_accelerator(cmd_id)));
        }
        items.push(tpl_separator());
        items.push(tpl_item("paragraph.loose-list-item", t("menu.paragraph.looseListItem"), true, kb.get_accelerator("paragraph.loose-list-item")));
        items.push(tpl_separator());
        for &(_, cmd_id, i18n_key, kind) in PARA_TRAILING_ITEMS {
            items.push(tpl_check(cmd_id, t(i18n_key), true, flags.current_paragraph == kind, kb.get_accelerator(cmd_id)));
        }
        tpl_submenu(
            "paragraphMenu",
            t("menu.paragraph.paragraph"),
            effective_enabled(flags, "paragraphMenu", true),
            items,
        )
    }

    fn build_format_submenu_template(&self, flags: &PreservedMenuFlags) -> MenuTemplateItem {
        let kb = &self.keybindings;
        let show_tex_math = self.preferences.get_bool("texMathDollars", true);
        let fmt_enabled = !flags.format_disabled;
        let mut items = Vec::new();
        for &(_, cmd_id, i18n_key, fmt_key) in FORMAT_STYLE_ITEMS {
            let checked = flags.current_formats.get(fmt_key).copied().unwrap_or(false);
            items.push(tpl_check(cmd_id, t(i18n_key), fmt_enabled, checked, kb.get_accelerator(cmd_id)));
        }
        items.push(tpl_separator());
        for &(_, cmd_id, i18n_key, fmt_key) in FORMAT_INLINE_ITEMS {
            if cmd_id == "format.inline-math" && !show_tex_math {
                continue;
            }
            let checked = flags.current_formats.get(fmt_key).copied().unwrap_or(false);
            items.push(tpl_check(cmd_id, t(i18n_key), fmt_enabled, checked, kb.get_accelerator(cmd_id)));
        }
        items.push(tpl_separator());
        for &(_, cmd_id, i18n_key, fmt_key) in FORMAT_EXTRA_ITEMS {
            if cmd_id == "format.hyperlink" {
                items.push(tpl_separator());
            }
            let checked = flags.current_formats.get(fmt_key).copied().unwrap_or(false);
            items.push(tpl_check(cmd_id, t(i18n_key), fmt_enabled, checked, kb.get_accelerator(cmd_id)));
        }
        items.push(tpl_separator());
        items.push(tpl_item("format.clear-format", t("menu.format.clearFormat"), fmt_enabled, kb.get_accelerator("format.clear-format")));
        tpl_submenu(
            "formatMenu",
            t("menu.format.format"),
            effective_enabled(flags, "formatMenu", true),
            items,
        )
    }

    fn build_window_submenu_template(&self, label: &str, flags: &PreservedMenuFlags) -> MenuTemplateItem {
        let kb = &self.keybindings;
        let mut items = vec![
                tpl_item("window.minimize", t("menu.window.minimize"), true, kb.get_accelerator("window.minimize")),
                tpl_check("window.toggle-always-on-top", t("menu.window.alwaysOnTop"), true, flags.always_on_top, kb.get_accelerator("window.toggle-always-on-top")),
                tpl_separator(),
                tpl_item("window.zoomIn", t("menu.window.zoomIn"), true, kb.get_accelerator("window.zoomIn")),
                tpl_item("window.zoomOut", t("menu.window.zoomOut"), true, kb.get_accelerator("window.zoomOut")),
                tpl_separator(),
                tpl_item("window.toggle-full-screen", t("menu.window.fullScreen"), true, kb.get_accelerator("window.toggle-full-screen")),
                tpl_item("window.bring-all-to-front", t("menu.window.bringAllToFront"), true, None),
                tpl_separator(),
                tpl_item("window.cycle", t("menu.window.cycle"), true, kb.get_accelerator("window.cycle")),
        ];
        items.extend(self.editor_window_items(label).into_iter().map(|(id, title, current)| {
            tpl_check(&id, title, !current, current, None)
        }));
        tpl_submenu("window", t("menu.window.title"), true, items)
    }

    fn build_theme_submenu_template(&self) -> MenuTemplateItem {
        let follow = self.preferences.get_bool("followSystemTheme", false);
        let sys_dark = crate::preferences::should_use_dark_colors();
        let active = self.resolve_active_theme(follow, sys_dark);
        let mut items = Vec::new();
        if follow {
            items.push(tpl_header("theme.follow-disabled", t("menu.theme.followThemDisabled")));
            items.push(tpl_separator());
        }
        items.push(tpl_header("theme.header.light", t("menu.theme.lightThemes")));
        for &(id, key) in LIGHT_THEMES {
            let (enabled, checked) = theme_item_state(id, &active, follow, sys_dark, false);
            items.push(tpl_check(&format!("theme.{}", id), t(key), enabled, checked, None));
        }
        items.push(tpl_separator());
        items.push(tpl_header("theme.header.dark", t("menu.theme.darkThemes")));
        for &(id, key) in DARK_THEMES {
            let (enabled, checked) = theme_item_state(id, &active, follow, sys_dark, true);
            items.push(tpl_check(&format!("theme.{}", id), t(key), enabled, checked, None));
        }
        tpl_submenu("theme", t("menu.theme.theme"), true, items)
    }

    fn build_view_submenu_template(&self, flags: &PreservedMenuFlags) -> MenuTemplateItem {
        let kb = &self.keybindings;
        tpl_submenu(
            "view",
            t("menu.view.view"),
            true,
            vec![
                tpl_item("view.command-palette", t("menu.view.commandPalette"), true, kb.get_accelerator("view.command-palette")),
                tpl_separator(),
                tpl_check("view.read-only-mode", t("menu.view.readOnlyMode"), true, flags.reading_mode, kb.get_accelerator("view.read-only-mode")),
                tpl_check("view.source-code-mode", t("menu.view.sourceCodeMode"), effective_enabled(flags, "sourceCodeModeMenuItem", true), flags.source_code_mode, kb.get_accelerator("view.source-code-mode")),
                tpl_check("view.typewriter-mode", t("menu.view.typewriterMode"), effective_enabled(flags, "typewriterModeMenuItem", !flags.source_code_mode), flags.typewriter, kb.get_accelerator("view.typewriter-mode")),
                tpl_check("view.focus-mode", t("menu.view.focusMode"), effective_enabled(flags, "focusModeMenuItem", !flags.source_code_mode), flags.focus, kb.get_accelerator("view.focus-mode")),
                tpl_separator(),
                tpl_check("view.toggle-sidebar", t("menu.view.toggleSidebar"), true, flags.sidebar, kb.get_accelerator("view.toggle-sidebar")),
                tpl_check("view.toggle-toc", t("menu.view.toggleTableOfContents"), true, flags.toc, kb.get_accelerator("view.toggle-toc")),
                tpl_check("view.toggle-tabbar", t("menu.view.toggleTabbar"), true, flags.tab_bar, kb.get_accelerator("view.toggle-tabbar")),
                tpl_separator(),
                tpl_item("view.reload-images", t("menu.view.reloadImages"), true, kb.get_accelerator("view.reload-images")),
                tpl_separator(),
                tpl_item("view.toggle-dev-tools", t("menu.view.showDeveloperTools"), true, kb.get_accelerator("view.toggle-dev-tools")),
                tpl_item("view.dev-reload", t("menu.view.reloadWindow"), true, kb.get_accelerator("view.dev-reload")),
            ],
        )
    }

    fn build_help_submenu_template(&self) -> MenuTemplateItem {
        tpl_submenu(
            "help",
            t("menu.help.help"),
            true,
            vec![tpl_item("help.about", t("menu.help.about"), true, None)],
        )
    }
}

pub fn build_dynamic_popup_menu(
    app: &AppHandle<Wry>,
    template: &[MenuTemplateItem],
) -> tauri::Result<Menu<Wry>> {
    let menu = Menu::new(app)?;
    append_dynamic_items(app, &menu, template)?;
    Ok(menu)
}

fn predefined_item_for_role(
    app: &AppHandle<Wry>,
    role: &str,
    label: Option<&str>,
) -> tauri::Result<Option<PredefinedMenuItem<Wry>>> {
    let text = label.filter(|s| !s.is_empty());
    let item = match role.to_ascii_lowercase().as_str() {
        "separator" => Some(PredefinedMenuItem::separator(app)?),
        "copy" => Some(PredefinedMenuItem::copy(app, text)?),
        "cut" => Some(PredefinedMenuItem::cut(app, text)?),
        "paste" => Some(PredefinedMenuItem::paste(app, text)?),
        "selectall" => Some(PredefinedMenuItem::select_all(app, text)?),
        "undo" => Some(PredefinedMenuItem::undo(app, text)?),
        "redo" => Some(PredefinedMenuItem::redo(app, text)?),
        "minimize" => Some(PredefinedMenuItem::minimize(app, text)?),
        "close" => Some(PredefinedMenuItem::close_window(app, text)?),
        "quit" => Some(PredefinedMenuItem::quit(app, text)?),
        "hide" => Some(PredefinedMenuItem::hide(app, text)?),
        "hideothers" => Some(PredefinedMenuItem::hide_others(app, text)?),
        "showall" => Some(PredefinedMenuItem::show_all(app, text)?),
        _ => None,
    };
    Ok(item)
}

fn append_dynamic_items(
    app: &AppHandle<Wry>,
    target: &Menu<Wry>,
    items: &[MenuTemplateItem],
) -> tauri::Result<()> {
    for item in items {
        if item.visible == Some(false) {
            continue;
        }
        let kind = item.item_type.as_deref().unwrap_or("normal");
        if kind == "separator" {
            target.append(&PredefinedMenuItem::separator(app)?)?;
            continue;
        }
        if item.id.is_none() {
            if let Some(role) = item.role.as_deref() {
                if let Some(predef) = predefined_item_for_role(app, role, item.label.as_deref())? {
                    target.append(&predef)?;
                    continue;
                }
            }
        }
        let label = item
            .label
            .as_deref()
            .filter(|s| !s.is_empty())
            .or(item.role.as_deref())
            .unwrap_or("");
        let enabled = item.enabled.unwrap_or(true);
        let id = item
            .id
            .as_deref()
            .map(|i| format!("popup.{}", i))
            .unwrap_or_else(|| format!("popup.label:{}", label));

        if let Some(sub_items) = &item.submenu {
            let sub = build_dynamic_submenu(app, label, enabled, sub_items)?;
            target.append(&sub)?;
        } else if kind == "checkbox" || kind == "radio" {
            let chk = new_check(
                app,
                &id,
                label,
                enabled,
                item.checked.unwrap_or(false),
                item.accelerator.clone(),
            )?;
            target.append(&chk)?;
        } else {
            let mi = new_item(app, &id, label, enabled, item.accelerator.clone())?;
            target.append(&mi)?;
        }
    }
    Ok(())
}

fn build_dynamic_submenu(
    app: &AppHandle<Wry>,
    title: &str,
    enabled: bool,
    items: &[MenuTemplateItem],
) -> tauri::Result<Submenu<Wry>> {
    let sub = Submenu::new(app, title, enabled)?;
    for item in items {
        if item.visible == Some(false) {
            continue;
        }
        let kind = item.item_type.as_deref().unwrap_or("normal");
        if kind == "separator" {
            sub.append(&PredefinedMenuItem::separator(app)?)?;
            continue;
        }
        if item.id.is_none() {
            if let Some(role) = item.role.as_deref() {
                if let Some(predef) = predefined_item_for_role(app, role, item.label.as_deref())? {
                    sub.append(&predef)?;
                    continue;
                }
            }
        }
        let label = item
            .label
            .as_deref()
            .filter(|s| !s.is_empty())
            .or(item.role.as_deref())
            .unwrap_or("");
        let item_enabled = item.enabled.unwrap_or(true);
        let id = item
            .id
            .as_deref()
            .map(|i| format!("popup.{}", i))
            .unwrap_or_else(|| format!("popup.label:{}", label));

        if let Some(nested) = &item.submenu {
            sub.append(&build_dynamic_submenu(app, label, item_enabled, nested)?)?;
        } else if kind == "checkbox" || kind == "radio" {
            sub.append(&new_check(
                app,
                &id,
                label,
                item_enabled,
                item.checked.unwrap_or(false),
                item.accelerator.clone(),
            )?)?;
        } else {
            sub.append(&new_item(
                app,
                &id,
                label,
                item_enabled,
                item.accelerator.clone(),
            )?)?;
        }
    }
    Ok(sub)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn make_manager(dir: &str) -> AppMenuManager {
        AppMenuManager::new(
            Arc::new(PreferencesStore::new(dir)),
            Arc::new(KeybindingsManager::new(dir, false)),
            Arc::new(RecentDocumentsStore::new(dir)),
        )
    }

    fn find_item<'a>(items: &'a [MenuTemplateItem], id: &str) -> Option<&'a MenuTemplateItem> {
        for item in items {
            if item.id.as_deref() == Some(id) {
                return Some(item);
            }
            if let Some(sub) = &item.submenu {
                if let Some(found) = find_item(sub, id) {
                    return Some(found);
                }
            }
        }
        None
    }

    fn collect_labels(items: &[MenuTemplateItem], out: &mut Vec<String>) {
        for item in items {
            if let Some(label) = &item.label {
                out.push(label.clone());
            }
            if let Some(sub) = &item.submenu {
                collect_labels(sub, out);
            }
        }
    }

    #[test]
    fn wysiwyg_edit_commands_follow_document_mode() {
        let temp = tempfile::tempdir().unwrap();
        let manager = make_manager(&temp.path().to_string_lossy());
        let window = "editor";
        manager.windows.lock().unwrap().insert(
            window.into(),
            WindowMenuState::empty(PreservedMenuFlags::new(false, false, false)),
        );

        let check_commands = |enabled| {
            let template = manager.get_application_menu_template(window);
            for &(id, _) in WYSIWYG_EDIT_ITEMS {
                let item = find_item(&template, id).unwrap();
                assert_eq!(item.enabled, Some(enabled), "{id}");
                assert!(item.accelerator.is_some(), "{id}");
            }
        };

        check_commands(true);
        manager.update_source_code_mode(window, true);
        check_commands(false);
        manager.update_source_code_mode(window, false);
        manager.update_reading_mode(window, true, true);
        check_commands(false);
        manager.update_reading_mode(window, false, false);
        check_commands(false);
        manager.update_reading_mode(window, false, true);
        check_commands(true);
    }

    #[test]
    fn template_emits_editor_menus_resolves_keys_and_preserves_deferred_state() {
        let temp = tempfile::tempdir().unwrap();
        let mgr = make_manager(&temp.path().to_string_lossy());
        mgr.windows.lock().unwrap().insert(
            "editor-1".into(),
            WindowMenuState::empty(PreservedMenuFlags::new(false, false, false)),
        );
        mgr.windows.lock().unwrap().insert(
            "settings-1".into(),
            WindowMenuState::empty(PreservedMenuFlags::new(true, false, false)),
        );
        mgr.editor_titles.lock().unwrap().extend([(1, "First.md".into()), (2, "Second.md".into())]);

        let initial = mgr.get_application_menu_template("editor-1");
        let window_menu = find_item(&initial, "window").unwrap().submenu.as_deref().unwrap();
        assert_eq!(find_item(window_menu, "window.activate:1").unwrap().checked, Some(true));
        assert_eq!(find_item(window_menu, "window.activate:2").unwrap().label.as_deref(), Some("Second.md"));
        assert!(find_item(window_menu, "window.cycle").unwrap().accelerator.is_some());
        let expected_top = if cfg!(target_os = "macos") { 9 } else { 10 };
        assert_eq!(initial.len(), expected_top);
        let expected_settings_top = if cfg!(target_os = "macos") { 5 } else { 7 };
        assert_eq!(
            mgr.get_application_menu_template("settings-1").len(),
            expected_settings_top
        );

        let file_menu = find_item(&initial, "file").unwrap();
        let file_items = file_menu.submenu.as_deref().unwrap();
        assert!(find_item(file_items, "file.preferences").is_none());
        let reopen = find_item(file_items, "file.reopen-closed-document").unwrap();
        let table = find_item(&initial, "paragraph.table").unwrap();
        assert!(reopen.accelerator.is_some());
        assert_ne!(reopen.accelerator, table.accelerator);
        if !cfg!(target_os = "macos") {
            let settings_item = initial.last().unwrap();
            assert_eq!(settings_item.id.as_deref(), Some("file.preferences"));
            assert_eq!(settings_item.label.as_deref(), Some("Settings"));
            assert!(settings_item.submenu.is_none());
            assert!(settings_item.accelerator.is_some());
        }
        let zh_locale = crate::i18n::load_translations("zh-CN");
        assert_eq!(
            zh_locale.get("menu").and_then(|m| m.get("settings")).and_then(|v| v.as_str()),
            Some("设置")
        );

        let mut labels = Vec::new();
        collect_labels(&initial, &mut labels);
        for label in labels {
            assert!(
                !label.starts_with("menu.") && !label.starts_with("readingMode."),
                "unresolved i18n key in menu template: {label}"
            );
        }

        let copy_rich = find_item(&initial, "edit.copy-as-rich").unwrap();
        assert_eq!(copy_rich.label.as_deref(), Some("Copy As Rich Text"));
        let read_only = find_item(&initial, "view.read-only-mode").unwrap();
        assert_eq!(read_only.label.as_deref(), Some("Reading Mode"));
        assert_eq!(find_item(&initial, "theme.header.light").unwrap().header, Some(true));
        assert_eq!(find_item(&initial, "theme.header.dark").unwrap().header, Some(true));
        assert_eq!(find_item(&initial, "theme.header.light").unwrap().enabled, Some(false));

        // Update live state while state.menu is None (custom titlebar mode).
        mgr.update_view_layout(
            "editor-1",
            &serde_json::json!({
                "showSideBar": true,
                "showTabBar": true,
                "showToc": true,
                "typewriter": true,
                "focus": true,
                "sourceCode": true
            }),
        );
        mgr.update_paragraph_menu(
            "editor-1",
            &SelectionFormatState {
                affiliation: serde_json::json!({ "type": "atx-heading2" }),
                ..Default::default()
            },
        );
        mgr.update_format_menu(
            "editor-1",
            false,
            &SelectionFormatState {
                formats: Some(HashMap::from([("strong".into(), true)])),
                ..Default::default()
            },
        );
        mgr.update_reading_mode("editor-1", true, true);

        let updated = mgr.get_application_menu_template("editor-1");
        assert_eq!(find_item(&updated, "view.toggle-sidebar").unwrap().checked, Some(true));
        assert_eq!(find_item(&updated, "view.toggle-tabbar").unwrap().checked, Some(true));
        assert_eq!(find_item(&updated, "view.toggle-toc").unwrap().checked, Some(true));
        assert_eq!(find_item(&updated, "view.source-code-mode").unwrap().checked, Some(true));
        assert_eq!(find_item(&updated, "view.source-code-mode").unwrap().enabled, Some(false));
        assert_eq!(find_item(&updated, "view.typewriter-mode").unwrap().enabled, Some(false));
        assert_eq!(find_item(&updated, "view.focus-mode").unwrap().enabled, Some(false));
        assert_eq!(find_item(&updated, "view.read-only-mode").unwrap().checked, Some(true));
        assert_eq!(find_item(&updated, "file.save").unwrap().enabled, Some(false));
        assert_eq!(find_item(&updated, "edit.undo").unwrap().enabled, Some(false));
        assert_eq!(find_item(&updated, "paragraphMenu").unwrap().enabled, Some(false));
        assert_eq!(find_item(&updated, "formatMenu").unwrap().enabled, Some(false));
        assert_eq!(find_item(&updated, "paragraph.heading-2").unwrap().checked, Some(true));
        assert_eq!(find_item(&updated, "format.strong").unwrap().checked, Some(true));

        // Exiting reading mode preserves source_code_mode disabling typewriter/focus.
        mgr.update_reading_mode("editor-1", false, true);
        let exited = mgr.get_application_menu_template("editor-1");
        assert_eq!(find_item(&exited, "file.save").unwrap().enabled, Some(true));
        assert_eq!(find_item(&exited, "view.source-code-mode").unwrap().enabled, Some(true));
        assert_eq!(find_item(&exited, "view.typewriter-mode").unwrap().enabled, Some(false));
        assert_eq!(find_item(&exited, "view.focus-mode").unwrap().enabled, Some(false));
    }

    #[test]
    fn theme_item_state_allows_matching_polarity_when_following_system() {
        assert_eq!(theme_item_state("light", "light", false, false, false), (true, true));
        assert_eq!(theme_item_state("dark", "light", false, false, true), (true, false));

        assert_eq!(theme_item_state("light", "ayu-light", true, false, false), (true, false));
        assert_eq!(theme_item_state("ayu-light", "ayu-light", true, false, false), (true, true));
        assert_eq!(theme_item_state("dark", "ayu-light", true, false, true), (false, false));

        assert_eq!(theme_item_state("light", "dracula", true, true, false), (false, false));
        assert_eq!(theme_item_state("dracula", "dracula", true, true, true), (true, true));
        assert_eq!(theme_item_state("dark", "dracula", true, true, true), (true, false));
    }
}
