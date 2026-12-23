use serde::Deserialize;
use tauri::menu::{ContextMenu, Menu, MenuItem, PredefinedMenuItem, SubmenuBuilder};
use tauri::{AppHandle, LogicalPosition, Position, WebviewWindow, Wry};
use crate::i18n::{t, t_with};
use crate::menu::MenuTemplateItem;
use crate::spellchecker::SpellcheckerManager;

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ContextMenuEditFlags {
    #[serde(default)]
    pub can_cut: bool,
    #[serde(default)]
    pub can_copy: bool,
    #[serde(default)]
    pub can_paste: bool,
    #[serde(default)]
    pub can_edit_richly: bool,
}

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct EditorContextMenuParams {
    #[serde(default)]
    pub is_editable: bool,
    #[serde(default)]
    pub has_image_contents: bool,
    #[serde(default)]
    pub selection_text: String,
    pub word_under_cursor: Option<String>,
    pub input_field_type: Option<String>,
    pub table_cell_is_header: Option<bool>,
    #[serde(default)]
    pub edit_flags: ContextMenuEditFlags,
    #[serde(default)]
    pub x: f64,
    #[serde(default)]
    pub y: f64,
}

fn cm_item(id: impl Into<String>, label: String, enabled: bool) -> MenuTemplateItem {
    MenuTemplateItem {
        id: Some(id.into()),
        label: Some(label),
        enabled: Some(enabled),
        ..Default::default()
    }
}

fn cm_separator() -> MenuTemplateItem {
    MenuTemplateItem {
        item_type: Some("separator".to_string()),
        ..Default::default()
    }
}

