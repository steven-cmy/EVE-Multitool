/**
 * 资料片发布日期（UTC 日期），用于在市场走势图上画竖线。
 * 来源：Wikipedia「Expansions of Eve Online」，2025–2026 的几项另与官方公告核对
 * （eveonline.com 新闻：Catalyst 11 月 18 日、Cradle of War 6 月 9 日、Fractured Skies 11 月 10 日）。
 * ESI 的历史数据只有大约一年，所以这里只收近几年的。
 * 官方新闻：活动（in-game-events）、平衡改动（balance-changes）、优惠（offers）取自 eveonline.com/news/t/<分类> 列表页
 * 第一页（脚本外手工整理，运行时不抓取）；列表按时间倒序，所以第一页最旧一条之后的日期是完整的，更早的没收录：
 * 活动自 2026-05-01 起，优惠自 2026-09-22 起，平衡改动自 2025-09 起（该分类整页都在窗口内）。
 * 补丁：eveonline.com/news/t/patch-notes 列表页上帖子的发布日期（不是各服务器实际部署时间；
 * 资料片自带的 Expansion Notes 已按资料片发布日收录，不重复列出）。24.02 的中英文列表日期不一致
 * （en 2026-11-27，zh 2026-12-01），这里取 en。
 */
export const RELEASE_KINDS = ['expansion', 'patch', 'event', 'balance', 'offer'] as const;
export type ReleaseKind = (typeof RELEASE_KINDS)[number];

export interface GameRelease {
  /** YYYY-MM-DD */
  date: string;
  name: string;
  kind: ReleaseKind;
  /** 官方帖子链接 */
  url?: string;
}

