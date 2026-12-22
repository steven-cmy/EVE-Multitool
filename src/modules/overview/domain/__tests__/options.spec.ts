import { describe, expect, it } from 'vitest';
import { optionOn, setOption } from '../options';
import { parseProfile, serializeProfile } from '../profile';
import { battleCombat, buildBattle, SAMPLES, SMALL_COMBAT } from '../samples';
import { buildStarter } from '../starter';

const starter = () =>
  buildStarter([], { all: 'All', ships: 'Ships', pve: 'PvE', travel: 'Travel', mining: 'Mining' });

describe('总览文件末尾的开关', () => {
  it('没写的按游戏默认值', () => {
    const profile = starter();
    profile.userSettings = [];
    expect(optionOn(profile, 'targetCrosshair')).toBe(true);
    expect(optionOn(profile, 'useSmallText')).toBe(false);
  });

  it('关掉锁定线会写进文件，再打开就和原来一样', () => {
    const profile = starter();
    profile.userSettings = [['applyToOtherObjects', true]];
    const before = serializeProfile(profile);
    setOption(profile, 'targetCrosshair', false);
    expect(profile.userSettings).toEqual([
      ['applyToOtherObjects', true],
      ['targetCrosshair', false],
    ]);
    expect(optionOn(parseProfile(serializeProfile(profile)), 'targetCrosshair')).toBe(false);
    setOption(profile, 'targetCrosshair', true);
    expect(serializeProfile(profile)).toBe(before);
  });

  it('按名字排序插入，不认识的项保留', () => {
    const profile = starter();
    profile.userSettings = [
      ['hideCorpTicker', true],
      ['zzz', 1],
    ];
    setOption(profile, 'useSmallText', true);
    setOption(profile, 'applyToOtherObjects', true);
    expect(profile.userSettings.map(([key]) => key)).toEqual([
      'applyToOtherObjects',
      'hideCorpTicker',
      'useSmallText',
      'zzz',
    ]);
  });

  it('旧文件的“只对舰船生效”算作不用于建筑，改动后换成新的写法', () => {
    const profile = starter();
    profile.userSettings = [['applyOnlyToShips', true]];
    expect(optionOn(profile, 'applyToStructures')).toBe(false);
    setOption(profile, 'applyToStructures', true);
    expect(profile.userSettings).toEqual([]);
  });

  it('示例里锁定和攻击你的对象都存在', () => {
    const battle = buildBattle();
    for (const [objects, combat] of [
      [SAMPLES, SMALL_COMBAT],
      [battle, battleCombat(battle)],
    ] as const) {
      const ids = new Set(objects.map((item) => item.id));
      const used = [...combat.locked, ...combat.damage, ...combat.broadcasting];
      expect(used.length).toBeGreaterThan(5);
      expect(used.filter((id) => !ids.has(id))).toEqual([]);
    }
  });
});
