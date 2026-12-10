import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { db } from '@/core/db/db';
import { EsiRequestError } from '@/core/esi/authed';
import { useCharacterStore } from '../CharacterStore';

const importData = vi.fn();
vi.mock('@/core/esi/characterData', async (original) => ({
  ...(await original<typeof import('@/core/esi/characterData')>()),
  importCharacterData: (...args: unknown[]) => importData(...args),
}));
vi.mock('@/core/sso/TokenStore', () => ({
  useTokenStore: () => ({ activeId: 1 }),
  onCharacterRemoved: vi.fn(),
}));

beforeEach(async () => {
  setActivePinia(createPinia());
  importData.mockReset();
  await db.CharData.clear();
});

describe('CharacterStore', () => {
  it('刷新成功后记录更新时间；最小间隔内再刷新直接返回 tooSoon 且不请求', async () => {
    importData.mockResolvedValue({ updatedAt: Date.now(), data: { skills: [] } });
    const store = useCharacterStore();
    expect(await store.refresh(1, 'skills')).toBe('ok');
    expect(store.statusOf(1, 'skills').updatedAt).toBeDefined();
    expect(await store.refresh(1, 'skills')).toBe('tooSoon');
    expect(importData).toHaveBeenCalledTimes(1);
  });

  it('缺 scope / 限流等错误记录到状态里，成功后清除', async () => {
    const store = useCharacterStore();
    importData.mockRejectedValueOnce(new EsiRequestError('missingScope', 'x', { scope: 's' }));
    expect(await store.refresh(1, 'assets')).toBe('missingScope');
    expect(store.statusOf(1, 'assets').error).toBe('missingScope');

    importData.mockRejectedValueOnce(new EsiRequestError('rateLimited', 'x', { retryAfterSeconds: 30 }));
    expect(await store.refresh(1, 'assets')).toBe('rateLimited');
    expect(store.statusOf(1, 'assets').retryAfterSeconds).toBe(30);

    importData.mockResolvedValueOnce({ updatedAt: Date.now(), data: [] });
    expect(await store.refresh(1, 'assets')).toBe('ok');
    expect(store.statusOf(1, 'assets').error).toBeUndefined();
  });

  it('失败不更新“上次更新时间”，也不占用刷新间隔', async () => {
    importData.mockRejectedValue(new EsiRequestError('network', 'x'));
    const store = useCharacterStore();
    await store.refresh(1, 'jobs');
    expect(store.statusOf(1, 'jobs').updatedAt).toBeUndefined();
    expect(await store.refresh(1, 'jobs')).toBe('network');
  });

  it('两个角色的数据互不串，forget 只清一个', async () => {
    importData
      .mockResolvedValueOnce({ updatedAt: 1, data: [{ item_id: 1 }] })
      .mockResolvedValueOnce({ updatedAt: 1, data: [{ item_id: 2 }] });
    const store = useCharacterStore();
    await store.refresh(1, 'blueprints');
    await store.refresh(2, 'blueprints');
    expect(store.data[1]?.blueprints).toEqual([{ item_id: 1 }]);
    expect(store.data[2]?.blueprints).toEqual([{ item_id: 2 }]);

    store.forget(1);
    expect(store.data[1]).toBeUndefined();
    expect(store.data[2]?.blueprints).toBeDefined();
  });

  it('load 从本机落库恢复数据和更新时间', async () => {
    await db.CharData.put({ characterId: 1, kind: 'skills', updatedAt: 123, data: { skills: [] } });
    const store = useCharacterStore();
    await store.load(1);
    expect(store.data[1]?.skills).toEqual({ skills: [] });
    expect(store.statusOf(1, 'skills').updatedAt).toBe(123);
  });
});
