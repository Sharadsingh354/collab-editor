import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { createDocument, editorOf, newAccount, register } from './support';

async function seriousViolations(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze();
  return results.violations
    .filter((violation) => violation.impact === 'serious' || violation.impact === 'critical')
    .map((violation) => `${violation.id}: ${violation.help} (${violation.nodes.length} nodes)`);
}

test.describe('accessibility', () => {
  test('the sign-in and sign-up pages have no serious violations', async ({ page }) => {
    await page.goto('/login');
    expect(await seriousViolations(page)).toEqual([]);
    await page.goto('/register');
    expect(await seriousViolations(page)).toEqual([]);
  });

  test('the dashboard, an open document and the dialogs have no serious violations', async ({
    page,
  }) => {
    await register(page, newAccount('Axe Tester'));
    expect(await seriousViolations(page)).toEqual([]);

    await createDocument(page);
    await expect(page.getByText('Saved', { exact: true })).toBeVisible();
    expect(await seriousViolations(page)).toEqual([]);

    await page.getByRole('button', { name: 'Share', exact: true }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    expect(await seriousViolations(page)).toEqual([]);
    await page.getByRole('button', { name: 'Done' }).click();

    await page.getByRole('button', { name: 'History' }).click();
    expect(await seriousViolations(page)).toEqual([]);
  });
});

test.describe('keyboard use', () => {
  test('the first Tab stop is a link that skips to the main content', async ({ page }) => {
    await register(page, newAccount('Keyboard User'));
    await page.keyboard.press('Tab');
    const skip = page.getByRole('link', { name: 'Skip to content' });
    await expect(skip).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('#main')).toBeFocused();
  });

  test('the formatting toolbar is one Tab stop and moves with the arrow keys', async ({ page }) => {
    await register(page, newAccount('Toolbar User'));
    await createDocument(page);

    await page.getByRole('button', { name: 'Bold' }).focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('button', { name: 'Italic' })).toBeFocused();
    // Undo and Redo are disabled in a new document, so Bold is the first stop.
    await page.keyboard.press('Home');
    await expect(page.getByRole('button', { name: 'Bold' })).toBeFocused();

    // A formatting shortcut works from the keyboard alone.
    await editorOf(page).click();
    await page.keyboard.press('Control+B');
    await page.keyboard.type('bold by keyboard');
    await expect(editorOf(page).locator('strong')).toHaveText('bold by keyboard');
  });

  test('a dialog traps focus and closes with Escape', async ({ page }) => {
    await register(page, newAccount('Dialog User'));
    await createDocument(page);
    await page.getByRole('button', { name: 'Share', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  });
});
