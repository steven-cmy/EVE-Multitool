import { describe, expect, it } from 'vitest';
import type { SdeGroup } from '@/core/sde';
import {
  addPreset,
  labelsInOrder,
  move,
  moveLabel,
  priorityOf,
  removePreset,
  renamePreset,
  setBracket,
  setLineBreak,
  setMembers,
  setOrder,
  setShowAllBrackets,
  setStateMode,
  stateMode,
} from '../edit';
import { bucketGroups, CATEGORY_UNKNOWN, unlistedGroups } from '../groups';
import {
  backgroundCss,
  judge,
  markOf,
  markupColors,
  replaceMarkupColor,
  hexToRgb,
  rgbToHex,
  shipLabelMarkup,
  takesMark,
  targetOf,
  visibleColumns,
} from '../preview';
import { BRACKET_SHOW_ALL, parseProfile, serializeProfile } from '../profile';
import { buildBattle, SAMPLES } from '../samples';
import { buildStarter } from '../starter';

const group = (groupID: number, categoryID: number): SdeGroup => ({
  groupID,
  categoryID,
  name: { en: `g${groupID}` },
  published: true,
});
const GROUPS = [
  group(25, 6),
  group(26, 6),
  group(10, 2),
  group(15, 3),
  group(5, 2),
  group(83, 8),
  group(186, 2),
];
const starter = () =>
  buildStarter(GROUPS, {
    all: 'All',
    ships: 'Ships',
    pve: 'PvE',
    travel: 'Travel',
    mining: 'Mining',
  });

describe('起步配置', () => {
  it('不含不会出现在总览里的组，写出后能原样读回', () => {
    const profile = starter();
    expect(profile.presets[0]!.groups).toEqual([10, 15, 25, 26, 186]);
    const again = parseProfile(serializeProfile(profile));
    expect(again.presets).toEqual(profile.presets);
    expect(again.tabs).toEqual(profile.tabs);
    const plain = (list: typeof again.shipLabels) => list.map((label) => ({ ...label, raw: [] }));
    expect(plain(again.shipLabels)).toEqual(plain(profile.shipLabels));
  });
});

describe('修改', () => {
  it('预设改名会同步标签页，重名和保留名不允许', () => {
    const profile = starter();
    setBracket(profile.tabs[1]!, 'Ships');
    expect(renamePreset(profile, 'Ships', 'All')).toBe(false);
    expect(renamePreset(profile, 'Ships', BRACKET_SHOW_ALL)).toBe(false);
    expect(renamePreset(profile, 'Ships', 'Hulls')).toBe(true);
    expect(profile.tabs[1]).toMatchObject({ overview: 'Hulls', bracket: 'Hulls' });
  });

  it('删除预设后标签页不会指向不存在的预设，最后一个不能删', () => {
    const profile = starter();
    setBracket(profile.tabs[0]!, 'All');
    expect(removePreset(profile, 'All')).toBe(true);
    expect(profile.tabs[0]).toMatchObject({ overview: 'Ships', bracket: BRACKET_SHOW_ALL });
    profile.presets = profile.presets.slice(0, 1);
    expect(removePreset(profile, profile.presets[0]!.name)).toBe(false);
  });

  it('复制预设得到不重名的独立副本', () => {
    const profile = starter();
    const copy = addPreset(profile, 'Ships', profile.presets[1]);
    expect(copy.name).toBe('Ships 2');
    copy.groups.push(1);
    expect(profile.presets[1]!.groups).not.toContain(1);
  });

  it('改 bracket 时去掉与它矛盾的旧开关，其余字段保留', () => {
    const profile = starter();
    const tab = profile.tabs[0]!;
    tab.extra = [
      ['showAll', true],
      ['other', 1],
    ];
    setBracket(tab, 'Ships');
    expect(tab.extra).toEqual([['other', 1]]);
  });

  it('“显示所有 bracket”开关改的就是标签页的 bracket 那一行，关掉时换回原来的预设', () => {
    const profile = starter();
    const tab = profile.tabs[0]!;
    setBracket(tab, 'Ships');
    setShowAllBrackets(profile, tab, true);
    expect(serializeProfile(profile)).toMatch(/- bracket\n\s+- _BracketFilterShowAll/);
    setShowAllBrackets(profile, tab, false, 'Ships');
    expect(tab.bracket).toBe('Ships');
    // 不知道原来用什么时，用列表的预设；本来就关着则不动
    setShowAllBrackets(profile, tab, true);
    setShowAllBrackets(profile, tab, false);
    expect(tab.bracket).toBe(tab.overview);
    setShowAllBrackets(profile, tab, false, 'Travel');
    expect(tab.bracket).toBe(tab.overview);
  });

  it('状态三选一，集合保持升序，移动不越界', () => {
    const preset = starter().presets[0]!;
    setStateMode(preset, 13, 'hide');
    setStateMode(preset, 13, 'always');
    expect([stateMode(preset, 13), preset.filteredStates]).toEqual(['always', []]);
    expect(setMembers([30, 25], [26], true)).toEqual([25, 26, 30]);
    expect(move([1, 2, 3], 0, 2)).toEqual([2, 3, 1]);
    expect(move([1, 2], 0, 5)).toEqual([1, 2]);
  });
});

