import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearCharacterData, db } from '../../db/db';
import {
  filterAssets,
  importCharacterData,
  loadCharacterData,
  refreshWaitMs,
  skillLevels,
  MIN_REFRESH_MS,
  type EsiAssetRow,
} from '../characterData';

const get = vi.fn();
const pages = vi.fn();
vi.mock('../authed', () => ({
  esiAuthedGet: (...args: unknown[]) => get(...args),
  esiAuthedPages: (...args: unknown[]) => pages(...args),
}));

const asset = (item_id: number, location_id: number, location_flag: EsiAssetRow['location_flag'] = 'Hangar'): EsiAssetRow => ({
  item_id,
  type_id: 34,
  quantity: 1,
  location_id,
  location_type: 'station',
  location_flag,
  is_singleton: false,
});

beforeEach(async () => {
  get.mockReset();
  pages.mockReset();
  await db.CharData.clear();
  await db.ESIChar.clear();
});

describe('filterAssets', () => {
  it('丢掉装备槽和植入体，保留库存', () => {
    const rows = [asset(1, 60000001), asset(2, 9, 'HiSlot0'), asset(3, 9, 'Implant'), asset(4, 9, 'Cargo')];
    expect(filterAssets(rows).map((r) => r.item_id)).toEqual([1, 4]);
  });

  it('按位置过滤时连容器里的物品一起保留', () => {
    const rows = [
      asset(1, 100), // 在目标位置 100
      asset(2, 1, 'Unlocked'), // 在容器 1 里（容器本身在位置 100）
      asset(3, 2, 'Unlocked'), // 容器 2 里（容器 2 在容器 1 里）
      asset(4, 200), // 别处
    ];
    expect(filterAssets(rows, { locationIds: [100] }).map((r) => r.item_id).sort()).toEqual([1, 2, 3]);
  });

  it('空的位置列表等于不限位置', () => {
    const rows = [asset(1, 1), asset(2, 2)];
    expect(filterAssets(rows, { locationIds: [] })).toHaveLength(2);
  });
});

describe('refreshWaitMs', () => {
  it('从没读过可以立刻刷新，读过后要等最小间隔', () => {
    expect(refreshWaitMs('skills', undefined)).toBe(0);
    expect(refreshWaitMs('skills', 1000, 1000 + 60_000)).toBe(MIN_REFRESH_MS.skills - 60_000);
    expect(refreshWaitMs('skills', 1000, 1000 + MIN_REFRESH_MS.skills)).toBe(0);
  });
});

describe('importCharacterData', () => {
  it('技能：用技能 scope 读取并落库', async () => {
    get.mockResolvedValue({ data: { skills: [{ skill_id: 3380, active_skill_level: 4 }] } });
    const result = await importCharacterData(7, 'skills');
    expect(get).toHaveBeenCalledWith('/characters/7/skills/', {
      characterId: 7,
      scope: 'esi-skills.read_skills.v1',
    });
    expect(skillLevels(result.data)).toEqual({ 3380: 4 });
    expect((await loadCharacterData(7, 'skills'))?.data).toEqual(result.data);
  });

  it('蓝图：分页读取，按 item_id 去重（交给请求层）', async () => {
    pages.mockResolvedValue([{ item_id: 1 }]);
    await importCharacterData(7, 'blueprints');
    const [path, request, keyOf] = pages.mock.calls[0]!;
    expect(path).toBe('/characters/7/blueprints/');
    expect(request.scope).toBe('esi-characters.read_blueprints.v1');
    expect(keyOf({ item_id: 42 })).toBe(42);
  });

  it('资产：过滤后才落库', async () => {
    pages.mockResolvedValue([asset(1, 100), asset(2, 9, 'HiSlot0')]);
    await importCharacterData(7, 'assets');
    expect((await loadCharacterData(7, 'assets'))?.data).toHaveLength(1);
  });

  it('请求失败时不写库，也不会覆盖旧数据', async () => {
    get.mockResolvedValueOnce({ data: { skills: [] } });
    await importCharacterData(7, 'skills');
    get.mockRejectedValueOnce(new Error('boom'));
    await expect(importCharacterData(7, 'skills')).rejects.toThrow('boom');
    expect(await loadCharacterData(7, 'skills')).toBeDefined();
  });

  it('多角色数据互不串，清除一个角色不影响另一个', async () => {
    get.mockResolvedValue({ data: { skills: [] } });
    await importCharacterData(1, 'skills');
    await importCharacterData(2, 'skills');
    await db.ESIChar.put({ query: '1|x', characterId: 1, cachedAt: 1, expiresAt: 1, data: {} });
    await db.ESIChar.put({ query: '2|x', characterId: 2, cachedAt: 1, expiresAt: 1, data: {} });

    await clearCharacterData(1);

    expect(await loadCharacterData(1, 'skills')).toBeUndefined();
    expect(await loadCharacterData(2, 'skills')).toBeDefined();
    expect(await db.ESIChar.count()).toBe(1);
  });
});
