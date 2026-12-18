import { test, expect } from './fixtures';
import type { Page } from '@playwright/test';
import {
  mockEntityNames,
  mockMarketOrders,
  mockSdeIndex,
  mockSdeRecords,
  mockZkill,
} from './mocks';

// 窄屏：手机（390）和平板竖屏（768）下，估价、市场、战报不能让整个页面横向溢出
// （表格自己可以横向滚动）。设置 NARROW_SHOTS 目录就会顺手存截图，本地对比用，不进仓库。

const WIDTHS = [390, 768] as const;

const noPageOverflow = async (page: Page) => {
  const { scroll, view } = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    view: window.innerWidth,
  }));
  expect(scroll, `page scrolls horizontally: ${scroll} > ${view}`).toBeLessThanOrEqual(view);
};

const shot = async (page: Page, name: string, width: number) => {
  const dir = process.env.NARROW_SHOTS;
  if (dir) await page.screenshot({ path: `${dir}/${name}-${width}.png`, fullPage: true });
};

for (const width of WIDTHS) {
  test.describe(`${width}px wide`, () => {
    test.use({ viewport: { width, height: 844 } });

    test('appraisal result fits the screen', async ({ page }) => {
      await mockSdeIndex(page);
      await mockSdeRecords(page);
      await mockMarketOrders(page, { sell: 5.5, buy: 5 });
      await page.goto('/appraisal');
      await page.locator('textarea').fill('Tritanium 1000');
      await page.getByRole('button', { name: 'Estimate' }).click();
      await expect(page.locator('tr', { hasText: 'Tritanium' })).toBeVisible();
      await shot(page, 'appraisal', width);
      await noPageOverflow(page);
      // 主要操作能点到：估价按钮在视口里
      await expect(page.getByRole('button', { name: 'Estimate' })).toBeInViewport();
    });

    test('market tab of an item fits the screen', async ({ page }) => {
      await mockSdeIndex(page);
      await mockSdeRecords(page);
      await mockMarketOrders(page, { sell: 5.5, buy: 5 });
      await page.goto('/type/34');
      await expect(page.locator('main')).toContainText('Tritanium');
      await page.locator('.n-tabs-tab', { hasText: /^Market$/ }).click();
      await expect(page.locator('.order-table tbody tr').first()).toBeVisible();
      await shot(page, 'market', width);
      await noPageOverflow(page);
    });

    test('battle report fits the screen', async ({ page }) => {
      await mockZkill(page);
      await mockEntityNames(page);
      await mockSdeIndex(page);
      await mockSdeRecords(page);
      await page.goto('/battle-report');
      await page.getByPlaceholder(/kill/i).first().fill('101');
      await page.getByRole('button', { name: /find battles/i }).click();
      await expect(page.locator('main')).toContainText(/Team Alpha Alliance \(3\)/);
      await shot(page, 'battle-report', width);
      await noPageOverflow(page);
    });
  });
}