describe('物品组', () => {
  it('按分类归好，舰船在前，SDE 里没有的组放最后', () => {
    const buckets = bucketGroups(GROUPS, [99999, 5]);
    expect(buckets.map((b) => b.categoryID)).toEqual([6, 2, 3, CATEGORY_UNKNOWN]);
    // 平时不列出的组，预设里用了就要显示
    expect(buckets[1]!.groupIDs).toContain(5);
  });

  it('找出没有任何预设收录的组', () => {
    expect(unlistedGroups(GROUPS, [25, 10, 15])).toEqual([26, 186]);
  });
});

describe('预览', () => {
  const preset = {
    name: 'x',
    groups: [25],
    filteredStates: [11],
    alwaysShownStates: [13],
    extra: [],
  };

  it('先看物品组，再看状态；总是显示压过过滤，但救不回没勾选的组', () => {
    expect(judge({ groupID: 25, states: [] }, preset)).toBe('shown');
    expect(judge({ groupID: 25, states: [11] }, preset)).toBe('state');
    expect(judge({ groupID: 25, states: [11, 13] }, preset)).toBe('rescued');
    expect(judge({ groupID: 26, states: [13] }, preset)).toBe('type');
  });

  it('客户端内置预设标为未知，显示全部不过滤', () => {
    const profile = starter();
    expect(targetOf(profile, BRACKET_SHOW_ALL).kind).toBe('all');
    expect(targetOf(profile, 'Ships').kind).toBe('preset');
    expect(targetOf(profile, 'DefaultPreset_1').kind).toBe('unknown');
  });

  it('色标取优先级最高的已启用状态', () => {
    const profile = starter();
    profile.flagOrder = [11, 13];
    profile.flagStates = [13];
    profile.colors.flag_13 = 'turquoise';
    expect(markOf(profile, 'flag', [11, 13])).toMatchObject({
      state: 13,
      color: '#00a191',
      blink: true,
    });
    expect(markOf(profile, 'flag', [11])).toBeUndefined();
  });

  it('标签页单独的列优先于全局的列', () => {
    const profile = starter();
    const tab = profile.tabs[0]!;
    expect(visibleColumns(profile, tab)).toEqual(visibleColumns(profile));
    tab.columns = ['ICON', 'NAME'];
    tab.columnOrder = ['NAME', 'ICON'];
    expect(visibleColumns(profile, tab)).toEqual(['NAME', 'ICON']);
  });

  it('舰船文字按顺序拼接，关掉的和没有内容的段跳过', () => {
    const profile = starter();
    const solo = SAMPLES.find((item) => item.id === 'criminal')!;
    expect(shipLabelMarkup(profile, solo, 'Ibis')).toBe(
      '<fontsize=12><b>Ibis</b></fontsize><fontsize=12> [SOLO]</fontsize>\n<fontsize=12>Edda Quill</fontsize>',
    );
  });

  it('顺序里没写到的段接在后面，它们带的换行也保留', () => {
    const profile = starter();
    const solo = SAMPLES.find((item) => item.id === 'criminal')!;
    for (const label of profile.shipLabels) Object.assign(label, { fontSize: null, bold: false });
    profile.shipLabels.find((label) => label.type === 'corporation')!.post = ']\n';
    profile.shipLabelOrder = ['ship type', null];
    setLineBreak(profile, false);
    profile.shipLabelOrder = ['ship type', null];
    expect(labelsInOrder(profile).map((label) => label.type)).toEqual([
      'ship type',
      null,
      'alliance',
      'corporation',
      'pilot name',
      'ship name',
    ]);
    expect(shipLabelMarkup(profile, solo, 'Ibis')).toBe('Ibis [SOLO]\nEdda Quill');
    // 移动之后写出完整的顺序
    moveLabel(profile, 4, 0);
    expect(profile.shipLabelOrder).toEqual([
      'pilot name',
      'ship type',
      null,
      'alliance',
      'corporation',
      'ship name',
    ]);
  });

  it('可以加上和去掉“换行”段，导出的写法和客户端一样', () => {
    const profile = starter();
    setLineBreak(profile, false);
    expect(serializeProfile(profile)).not.toContain('linebreak');
    setLineBreak(profile, true);
    setLineBreak(profile, true);
    expect(profile.shipLabelOrder.filter((type) => type === 'linebreak')).toHaveLength(1);
    const back = parseProfile(serializeProfile(profile));
    expect(back.shipLabelOrder.slice(-1)[0]).toBe('linebreak');
    const body = back.shipLabels.find((label) => label.type === 'linebreak')!.raw;
    expect(Object.fromEntries(body)).toMatchObject({ state: null, pre: null, post: null });
  });

  it('前后文字里的换行导出再读回来不变', () => {
    const profile = starter();
    const label = profile.shipLabels.find((item) => item.type === 'pilot name')!;
    Object.assign(label, { pre: '\n[', post: ']</b>\n\n x' });
    const back = parseProfile(serializeProfile(profile));
    expect(back.shipLabels.find((item) => item.type === 'pilot name')).toMatchObject({
      pre: '\n[',
      post: ']</b>\n\n x',
    });
  });

  it('色标和背景按配置里的开关决定要不要用在建筑和其他对象上', () => {
    const profile = starter();
    profile.userSettings = [];
    expect(
      (['ship', 'drone', 'structure', 'other'] as const).map((k) => takesMark(profile, k)),
    ).toEqual([true, true, true, false]);
    profile.userSettings = [
      ['applyOnlyToShips', true],
      ['applyToOtherObjects', true],
    ];
    expect(
      (['ship', 'drone', 'structure', 'other'] as const).map((k) => takesMark(profile, k)),
    ).toEqual([true, true, false, true]);
  });

  it('开了隐藏军团简称时，有联盟的驾驶员不显示军团', () => {
    const profile = starter();
    profile.userSettings = [['hideCorpTicker', true]];
    const byID = (id: string) => SAMPLES.find((item) => item.id === id)!;
    expect(shipLabelMarkup(profile, byID('war'), 'Rifter')).not.toContain('[WAR]');
    expect(shipLabelMarkup(profile, byID('criminal'), 'Ibis')).toContain('[SOLO]');
  });

  it('背景比色标暗，并且半透明', () => {
    expect(backgroundCss('#ff5900')).toBe('rgb(191 67 0 / 60%)');
  });

  it('会战场景每次都一样，对象多、编号不重复、都在画面里', () => {
    const battle = buildBattle();
    expect(battle).toEqual(buildBattle());
    expect(battle.length).toBeGreaterThan(200);
    expect(new Set(battle.map((item) => item.id)).size).toBe(battle.length);
    expect(battle.every((item) => item.x >= 0 && item.x <= 100 && item.distance > 0)).toBe(true);
  });

  it('只替换文字里指定的那个颜色，透明度不动', () => {
    const text = '<color=0xFFf39c12>a</color><color="0x80112233">b</color>';
    expect(markupColors(text)).toEqual(['#f39c12', '#112233']);
    expect(replaceMarkupColor(text, 1, '#abcdef')).toBe(
      '<color=0xFFf39c12>a</color><color="0x80abcdef">b</color>',
    );
  });

  it('颜色在小数和十六进制之间来回转换不变', () => {
    for (const hex of ['#ffffff', '#bf0000', '#123456']) expect(rgbToHex(hexToRgb(hex)!)).toBe(hex);
  });
});

