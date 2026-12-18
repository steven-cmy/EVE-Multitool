import { test, expect } from './fixtures';
import { mockEntityNames, mockMarketOrders, mockSdeIndex, mockSdeRecords, mockZkill } from './mocks';

// 三条主流程：数据都是固定的（e2e/mocks.ts），不访问任何真实服务

test('appraisal: pasted items come back as a priced table', async ({ page }) => {
  await mockSdeIndex(page);
  await mockSdeRecords(page);
  await mockMarketOrders(page, { sell: 5.5, buy: 5 });
  await page.goto('/appraisal');
  await page.locator('textarea').fill('Tritanium 1000');
  await page.getByRole('button', { name: 'Estimate' }).click();
  const row = page.locator('tr', { hasText: 'Tritanium' });
  await expect(row).toBeVisible();
  await expect(row).toContainText('1,000');
  // 1000 个按卖单 5.50 计
  await expect(row).toContainText('5500.00');
});

test('fitting: an imported ship shows resources, capacitor and defense numbers', async ({ page }) => {
  await mockSdeIndex(page);
  await page.goto('/fitting');
  await page.getByRole('button', { name: 'New tab' }).click();
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await page
    .locator('textarea')
    .first()
    .fill('[Rifter, E2E]\n200mm AutoCannon I\n200mm AutoCannon I\n\n1MN Afterburner I\n');
  await page.getByRole('dialog').getByRole('button', { name: 'Import', exact: true }).click();
  const panel = page.locator('main.content');
  await expect(panel).toContainText('Rifter');
  await expect(panel).toContainText(/CPU\s*\d+\.\d\/\d+\.\d/);
  await expect(panel).toContainText(/Power Grid\s*\d+\.\d\/\d+\.\d/);
  await expect(panel).toContainText(/[1-9][\d,]* ehp/);
});

test('battle report: a killmail id produces a report with both sides listed', async ({ page }) => {
  await mockZkill(page);
  await mockEntityNames(page);
  await mockSdeIndex(page);
  await mockSdeRecords(page);
  await page.goto('/battle-report');
  await page.getByPlaceholder(/kill/i).first().fill('101');
  await page.getByRole('button', { name: /find battles/i }).click();
  const main = page.locator('main');
  await expect(main).toContainText(/Team Alpha Alliance \(3\)/);
  await expect(main).toContainText(/Team Beta Alliance \(3\)/);
  await expect(main).toContainText('Alpha Alliance');
  await expect(main).toContainText('Beta Alliance');
});
