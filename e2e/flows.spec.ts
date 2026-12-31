import { test, expect } from './fixtures';
import {
  mockEntityNames,
  mockMap,
  mockMarketOrders,
  mockSdeIndex,
  mockSdeRecords,
  mockZkill,
} from './mocks';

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

test('fitting: an imported ship shows resources, capacitor and defense numbers', async ({
  page,
}) => {
  await mockSdeIndex(page);
  await mockSdeRecords(page);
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
  // 点舰船名在当前标签页打开物品页，后退回到这套装配
  await panel.locator('.fw-ship-name').click();
  await expect(page).toHaveURL(/type=587/);
  await page.goBack();
  await expect(page).toHaveURL(/\/fitting/);
  await expect(panel.locator('.fw-ship-name')).toContainText('Rifter');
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

test('map: the system name leads out to the star map, back leads in again', async ({ page }) => {
  await mockSdeRecords(page);
  await mockMap(page);
  await page.goto('/map/30000142');
  const bodies = page.locator('[data-test="panel-list"]');
  await expect(bodies).toBeVisible();
  await bodies.click();
  await expect(page.locator('main')).toContainText('Stargate (Perimeter)');
  await page.locator('[data-test="map-header"]').getByText('Jita', { exact: true }).click();
  await expect(page).toHaveURL(/\/map\?.*system=30000142/);
  await expect(bodies).toHaveCount(0);
  await expect(page.locator('[data-test="star-layer"]')).toBeVisible();
  await expect(page.locator('[data-test="local-layer"]')).toBeHidden();
  await page.goBack();
  await expect(page).toHaveURL(/\/map\/30000142/);
  await expect(page.locator('[data-test="local-layer"]')).toBeVisible();
  await expect(bodies).toBeVisible();
});

test.describe('overview editor', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('replacing an edited profile asks first, and the preview fills the screen', async ({
    page,
  }) => {
    await mockSdeIndex(page);
    await page.goto('/overview');
    const yaml = (name: string) => ({
      name: `${name}.yaml`,
      mimeType: 'text/yaml',
      buffer: Buffer.from(
        `presets:\n- - ${name}\n  - - - groups\n      - [25]\ntabSetup:\n- - 0\n  - - [bracket, null]\n    - [name, ${name}]\n    - [overview, ${name}]\n`,
      ),
    });
    const picker = page.locator('input[type=file]').first();
    const dialog = page.getByRole('dialog');
    const tabs = page.locator('.preview [role=tab]');
    await picker.setInputFiles(yaml('First'));
    await expect(tabs).toHaveText(['First']);

    // 预览撑满，整页和预览都不滚动
    const heights = await page.evaluate(() => {
      const root = document.documentElement;
      const preview = document.querySelector('.preview')!;
      return [root.scrollHeight - root.clientHeight, preview.scrollHeight - preview.clientHeight];
    });
    expect(heights).toEqual([0, 0]);

    // 没改过：直接换
    await picker.setInputFiles(yaml('Second'));
    await expect(tabs).toHaveText(['Second']);

    await page.getByRole('button', { name: 'Add tab' }).click();
    await expect(tabs).toHaveCount(2);
    await picker.setInputFiles(yaml('Third'));
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();
    await expect(tabs).toHaveCount(2);

    await picker.setInputFiles(yaml('Third'));
    await dialog.getByRole('button', { name: 'Discard and continue' }).click();
    await expect(tabs).toHaveText(['Third']);
  });
});
