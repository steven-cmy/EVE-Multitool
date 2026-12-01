/**
 * 资料片发布日期（UTC 日期），用于在市场走势图上画竖线。
 * 来源：Wikipedia「Expansions of Eve Online」，2025–2026 的几项另与官方公告核对
 * （eveonline.com 新闻：Catalyst 11 月 18 日、Cradle of War 6 月 9 日、Fractured Skies 11 月 10 日）。
 * ESI 的历史数据只有大约一年，所以这里只收近几年的。
 * 补丁：eveonline.com/news/t/patch-notes 列表页上帖子的发布日期（不是各服务器实际部署时间；
 * 资料片自带的 Expansion Notes 已按资料片发布日收录，不重复列出）。24.02 的中英文列表日期不一致
 * （en 2026-11-27，zh 2026-12-01），这里取 en。
 */
export interface GameRelease {
  /** YYYY-MM-DD */
  date: string;
  name: string;
  kind: 'expansion' | 'patch';
}

export const GAME_RELEASES: readonly GameRelease[] = [
  { date: '2024-06-11', name: 'Equinox', kind: 'expansion' },
  { date: '2024-11-12', name: 'Revenant', kind: 'expansion' },
  { date: '2025-05-27', name: 'Legion', kind: 'expansion' },
  { date: '2025-11-18', name: 'Catalyst', kind: 'expansion' },
  { date: '2026-06-09', name: 'Cradle of War', kind: 'expansion' },
  { date: '2026-11-10', name: 'Fractured Skies', kind: 'expansion' },
  { date: '2025-11-06', name: '23.01', kind: 'patch' },
  { date: '2026-06-05', name: '23.02', kind: 'patch' },
  { date: '2026-11-04', name: '24.01', kind: 'patch' },
  { date: '2026-11-27', name: '24.02', kind: 'patch' },
];

/** 把发布日期对到图上的日期序列：取第一个不早于发布日的数据日；超出范围的不画 */
export const releasesInRange = (
  dates: readonly string[],
  releases: readonly GameRelease[] = GAME_RELEASES,
  kinds: readonly GameRelease['kind'][] = ['expansion', 'patch'],
): { release: GameRelease; index: number }[] => {
  const first = dates[0];
  const last = dates[dates.length - 1];
  if (!first || !last) {
    return [];
  }
  const result: { release: GameRelease; index: number }[] = [];
  for (const release of releases) {
    if (!kinds.includes(release.kind) || release.date < first || release.date > last) {
      continue;
    }
    const index = dates.findIndex((date) => date >= release.date);
    if (index >= 0) {
      result.push({ release, index });
    }
  }
  return result;
};
