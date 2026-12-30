import type { EveText } from './format';
import { LINK_COLORS } from './palette';

/** 一条链接：地址和显示的字 */
export interface EveLink {
  href: string;
  text: string;
}

/** 游戏内链接的类型就是地址冒号前的那一段；值是客户端给它上的颜色 */
const KINDS = {
  showinfo: LINK_COLORS.item,
  fitting: LINK_COLORS.item,
  killReport: LINK_COLORS.item,
  /** 没有见到实例，按同类的报告算（推断） */
  warReport: LINK_COLORS.item,
  skillPlan: LINK_COLORS.item,
  joinChannel: LINK_COLORS.channel,
  overviewPreset: LINK_COLORS.shared,
  sharedSetting: LINK_COLORS.shared,
  bookmarkFolder: LINK_COLORS.shared,
  helpPointer: LINK_COLORS.help,
  recruitmentAd: LINK_COLORS.ad,
  /** 推断 */
  hyperNet: LINK_COLORS.ad,
};
export type GameLinkKind = keyof typeof KINDS;
/** `other` 是不认识的类型，原样保留 */
export type LinkKind = GameLinkKind | 'web' | 'other';

const byScheme = new Map(
  (Object.keys(KINDS) as GameLinkKind[]).map((kind) => [kind.toLowerCase(), kind]),
);

export function linkKind(href: string): LinkKind {
  const scheme = /^\s*([a-z]+):/i.exec(href)?.[1]?.toLowerCase() ?? '';
  if (scheme === 'http' || scheme === 'https') return 'web';
  return byScheme.get(scheme) ?? 'other';
}

export function linkColor(href: string): string {
  const kind = linkKind(href);
  if (kind === 'web') return LINK_COLORS.url;
  return kind === 'other' ? LINK_COLORS.item : KINDS[kind];
}

/** 文字里的全部链接，按出现的先后；同一个地址只留第一条，地址一字不改 */
export function linksIn({ lines }: EveText): EveLink[] {
  const found: EveLink[] = [];
  let open: EveLink | undefined;
  lines.forEach(({ runs }, index) => {
    // 一条链接可以跨行
    if (index && open) open.text += ' ';
    for (const { href, text } of runs) {
      if (!href) open = undefined;
      else if (open?.href === href) open.text += text;
      else found.push((open = { href, text }));
    }
  });
  const unique = new Map<string, EveLink>();
  for (const { href, text } of found) {
    if (!unique.has(href)) unique.set(href, { href, text: text.trim().replace(/\s+/g, ' ') });
  }
  return [...unique.values()];
}
