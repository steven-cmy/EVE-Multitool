import { test, expect } from '@playwright/test';

// See here how to get started:
// https://playwright.dev/docs/intro
test('visits the app root url', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('h1')).toContainText(/Home|首页/);
});

test('home page links to the item browser', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('a[href*="/category"]').first()).toBeVisible();
});
