import { afterEach, expect, it, vi } from 'vitest';
import { listFile, roomsFile } from './fixture';

vi.mock('@/core/sde/npcNames', () => ({
  loadNpcNames: () => Promise.reject(new Error('offline')),
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

it('清单和房间文件各只读一次；势力名称读不到不影响；失败的下次再试', async () => {
  const asked: string[] = [];
  let broken = true;
  vi.stubGlobal('fetch', async (url: string) => {
    asked.push(url.split('/').pop()!);
    if (broken) return { ok: false };
    return { ok: true, json: async () => (url.includes('rooms') ? roomsFile() : listFile()) };
  });
  const { loadDungeons, loadRooms } = await import('../load');
  await expect(loadDungeons()).rejects.toThrow('dungeons.json');
  broken = false;
  const [a, b] = await Promise.all([loadDungeons(), loadDungeons()]);
  expect(a).toBe(b);
  expect(a.sites).toHaveLength(3);
  // 101 % 32 = 5
  expect(await loadRooms(101)).toHaveLength(3);
  expect(await loadRooms(5)).toBeUndefined();
  expect(asked).toEqual(['dungeons.json', 'dungeons.json', 'dungeon-rooms-5.json']);
});
