import { describe, expect, it } from 'vitest';
import { releasesInRange, type GameRelease } from '../releases';

const list: GameRelease[] = [
  { date: '2025-11-18', name: 'A', kind: 'expansion' },
  { date: '2026-06-09', name: 'B', kind: 'expansion' },
];

describe('releasesInRange', () => {
  it('maps to the first date not earlier than the release', () => {
    const dates = ['2026-06-08', '2026-06-10', '2026-06-11'];
    expect(releasesInRange(dates, list)).toEqual([{ release: list[1], index: 1 }]);
  });

  it('skips releases outside the range and handles empty input', () => {
    expect(releasesInRange(['2026-01-01', '2026-02-01'], list)).toEqual([]);
    expect(releasesInRange([], list)).toEqual([]);
  });
});

describe('releasesInRange kinds', () => {
  it('filters by kind', () => {
    const mixed: GameRelease[] = [
      { date: '2026-06-09', name: 'B', kind: 'expansion' },
      { date: '2026-06-10', name: 'P', kind: 'patch' },
    ];
    const dates = ['2026-06-01', '2026-06-20'];
    expect(releasesInRange(dates, mixed, ['patch']).map((r) => r.release.name)).toEqual(['P']);
  });
});