export const GAME_RELEASES: readonly GameRelease[] = [
  { date: '2024-06-11', name: 'Equinox', kind: 'expansion' },
  { date: '2024-11-12', name: 'Revenant', kind: 'expansion' },
  { date: '2025-05-27', name: 'Legion', kind: 'expansion' },
  { date: '2025-11-18', name: 'Catalyst', kind: 'expansion', url: 'https://www.eveonline.com/news/view/catalyst-expansion-launches-18-november' },
  { date: '2026-06-09', name: 'Cradle of War', kind: 'expansion', url: 'https://www.eveonline.com/news/view/the-cradle-of-war-expansion-is-here' },
  { date: '2026-11-10', name: 'Fractured Skies', kind: 'expansion', url: 'https://www.eveonline.com/news/view/the-fractured-skies-expansion-is-here' },
  { date: '2025-11-06', name: '23.01', kind: 'patch', url: 'https://www.eveonline.com/news/view/patch-notes-version-23-01' },
  { date: '2026-06-05', name: '23.02', kind: 'patch', url: 'https://www.eveonline.com/news/view/patch-notes-version-23-02' },
  { date: '2026-11-04', name: '24.01', kind: 'patch', url: 'https://www.eveonline.com/news/view/patch-notes-version-24-01' },
  { date: '2026-11-27', name: '24.02', kind: 'patch', url: 'https://www.eveonline.com/news/view/patch-notes-version-24-02' },
  { date: '2026-10-27', name: 'Crimson Harvest Intensifies', kind: 'event', url: 'https://www.eveonline.com/news/view/crimson-harvest-intensifies-2026' },
  { date: '2026-10-12', name: 'Don\'t Miss the Biggest Rewards!', kind: 'event', url: 'https://www.eveonline.com/news/view/dont-miss-the-biggest-rewards-ch-2026' },
  { date: '2026-10-01', name: 'Crimson Harvest: Open the Bloodgates', kind: 'event', url: 'https://www.eveonline.com/news/view/crimson-harvest-open-the-bloodgates' },
  { date: '2026-09-18', name: 'GM Week Returns Once More', kind: 'event', url: 'https://www.eveonline.com/news/view/gm-week-returns-once-more' },
  { date: '2026-08-06', name: 'Operation Avalon: A United Response', kind: 'event', url: 'https://www.eveonline.com/news/view/operation-avalon-a-united-response' },
  { date: '2026-08-05', name: 'Amarr Foundation Day Gift and Special Offers', kind: 'event', url: 'https://www.eveonline.com/news/view/amarr-foundation-day-gift-and-special-offers' },
  { date: '2026-07-14', name: 'Announcing Alliance Tournament XXII', kind: 'event', url: 'https://www.eveonline.com/news/view/announcing-alliance-tournament-xxii' },
  { date: '2026-07-10', name: 'Liberation Day Gift and Special Offers', kind: 'event', url: 'https://www.eveonline.com/news/view/liberation-day-gift-and-special-offers' },
  { date: '2026-06-19', name: 'Gallente Federation Day Gift and Special Offers', kind: 'event', url: 'https://www.eveonline.com/news/view/gallente-federation-day-gift-and-special-offers' },
  { date: '2026-05-26', name: 'Capsuleer Day XXIII Intensifies', kind: 'event', url: 'https://www.eveonline.com/news/view/capsuleer-day-xxiii-intensifies' },
  { date: '2026-05-10', name: 'Claim Capsuleer Day\'s Biggest Rewards', kind: 'event', url: 'https://www.eveonline.com/news/view/claim-capsuleer-days-biggest-rewards' },
  { date: '2026-05-01', name: 'CAPSULEER DAY XXIII PACKS', kind: 'event', url: 'https://www.eveonline.com/news/view/capsuleer-day-xxiii-packs' },
  { date: '2026-09-15', name: 'Major Update: Force Projection Revamped', kind: 'balance', url: 'https://www.eveonline.com/news/view/major-update-force-projection-revamped' },
  { date: '2026-03-18', name: 'Catalyst Major Update', kind: 'balance', url: 'https://www.eveonline.com/news/view/catalyst-major-update' },
  { date: '2026-11-27', name: 'Black Friday Deals', kind: 'offer', url: 'https://www.eveonline.com/news/view/black-friday-deals' },
  { date: '2026-11-19', name: '25% Off Omega + Free Black Friday SKINs', kind: 'offer', url: 'https://www.eveonline.com/news/view/25-off-omega-free-black-friday-skins' },
  { date: '2026-11-11', name: 'Up to 25% Off Omega + Expansion Deals', kind: 'offer', url: 'https://www.eveonline.com/news/view/up-to-25-off-omega-expansion-deals' },
  { date: '2026-11-06', name: 'Omega and Free PLEX', kind: 'offer', url: 'https://www.eveonline.com/news/view/omega-and-free-plex' },
  { date: '2026-10-24', name: 'Crimson Harvest Sale in the NES', kind: 'offer', url: 'https://www.eveonline.com/news/view/crimson-harvest-sale-in-the-nes' },
  { date: '2026-10-24', name: 'Up to 25% Off PLEX + Free SKINs', kind: 'offer', url: 'https://www.eveonline.com/news/view/up-to-25-off-plex-free-skins' },
  { date: '2026-10-13', name: 'Totality Day Gift and Special Offers', kind: 'offer', url: 'https://www.eveonline.com/news/view/totality-day-gift-and-special-offers' },
  { date: '2026-09-26', name: 'Get Your SKINs in Space for Less PLEX', kind: 'offer', url: 'https://www.eveonline.com/news/view/get-your-skins-in-space-for-less-plex' },
  { date: '2026-09-22', name: 'Four Packs for Cradle of War', kind: 'offer', url: 'https://www.eveonline.com/news/view/four-packs-for-cradle-of-war' },
];

/** 把发布日期对到图上的日期序列：取第一个不早于发布日的数据日；超出范围的不画 */
export const releasesInRange = (
  dates: readonly string[],
  releases: readonly GameRelease[] = GAME_RELEASES,
  kinds: readonly ReleaseKind[] = RELEASE_KINDS,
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
