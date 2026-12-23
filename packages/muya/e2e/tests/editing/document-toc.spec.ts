import { expect, test } from '../fixtures/muya';
import { getMarkdown } from '../helpers/api';
import { loadMarkdown } from '../helpers/keyboard';
import { editor, toolbar } from '../helpers/selectors';

test('a typed TOC tracks heading edits and undo', async ({ page }) => {
    await loadMarkdown(page, '\n');
    await page.locator(editor.paragraphContent).click();
    await page.keyboard.type('[TOC]');
    await page.keyboard.press('Enter');
    await page.keyboard.type('## Install');
    await page.keyboard.press('Enter');
    await page.keyboard.type('## Usage');
    await page.keyboard.press('Enter');

    const entries = page.getByRole('navigation', { name: 'Table of contents' }).getByRole('button');
    await expect(entries).toHaveText(['Install', 'Usage']);
    await entries.first().click();
    await page.keyboard.type('Re');
    await expect(entries).toHaveText(['ReInstall', 'Usage']);
    await expect.poll(async () => (await getMarkdown(page)).trimEnd()).toBe('[TOC]\n\n## ReInstall\n\n## Usage');
    await page.locator(toolbar.undo).click();
    await expect(entries).toHaveText(['Install', 'Usage']);
});

test('the TOC reveals a folded duplicate heading and places the caret in that heading', async ({ page }) => {
    const document = '[toc]\n\n# Start\n\n## Topic\n\n## Topic\n';
    await loadMarkdown(page, document);
    await page.locator(editor.foldToggle).first().click();
    const headings = page.locator(editor.atxHeading);
    await expect(headings.nth(2)).toBeHidden();

    const target = page.getByRole('navigation', { name: 'Table of contents' }).getByRole('button', { name: 'Topic' }).last();
    await target.focus();
    await page.keyboard.press('Enter');
    await expect(headings.nth(2)).toBeVisible();
    await page.keyboard.type('Second ');
    await expect.poll(() => getMarkdown(page)).toBe(document.replace(/Topic\n$/, 'Second Topic\n'));
});

test('the reading TOC navigates without editing and refreshes when the document is replaced', async ({ page }) => {
    const document = `[TOC]\n\n${'Long article paragraph.\n\n'.repeat(35)}Last heading\n============\n`;
    await loadMarkdown(page, document);
    await page.evaluate(() => window.muya!.setReadOnly(true));
    const heading = page.locator(editor.setextHeading);
    await expect(heading).not.toBeInViewport();
    const toc = page.getByRole('navigation', { name: 'Table of contents' });
    await toc.getByRole('button', { name: 'Last heading' }).click();
    await expect(heading).toBeInViewport();
    expect(await getMarkdown(page)).toContain('[TOC]\n\n');
    await loadMarkdown(page, '[TOC]\n\n# New document\n');
    await expect(toc.getByRole('button')).toHaveText(['New document']);
});
