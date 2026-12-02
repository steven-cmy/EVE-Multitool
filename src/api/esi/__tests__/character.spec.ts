import { afterEach, describe, expect, it, vi } from 'vitest';
import { esiSkillsToLevels, fetchCharacterBlueprints, type EsiSkill } from '../character';
import { resetEsiLimits } from '../rateLimit';

describe('esiSkillsToLevels（I5）', () => {
  it('把 ESI 技能转成 { typeID: 等级 }', () => {
    const skills: EsiSkill[] = [
      { skill_id: 3449, active_skill_level: 5 },
      { skill_id: 3413, active_skill_level: 4 },
    ];
    expect(esiSkillsToLevels(skills)).toEqual({ 3449: 5, 3413: 4 });
  });

  it('等级 0 的技能不写入', () => {
    expect(
      esiSkillsToLevels([
        { skill_id: 1, active_skill_level: 0 },
        { skill_id: 2, active_skill_level: 3 },
      ]),
    ).toEqual({ 2: 3 });
  });

  it('ESI 真实字段是 skill_id；缺 active 等级时不乱写', () => {
    expect(
      esiSkillsToLevels([
        { skill_id: 3380, active_skill_level: 3, trained_skill_level: 5, skillpoints_in_skill: 1 },
        { type_id: 99, active_skill_level: 2 },
      ]),
    ).toEqual({ 3380: 3, 99: 2 });
  });

  it('空列表返回空对象', () => {
    expect(esiSkillsToLevels([])).toEqual({});
  });
});

describe('fetchCharacterBlueprints 分页', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    resetEsiLimits();
  });

  it('按 X-Pages 读完所有页并按 item_id 去重', async () => {
    const pages = [
      [{ item_id: 1 }, { item_id: 2 }],
      [{ item_id: 2 }, { item_id: 3 }],
    ];
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const page = Number(new URL(String(input)).searchParams.get('page'));
      return new Response(JSON.stringify(pages[page - 1]), { headers: { 'x-pages': '2' } });
    });
    vi.stubGlobal('fetch', fetchMock);

    const rows = await fetchCharacterBlueprints(1, 'token');

    expect(rows.map((row) => row.item_id)).toEqual([1, 2, 3]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('中途 429 时停止翻页', async () => {
    const fetchMock = vi.fn<typeof fetch>(async (input) =>
      String(input).endsWith('page=1')
        ? new Response('[]', { headers: { 'x-pages': '3' } })
        : new Response('', { status: 429, headers: { 'retry-after': '5' } }),
    );
    vi.stubGlobal('fetch', fetchMock);

    await expect(fetchCharacterBlueprints(1, 'token')).rejects.toMatchObject({
      __rateLimited: true,
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
