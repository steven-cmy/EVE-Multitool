/**
 * 资料片发布日期（UTC 日期），用于在市场走势图上画竖线。
 * 来源：Wikipedia「Expansions of Eve Online」，2025–2026 的几项另与官方公告核对
 * （eveonline.com 新闻：Catalyst 11 月 18 日、Cradle of War 6 月 9 日、Fractured Skies 11 月 10 日）。
 * ESI 的历史数据只有大约一年，所以这里只收近几年的；补丁没有可靠的完整来源，暂不收录。
 */
export interface GameRelease {
  /** YYYY-MM-DD */
  date: string;
  name: string;
  kind: 'expansion';
}

export const GAME_RELEASES: readonly GameRelease[] = [
  { date: '2024-06-11', name: 'Equinox', kind: 'expansion' },
  { date: '2024-11-12', name: 'Revenant', kind: 'expansion' },
  { date: '2025-05-27', name: 'Legion', kind: 'expansion' },
  { date: '2025-11-18', name: 'Catalyst', kind: 'expansion' },
  { date: '2026-06-09', name: 'Cradle of War', kind: 'expansion' },
  { date: '2026-11-10', name: 'Fractured Skies', kind: 'expansion' },
];

/** 把发布日期对到图上的日期序列：取第一个不早于发布日的数据日；超出范围的不画 */
export const releasesInRange = (
  dates: readonly string[],
  releases: readonly GameRelease[] = GAME_RELEASES,
): { release: GameRelease; index: number }[] => {
  const first = dates[0];
  const last = dates[dates.length - 1];
  if (!first || !last) {
    return [];
  }
  const result: { release: GameRelease; index: number }[] = [];
  for (const release of releases) {
    if (release.date < first || release.date > last) {
      continue;
    }
    const index = dates.findIndex((date) => date >= release.date);
    if (index >= 0) {
      result.push({ release, index });
    }
  }
  return result;
};
