import { describe, expect, it, vi } from 'vitest';
import { createMemoryHistory, createRouter } from 'vue-router';
import routes from '../routes';

vi.mock('@/core/sde', () => ({
  getType: async (id: number) =>
    id === 587 ? { typeID: 587, marketGroupID: 64 } : id === 1 ? { typeID: 1 } : undefined,
}));

const open = async (path: string) => {
  const router = createRouter({ history: createMemoryHistory(), routes });
  await router.push(path);
  return router.currentRoute.value;
};

// 跳转时会按需加载市场页，整个测试套件并发时第一次加载较慢
describe('旧的物品页链接', { timeout: 30_000 }, () => {
  it('跳到物品所在市场分组的详情', async () => {
    const route = await open('/type/587');
    expect(route.fullPath).toBe('/market/64?type=587');
  });

  it('没有市场分组的物品跳到市场根页面', async () => {
    const route = await open('/type/1');
    expect(route.fullPath).toBe('/market?type=1');
  });

  it('查不到的物品也进市场页，不留白页', async () => {
    const route = await open('/type/999999');
    expect(route.name).toBe('market');
  });

  it('不顶掉来源页，后退能回去', async () => {
    const router = createRouter({ history: createMemoryHistory(), routes });
    await router.push('/market/64?type=1');
    await router.push('/type/587');
    expect(router.currentRoute.value.fullPath).toBe('/market/64?type=587');
    const returned = new Promise((resolve) => router.afterEach(resolve));
    router.back();
    await returned;
    expect(router.currentRoute.value.fullPath).toBe('/market/64?type=1');
  });
});
