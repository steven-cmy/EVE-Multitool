import { test as base, expect } from '@playwright/test';

/**
 * 所有端到端测试共用：只放行本机地址，其余请求（ESI、zKillboard、SDE、后端……）一律拦截，
 * 保证测试不访问任何真实第三方服务；页面未捕获的脚本错误会让测试失败。
 */
export const test = base.extend({
  page: async ({ page, baseURL }, use) => {
    const origin = new URL(baseURL ?? 'http://localhost').origin;
    await page.route('**/*', (route) => {
      const url = route.request().url();
      if (url.startsWith(origin) || url.startsWith('data:') || url.startsWith('blob:')) return route.continue();
      return route.abort('blockedbyclient');
    });
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await use(page);
    expect(errors, 'uncaught page errors').toEqual([]);
  },
});

export { expect };