describe('文件里没写全的外观设置按客户端默认补上', () => {
  it('启用了但没列进顺序的状态排在最后，仍然显示', () => {
    const profile = starter();
    profile.flagOrder = [12];
    profile.flagStates = [12, 50];
    expect(markOf(profile, 'flag', [50])?.state).toBe(50);
    expect(markOf(profile, 'flag', [50, 12])?.state).toBe(12);
  });
  it('没写是否闪烁时用默认值，写了就按写的', () => {
    const profile = starter();
    profile.blinks = { flag_51: false };
    expect(markOf(profile, 'flag', [50])?.blink).toBe(true);
    expect(markOf(profile, 'flag', [51])?.blink).toBe(false);
    expect(markOf(profile, 'flag', [12])?.blink).toBe(false);
  });
  it('认得紫色', () => {
    const profile = starter();
    profile.colors.flag_12 = 'purple';
    expect(markOf(profile, 'flag', [12])?.color).toBe('#9926e6');
  });
});

describe('游戏已移除的状态（有悬赏）', () => {
  it('不列出、不参与预览，但旧文件里的内容保留', () => {
    const profile = starter();
    profile.flagOrder = [20, 12, 11];
    profile.flagStates = [11, 12, 20];
    expect(priorityOf(profile, 'flag')).not.toContain(20);
    expect(markOf(profile, 'flag', [20])).toBeUndefined();
    setOrder(profile, 'flag', [11, 12]);
    expect(profile.flagOrder).toEqual([11, 12, 20]);
    expect(profile.flagStates).toContain(20);
  });
});
