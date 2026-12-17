import { describe, expect, it } from 'vitest';
import { comparisonSystems, cosine, MAX_CANDIDATES, similarPilots } from '../similarity';
import { kill } from './fixtures';

const ME = 1;
const JITA = 30000142;
const A = 31000001;
const B = 31000002;
const C = 31000003;

const at = (hour: number, day = 1) =>
  `2026-12-${String(day).padStart(2, '0')}T${String(hour).padStart(2, '0')}:00:00Z`;

/** 目标：A 星系 8 封、B 星系 4 封，都在 20 点 */
const target = [
  ...Array.from({ length: 8 }, (_, i) =>
    kill(i + 1, { attackers: [ME, 2], system: A, time: at(20, i + 1) }),
  ),
  ...Array.from({ length: 4 }, (_, i) =>
    kill(i + 20, { attackers: [ME], system: B, time: at(20, i + 1) }),
  ),
];

/** 某人在给定星系各出现一次 */
const seen = (pilot: number, systems: number[], hour: number, from: number) =>
  systems.map((system, i) =>
    kill(from + i, { attackers: [pilot], victim: 7000 + from + i, system, time: at(hour) }),
  );

describe('comparisonSystems', () => {
  it('取目标最常去的星系，不算贸易中心', () => {
    const trade = Array.from({ length: 20 }, (_, i) =>
      kill(100 + i, { attackers: [ME], system: JITA }),
    );
    expect(comparisonSystems([...target, ...trade])).toEqual([A, B]);
  });

  it('样本不足时不比', () => {
    expect(comparisonSystems(target.slice(0, 9))).toEqual([]);
  });
});

describe('similarPilots', () => {
  const run = (windows: ReturnType<typeof seen>) =>
    similarPilots(ME, target, [...target, ...windows], [A, B]);

  it('列出地点重合、从没同场的人，带依据', () => {
    const [found, ...rest] = run(seen(50, [A, A, B], 20, 200));
    expect(rest).toEqual([]);
    expect(found).toMatchObject({
      characterID: 50,
      appearances: 3,
      systems: [
        { id: A, count: 2 },
        { id: B, count: 1 },
      ],
      peakHours: [20],
    });
    expect(found!.overlap).toBeCloseTo(1);
    expect(found!.timeSimilarity).toBeCloseTo(1);
    expect(found!.score).toBeCloseTo(1);
  });

  it('和目标同场过的人（队友、对手）排除', () => {
    const windows = [
      ...seen(2, [A, A, B], 20, 200), // 队友
      ...seen(800, [A, A, B], 20, 300), // 目标打过的人
    ];
    expect(run(windows)).toEqual([]);
  });

  it('出现太少、只重合一个星系的不算', () => {
    const windows = [...seen(50, [A, B], 20, 200), ...seen(51, [A, A, A, C], 20, 300)];
    expect(run(windows)).toEqual([]);
  });

  it('时段越接近排得越前，最多 20 个', () => {
    const windows = [
      ...seen(50, [A, A, B], 8, 200),
      ...seen(51, [A, A, B], 20, 300),
      ...Array.from({ length: 30 }, (_, i) => seen(100 + i, [A, A, B], 8, 1000 + i * 3)).flat(),
    ];
    const found = run(windows);
    expect(found).toHaveLength(MAX_CANDIDATES);
    expect(found[0]!.characterID).toBe(51);
    expect(found[1]!.timeSimilarity).toBe(0);
  });
});

describe('cosine', () => {
  it('没有数据时是 0', () => {
    expect(cosine([0, 0], [1, 0])).toBe(0);
  });
});
