import { test, expect } from './fixtures';

test('visits the app root url', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('h1')).toHaveText('Tools for New Eden');
});

test('home page lists the tools', async ({ page }) => {
  await page.goto('/');
  await expect.poll(() => page.locator('main a[href^="/"]').count()).toBeGreaterThan(3);
});

test('about page renders and the footer links to it', async ({ page }) => {
  await page.goto('/');
  await page.locator('footer a[href$="/about"]').click();
  await expect(page).toHaveURL(/\/about$/);
  await expect(page.locator('main')).not.toBeEmpty();
});

test('unknown paths show the not-found page instead of a blank screen', async ({ page }) => {
  await page.goto('/no/such/page');
  await expect(page.locator('main')).not.toBeEmpty();
  await expect(page.locator('footer')).toBeVisible();
});

test('the status link stays hidden when no status page is configured', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('footer')).toBeVisible();
  await expect(page.locator('footer a[target="_blank"]')).toHaveCount(0);
});

// 每个页面都能打开：外部请求全部被拦截、SDE 用固定的空索引时，也不能白屏或抛出未捕获的错误
for (const path of [
  '/appraisal',
  '/battle-report',
  '/character',
  '/fitting',
  '/fitting/editor',
  '/industry',
  '/industry/plan',
  '/market',
  '/market/34',
  '/category',
  '/group/25',
  '/type/34',
  '/mining',
  '/harvest',
  '/pi',
  '/rdf',
  '/reprocess',
  '/log-analysis',
  '/log-live',
  '/log-room',
  '/overview',
  '/text-editor',
  '/time',
  '/icons',
]) {
  test(`page ${path} opens without uncaught errors`, async ({ page }) => {
    await page.goto(path);
    await expect(page.locator('footer')).toBeVisible();
    await expect(page.locator('main')).not.toBeEmpty();
  });
}