pub fn build_editor_context_menu_template(
    params: &EditorContextMenuParams,
    spellchecker: &SpellcheckerManager,
) -> Vec<MenuTemplateItem> {
    // Allow non-rich editable targets (CodeMirror) to receive plain clipboard items.
    let is_plain_editable = params.is_editable
        && params.input_field_type.as_deref().unwrap_or("").is_empty();
    let is_inside_editor = is_plain_editable && params.edit_flags.can_edit_richly;

    if !is_plain_editable && !params.has_image_contents {
        return Vec::new();
    }

    let trimmed_sel = params.selection_text.trim();
    let has_text = !trimmed_sel.is_empty();
    let can_cut = has_text && params.edit_flags.can_cut && params.edit_flags.can_copy;
    let can_copy = can_cut || params.has_image_contents;

    let candidate_word = if has_text {
        trimmed_sel.to_string()
    } else if !params.has_image_contents {
        params.word_under_cursor.clone().unwrap_or_default()
    } else {
        String::new()
    };
    let word_trim = candidate_word.trim();
    let is_single_word = !word_trim.is_empty() && !word_trim.contains(char::is_whitespace);

    let (is_misspelled, suggestions) =
        if is_inside_editor && spellchecker.is_enabled() && is_single_word {
            spellchecker.check_word(word_trim)
        } else {
            (false, Vec::new())
        };

    let mut items = Vec::new();

    if cfg!(target_os = "macos") && has_text {
        items.push(cm_item(
            format!("cm.lookup:{}", trimmed_sel),
            t_with("contextMenu.lookUp", &[("selection", trimmed_sel)]),
            true,
        ));
        items.push(cm_separator());
    }

    if is_inside_editor && !params.has_image_contents && spellchecker.is_enabled() {
        let mut spell_items = Vec::new();
        if !cfg!(target_os = "macos") {
            spell_items.push(cm_item(
                "cm.spell.switch-language",
                t("contextMenu.changeLanguage"),
                true,
            ));
        }

        if is_misspelled && !word_trim.is_empty() {
            spell_items.push(cm_item(
                format!("cm.spell.add:{}", word_trim),
                t("contextMenu.addToDictionary"),
                true,
            ));
            if !suggestions.is_empty() {
                spell_items.push(cm_separator());
                for s in suggestions {
                    spell_items.push(cm_item(
                        format!("cm.spell.replace:{}|{}", word_trim, s),
                        s,
                        true,
                    ));
                }
            }
        } else {
            spell_items.push(cm_item(
                "cm.spell.edit-dictionary",
                t("contextMenu.editDictionary"),
                true,
            ));
        }

        items.push(MenuTemplateItem {
            id: Some("cm.spelling".to_string()),
            label: Some(t("contextMenu.spelling")),
            item_type: Some("submenu".to_string()),
            enabled: Some(true),
            submenu: Some(spell_items),
            ..Default::default()
        });
        items.push(cm_separator());
    }

    if is_inside_editor {
        if let Some(is_header) = params.table_cell_is_header {
            items.push(MenuTemplateItem {
                id: Some("cm.table".into()),
                label: Some(t("menu.paragraph.table")),
                item_type: Some("submenu".into()),
                submenu: Some(vec![
                    cm_item("cm.table.select-cell", t("menu.edit.selectTableCell"), true),
                    cm_item("cm.table.select-row", t("menu.edit.selectTableRow"), true),
                    cm_separator(),
                    cm_item("cm.table.insert-row-above", t("contextMenu.table.insertRowAbove"), !is_header),
                    cm_item("cm.table.insert-row-below", t("contextMenu.table.insertRowBelow"), true),
                    cm_item("cm.table.insert-column-left", t("contextMenu.table.insertColumnLeft"), true),
                    cm_item("cm.table.insert-column-right", t("contextMenu.table.insertColumnRight"), true),
                    cm_separator(),
                    cm_item("cm.table.delete-row", t("contextMenu.table.deleteRow"), !is_header),
                    cm_item("cm.table.delete-column", t("contextMenu.table.deleteColumn"), true),
                ]),
                ..Default::default()
            });
            items.push(cm_separator());
        }
        items.push(cm_item(
            "cm.insert-before",
            t("contextMenu.insertParagraphBefore"),
            true,
        ));
        items.push(cm_item(
            "cm.insert-after",
            t("contextMenu.insertParagraphAfter"),
            true,
        ));
        items.push(cm_separator());
    }

    items.push(cm_item("cm.cut", t("contextMenu.cut"), can_cut));
    items.push(cm_item("cm.copy", t("contextMenu.copy"), can_copy));
    items.push(cm_item(
        "cm.paste",
        t("contextMenu.paste"),
        params.edit_flags.can_paste,
    ));

    if is_inside_editor {
        items.push(cm_separator());
        items.push(cm_item(
            "cm.copy-as-rich",
            t("contextMenu.copyAsRich"),
            can_copy,
        ));
        items.push(cm_item(
            "cm.copy-as-html",
            t("contextMenu.copyAsHtml"),
            can_copy,
        ));
        items.push(cm_item(
            "cm.paste-as-plain-text",
            t("contextMenu.pasteAsPlainText"),
            params.edit_flags.can_paste,
        ));
    }

    items
}

