import type { CDPSession, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { mockMap, mockSdeIndex, mockSdeRecords } from './mocks';

const REGION_ID = 10000002;

async function openStarMap(page: Page) {
  await mockSdeIndex(page);
  await mockSdeRecords(page);
  await mockMap(page);
  // 两个星系放远一点，让初始视角落在正常缩放范围（否则测试数据里两个星系只隔 0.65 光年，开局就顶到最大缩放）
  await page.route('**/sde/system-positions-2d.json', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        release: 'fixture',
        positions: [
          [30000142, -4560000, 18893000],
          [30000144, -5212000, 18458000],
        ],
      }),
    }),
  );
  await page.goto('/map');
  const region = page.locator('button.map-label-region', { hasText: 'The Forge' });
  await expect(region).toBeVisible();
  return region;
}

async function touch(
  cdp: CDPSession,
  type: string,
  points: { x: number; y: number; id: number }[],
) {
  await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points });
}

test.describe('star map touch', () => {
  // 触摸用 CDP 发，Firefox 和 WebKit 不支持
  // eslint-disable-next-line playwright/no-skipped-test
  test.skip(({ browserName }) => browserName !== 'chromium', 'CDP touch events require Chromium');
  test.use({ viewport: { width: 1800, height: 900 }, hasTouch: true, isMobile: true });

  test('pinching from a region name and empty space zooms the map without zooming the page', async ({
    page,
    context,
  }) => {
    const region = await openStarMap(page);
    const box = (await region.boundingBox())!;
    const stageBox = (await page.locator('.stage').boundingBox())!;
    const cdp = await context.newCDPSession(page);

    const start = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    // 第二根手指在空白处，往下错开一点，这样放大时标签会明显远离两指中点（只平移时不会上下移动）
    const blank = await page.evaluate(
      ({ start, box, stageBox }) => {
        for (let dy = 30; dy <= 60; dy += 10) {
          for (let dx = box.width / 2 + 12; dx < box.width / 2 + 100; dx += 12) {
            const point = { x: start.x + dx, y: start.y + dy };
            if (document.elementFromPoint(point.x, point.y)?.tagName === 'CANVAS') return point;
          }
        }
        throw new Error(`no blank canvas point in stage ${JSON.stringify(stageBox)}`);
      },
      { start, box, stageBox },
    );

    const mid = (start.x + blank.x) / 2;
    const half = Math.min(mid - stageBox.x - 24, stageBox.x + stageBox.width - 24 - mid, 420);
    const startPoints = [
      { ...start, id: 1 },
      { ...blank, id: 2 },
    ];
    const endPoints = [
      { x: mid - half, y: start.y, id: 1 },
      { x: mid + half, y: blank.y, id: 2 },
    ];

    await touch(cdp, 'touchStart', [startPoints[0]!]);
    await touch(cdp, 'touchStart', startPoints);
    for (let step = 1; step <= 16; step++) {
      const t = step / 16;
      await touch(
        cdp,
        'touchMove',
        startPoints.map((point, index) => ({
          x: point.x + (endPoints[index]!.x - point.x) * t,
          y: point.y + (endPoints[index]!.y - point.y) * t,
          id: point.id,
        })),
      );
    }
    expect(await page.evaluate(() => window.visualViewport?.scale ?? 1)).toBe(1);
    await touch(cdp, 'touchEnd', []);

    const after = (await region.boundingBox())!;
    expect(after.y).toBeLessThan(box.y - 40);
    await expect.poll(() => page.evaluate(() => window.visualViewport?.scale ?? 1)).toBe(1);
  });

  test('tapping a region name selects that region', async ({ page, context }) => {
    const region = await openStarMap(page);
    const box = (await region.boundingBox())!;
    const cdp = await context.newCDPSession(page);
    const point = { x: box.x + box.width / 2, y: box.y + box.height / 2, id: 1 };
    await touch(cdp, 'touchStart', [point]);
    await touch(cdp, 'touchEnd', []);

    await expect(page).toHaveURL(new RegExp(`region=${REGION_ID}`));
    await expect(page.locator('[data-test="area"]')).toContainText('The Forge');
  });
});
