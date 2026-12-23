import type { Locator } from '@playwright/test';
import { expect, test } from '../fixtures/muya';
import { getMarkdown } from '../helpers/api';
import { editor } from '../helpers/selectors';

async function selectText(content: Locator, anchor: number, focus = anchor) {
    await content.evaluate((element, { anchor, focus }) => {
        const block = element.__MUYA_BLOCK__;
        if (!block?.isContent())
            throw new Error('Expected an editable content block');
        block.setCursor(anchor, focus, true);
    }, { anchor, focus });
}

test('moving a paragraph keeps its text selection and undoes in one step', async ({ page }) => {
    const markdown = 'Background\n\nConclusion\n\nPlan\n';
    await page.evaluate(value => window.muya!.setContent(value), markdown);
    await selectText(page.locator(editor.paragraphContent).nth(1), 7, 3);
    await page.evaluate(() => window.muya!.moveBlock('down'));
    expect(await getMarkdown(page)).toBe('Background\n\nPlan\n\nConclusion\n');
    expect(await page.evaluate(() => window.muya!.getSelectionState())).toMatchObject({
        anchor: { offset: 7 },
        focus: { offset: 3 },
    });
    expect(await page.evaluate(() => window.muya!.getSelectedText())).toBe('clus');
    await page.evaluate(() => window.muya!.undo());
    expect(await getMarkdown(page)).toBe(markdown);
});

test('moving a list item or a table row keeps its children together', async ({ page }) => {
    await page.evaluate(() => window.muya!.setContent([
        '- Order', '- Ship', '  - Print label', '',
        '| Name | Count |', '| --- | ---: |', '| Pear | 3 |', '| Apple | 5 |', '',
    ].join('\n')));
    await selectText(page.locator(editor.paragraphContent).filter({ hasText: /^Ship$/ }), 2);
    await page.evaluate(() => window.muya!.moveBlock('up'));
    expect(await getMarkdown(page)).toMatch(/^- Ship\n  - Print label\n- Order/m);

    const apple = page.locator('.mu-table-cell-content').filter({ hasText: /^Apple$/ });
    await selectText(apple, 2);
    await page.evaluate(() => {
        window.muya!.editTable('select-row');
        window.muya!.moveBlock('up');
        window.muya!.moveBlock('up');
    });
    const rows = page.locator(editor.table).locator('tr');
    await expect(rows.nth(0).locator('td')).toHaveText(['Name', 'Count']);
    await expect(rows.nth(1).locator('td')).toHaveText(['Apple', '5']);
    await expect(rows.nth(2).locator('td')).toHaveText(['Pear', '3']);
    expect(await page.evaluate(() => window.muya!.getSelectedText())).toBe('Apple\t5');
    await page.evaluate(() => window.muya!.undo());
    await expect(rows.nth(1).locator('td')).toHaveText(['Pear', '3']);
});

test('table commands select cells and edit the clicked row and column', async ({ page }) => {
    await page.evaluate(() => window.muya!.setContent([
        '| Name | Count |', '| --- | ---: |', '| Pear | 3 |', '| Apple | 5 |',
        '', 'After the table.', '',
    ].join('\n')));
    const cells = page.locator('.mu-table-cell-content');
    const rows = page.locator(editor.table).locator('tr');
    await selectText(cells.filter({ hasText: /^Pear$/ }), 2);
    await page.evaluate(() => window.muya!.editTable('select-cell'));
    expect(await page.evaluate(() => window.muya!.getSelectedText())).toBe('Pear');
    await page.evaluate(() => window.muya!.editTable('select-row'));
    expect(await page.evaluate(() => window.muya!.getSelectedText())).toBe('Pear\t3');

    await cells.filter({ hasText: /^Apple$/ }).evaluate((element) => {
        window.muya!.editTable('insert-row-above', element);
    });
    await expect(rows).toHaveCount(4);
    await expect(rows.nth(2).locator('td')).toHaveText(['', '']);
    await cells.filter({ hasText: /^Apple$/ }).evaluate((element) => {
        window.muya!.editTable('insert-column-right', element);
    });
    await expect(rows.nth(3).locator('td')).toHaveText(['Apple', '', '5']);
    await cells.filter({ hasText: /^Apple$/ }).evaluate((element) => {
        window.muya!.editTable('delete-row', element);
    });
    await expect(rows).toHaveCount(3);
    await expect(rows.nth(1).locator('td')).toHaveText(['Pear', '', '3']);
    await rows.nth(1).locator('td').nth(1).evaluate((element) => {
        window.muya!.editTable('delete-column', element);
    });
    await expect(rows.nth(1).locator('td')).toHaveText(['Pear', '3']);
    expect(await getMarkdown(page)).toContain('\n\nAfter the table.\n');
    await page.evaluate(() => window.muya!.undo());
    await expect(rows.nth(1).locator('td')).toHaveText(['Pear', '', '3']);
});

test('deleting a header row is ignored, and removing the final column leaves a writable document', async ({ page }) => {
    const markdown = '| Name |\n| ---- |\n| Pear |\n';
    await page.evaluate(value => window.muya!.setContent(value), markdown);
    const header = page.locator('.mu-table-cell-content').first();
    await header.evaluate((element) => {
        window.muya!.editTable('delete-row', element);
        window.muya!.editTable('insert-row-above', element);
    });
    expect(await getMarkdown(page)).toBe(markdown);
    await header.evaluate(element => window.muya!.editTable('delete-column', element));
    await expect(page.locator(editor.table)).toHaveCount(0);
    await expect(page.locator(editor.paragraphContent)).toHaveCount(1);
    await page.evaluate(() => window.muya!.undo());
    expect(await getMarkdown(page)).toBe(markdown);
});

test('the same delete command removes a sentence, code line, math line, or data row', async ({ page }) => {
    await page.evaluate(() => window.muya!.setContent([
        '甲完成了。乙待确认。丙已发布。', '', '```txt', 'top', 'middle', 'bottom', '```', '',
        '$$', 'x', 'y', 'z', '$$', '',
        '| Name | Count |', '| --- | ---: |', '| Pear | 3 |', '| Apple | 5 |', '',
    ].join('\n')));
    const paragraph = page.locator(editor.paragraphContent).first();
    await selectText(paragraph, 6);
    await page.evaluate(() => window.muya!.deleteRangeAtCursor());
    await expect(paragraph).toHaveText('甲完成了。丙已发布。');
    await page.evaluate(() => window.muya!.undo());
    await expect(paragraph).toHaveText('甲完成了。乙待确认。丙已发布。');
    await selectText(page.locator('.mu-codeblock-content').nth(0), 6);
    await page.evaluate(() => window.muya!.deleteRangeAtCursor());
    await selectText(page.locator('.mu-codeblock-content').nth(1), 3);
    await page.evaluate(() => window.muya!.deleteRangeAtCursor());
    await selectText(page.locator('.mu-table-cell-content').filter({ hasText: /^Apple$/ }), 2);
    await page.evaluate(() => window.muya!.deleteRangeAtCursor());
    const saved = await getMarkdown(page);
    expect(saved).toContain('```txt\ntop\nbottom\n```');
    expect(saved).toContain('$$\nx\nz\n$$');
    await expect(page.locator(editor.table).locator('tr')).toHaveCount(2);
    expect(saved).not.toContain('Apple');
});