pub fn show_editor_context_menu(
    app: &AppHandle<Wry>,
    window: &WebviewWindow<Wry>,
    params: &EditorContextMenuParams,
    spellchecker: &SpellcheckerManager,
) -> tauri::Result<()> {
    let template = build_editor_context_menu_template(params, spellchecker);
    if template.is_empty() {
        return Ok(());
    }

    let menu = Menu::new(app)?;
    for item in &template {
        if item.item_type.as_deref() == Some("separator") {
            menu.append(&PredefinedMenuItem::separator(app)?)?;
            continue;
        }
        let label = item.label.as_deref().unwrap_or("");
        let enabled = item.enabled.unwrap_or(true);
        if let Some(sub_items) = &item.submenu {
            let mut builder = SubmenuBuilder::new(app, label);
            for sub in sub_items {
                if sub.item_type.as_deref() == Some("separator") {
                    builder = builder.separator();
                    continue;
                }
                let mi = MenuItem::with_id(
                    app,
                    sub.id.as_deref().unwrap_or(""),
                    sub.label.as_deref().unwrap_or(""),
                    sub.enabled.unwrap_or(true),
                    None::<&str>,
                )?;
                builder = builder.item(&mi);
            }
            menu.append(&builder.build()?)?;
        } else {
            let mi = MenuItem::with_id(
                app,
                item.id.as_deref().unwrap_or(""),
                label,
                enabled,
                None::<&str>,
            )?;
            menu.append(&mi)?;
        }
    }

    let _ = menu.popup_at(
        window.as_ref().window(),
        Position::Logical(LogicalPosition::new(params.x, params.y)),
    );
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn make_spellchecker(dir: &str) -> SpellcheckerManager {
        SpellcheckerManager::new(dir, false, "en-US".to_string())
    }

    fn item_ids(items: &[MenuTemplateItem]) -> Vec<String> {
        items
            .iter()
            .filter_map(|it| {
                if it.item_type.as_deref() == Some("separator") {
                    Some("---".to_string())
                } else {
                    it.id.clone()
                }
            })
            .collect()
    }

    #[test]
    fn context_menu_table_edits_respect_header_and_read_only_state() {
        let temp = tempfile::tempdir().unwrap();
        let spell = make_spellchecker(&temp.path().to_string_lossy());
        let mut params = EditorContextMenuParams {
            is_editable: true,
            edit_flags: ContextMenuEditFlags {
                can_edit_richly: true,
                ..Default::default()
            },
            ..Default::default()
        };

        for is_header in [false, true] {
            params.table_cell_is_header = Some(is_header);
            let items = build_editor_context_menu_template(&params, &spell);
            let submenu = items.iter()
                .find(|item| item.id.as_deref() == Some("cm.table"))
                .unwrap()
                .submenu.as_deref().unwrap();
            assert_eq!(submenu.iter().filter(|item| item.id.is_some()).count(), 8);
            for item in submenu.iter().filter(|item| item.id.is_some()) {
                let protects_header = matches!(item.id.as_deref(),
                    Some("cm.table.insert-row-above" | "cm.table.delete-row"));
                assert_eq!(item.enabled, Some(!is_header || !protects_header), "{item:?}");
            }
            assert!(items.iter().any(|item| item.id.as_deref() == Some("cm.copy-as-rich")));
        }

        params.edit_flags.can_edit_richly = false;
        let plain = build_editor_context_menu_template(&params, &spell);
        assert!(plain.iter().all(|item| item.id.as_deref() != Some("cm.table")));
        params.is_editable = false;
        assert!(build_editor_context_menu_template(&params, &spell).is_empty());
    }

    #[test]
    fn context_menu_template_gates_rich_plain_and_non_editable_targets() {
        let temp = tempfile::tempdir().unwrap();
        let spell = make_spellchecker(&temp.path().to_string_lossy());

        let rich = build_editor_context_menu_template(
            &EditorContextMenuParams {
                is_editable: true,
                edit_flags: ContextMenuEditFlags {
                    can_cut: true,
                    can_copy: true,
                    can_paste: true,
                    can_edit_richly: true,
                },
                selection_text: "hello".into(),
                ..Default::default()
            },
            &spell,
        );
        let rich_ids = item_ids(&rich);
        assert!(rich_ids.contains(&"cm.insert-before".to_string()));
        assert!(rich_ids.contains(&"cm.cut".to_string()));
        assert!(rich_ids.contains(&"cm.copy-as-rich".to_string()));
        assert!(rich_ids.contains(&"cm.copy-as-html".to_string()));
        assert!(rich_ids.contains(&"cm.paste-as-plain-text".to_string()));

        let plain = build_editor_context_menu_template(
            &EditorContextMenuParams {
                is_editable: true,
                edit_flags: ContextMenuEditFlags {
                    can_cut: false,
                    can_copy: false,
                    can_paste: true,
                    can_edit_richly: false,
                },
                ..Default::default()
            },
            &spell,
        );
        let plain_ids = item_ids(&plain);
        assert_eq!(plain_ids, vec!["cm.cut", "cm.copy", "cm.paste"]);

        let empty = build_editor_context_menu_template(
            &EditorContextMenuParams {
                is_editable: false,
                has_image_contents: false,
                ..Default::default()
            },
            &spell,
        );
        assert!(empty.is_empty());
    }
}
