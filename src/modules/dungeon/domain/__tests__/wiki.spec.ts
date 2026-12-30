// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  pairVersions,
  shareGroups,
  variantsOf,
} from '../../../../../scripts/dungeon-wiki/match.mjs';
import { createNames, resolveNames } from '../../../../../scripts/dungeon-wiki/names.mjs';
import {
  readCount,
  readDrops,
  readLabel,
  readPage,
  readTrigger,
} from '../../../../../scripts/dungeon-wiki/parse.mjs';

describe('读 wiki 页面', () => {
  it('标题、波次、行、分隔行、掉落都读出来，认不出的写法记下来', () => {
    const { groups, problems } = readPage(`
== Room 2 ==
{{NPCTableHead|Wave 2 (30-40 km)}}
{{NPCTableRow|Frigate|2-3|[[Centii Butcher]]/Centii Savage|trigger=Killing the last spawns wave 3}}
{{NPCTableSeparator|Auto-aggro group}}
{{NPCTableRow|Elite Cruiser|4+|Centum Beast|drop=Always drops a key|odd=1}}
|}
`);
    expect(groups.map(({ path, caption, part }) => [path, caption, part])).toEqual([
      [['Room 2'], 'Wave 2 (30-40 km)', ''],
      [['Room 2'], 'Wave 2 (30-40 km)', 'Auto-aggro group'],
    ]);
    expect(groups[0]!.rows[0]).toMatchObject({
      size: 'frigate',
      name: 'Centii Butcher/Centii Savage',
      count: [2, 3],
      trigger: 'wave:3:last',
    });
    expect(groups[1]!.rows[0]).toMatchObject({
      size: 'cruiser',
      rank: 'elite',
      count: [4, null],
      drops: [{ said: 'Always drops a key', sure: true, task: true }],
    });
    expect(problems).toEqual([['parameter', 'odd=1']]);
  });

  it('标题里的房间、波次、距离', () => {
    expect(readLabel('Room 2 - Third wave (30-40 km)')).toMatchObject({
      room: 2,
      wave: 3,
      away: [30000, 40000],
    });
    expect(readLabel('Initial defenders')).toEqual({ wave: 0 });
    expect(readLabel('Reinforcements')).toEqual({ later: true });
    // 秒数和公里数不是第几波
    expect(readLabel('Reinforcement 10-20 Seconds after warp-in, 15km').wave).toBeUndefined();
  });

  it('数量、触发和掉落没写就是没有，不猜', () => {
    expect(['6', '2-3', '4+', '?', ''].map(readCount)).toEqual([
      [6, 6],
      [2, 3],
      [4, null],
      undefined,
      undefined,
    ]);
    expect(['no', 'yes', 'May escalate', 'Does not trigger'].map(readTrigger)).toEqual([
      undefined,
      'wave',
      'escalation',
      { said: 'Does not trigger' },
    ]);
    expect(readDrops('May drop a faction module')).toEqual([{ said: 'May drop a faction module' }]);
  });
});

describe('怪名', () => {
  const names = createNames([
    [1, 'Centii Butcher', 'Deadspace Sansha’s Nation Frigate'],
    [2, 'Centii Savage', 'Deadspace Sansha’s Nation Frigate'],
    [3, 'Pith Killer', 'Deadspace Guristas Battleship'],
    [4, 'Pith Killer', 'Deadspace Guristas Cruiser'],
    [5, 'Pith Killer', 'Asteroid Guristas Cruiser'],
  ]);
  it('“A/B/C”是几种之一，省略的前半截补上；找不到的留原文', () => {
    expect(resolveNames('Centii Butcher/Savage/Nobody', names, {})).toEqual({
      kinds: [[1], [2]],
      more: false,
      missed: ['Nobody'],
    });
  });
  it('同名的先按船级挑，挑不出就都留着', () => {
    expect(names.find('Pith Killer', { size: 'cruiser' })).toEqual([4]);
    expect(names.find('Pith Killer')).toEqual([3, 4]);
  });
});

describe('配对', () => {
  it('一间下面带势力名的小标题还是这一间，不当成另一份内容', () => {
    const { groups } = readPage(`=== Second pocket ===
{{NPCTableHead|Initial}}
{{NPCTableRow|Frigate|3|A}}
|}
==== Angel Drug Lab ====
{{NPCTableHead|Lab Defense Spawn}}
{{NPCTableRow|Frigate|3|B}}
|}`);
    const variants = variantsOf(groups, false);
    expect(variants).toHaveLength(1);
    expect(variants[0]!.rooms).toMatchObject([
      { title: 'Second pocket', groups: [{}, { sub: 'Angel Drug Lab' }] },
    ]);
  });

  const room = (sentries: number[], groups: number[] = [1]) => ({
    sentries,
    names: new Set<string>(),
    spots: [{ at: [0, 0, 0], groups, away: 30000 }],
    gates: 0,
  });
  const page = (sentry: string) =>
    readPage(`{{NPCTableHead|Initial}}
{{NPCTableRow|Frigate|2|Centii Butcher}}
{{NPCTableRow|Sentry|4|${sentry}}}
|}`).groups;

  it('同名的几个版本：炮台数对得上的那个才配，分不出来就都不配', () => {
    const versions = [
      { id: 10, rooms: [room([0, 4, 0], [1])] },
      { id: 11, rooms: [room([0, 0, 9], [2])] },
    ];
    expect([
      ...pairVersions(versions, variantsOf(page('Light Missile Battery'), true)).keys(),
    ]).toEqual([10]);
    const alike = [
      { id: 10, rooms: [room([0, 4, 0], [1])] },
      { id: 11, rooms: [room([0, 4, 0], [2])] },
    ];
    expect(pairVersions(alike, variantsOf(page('Light Missile Battery'), true)).size).toBe(0);
  });

  it('怪群编号：怪对得上的往外传；矛盾的两边都标未核对，不传', () => {
    const group = (...types: number[]): { rats: { types: number[] }[]; checked?: boolean } => ({
      rats: [{ types }],
    });
    const [a, b, c, d] = [group(1, 2), group(2), group(3), group(4)];
    const { shared, conflicts } = shareGroups(
      new Map([
        [
          70,
          [
            { dungeon: 1, group: a },
            { dungeon: 2, group: b },
          ],
        ],
        [
          71,
          [
            { dungeon: 1, group: c },
            { dungeon: 3, group: d },
          ],
        ],
      ]),
    );
    expect([...shared]).toEqual([[70, { dungeon: 1, group: a }]]);
    expect(conflicts).toEqual([[71, [1, 3]]]);
    expect([a!.checked, c!.checked, d!.checked]).toEqual([undefined, false, false]);
  });
});
