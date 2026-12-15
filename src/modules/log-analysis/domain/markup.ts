import type { LogActor } from './types';

const ENTITIES: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ' };

/**
 * 把游戏富文本压成纯文本：
 * - `<localized hint="English">本地名</localized>` 取 hint（英文名，便于直接对照物品库）；
 * - 喊话 `⌈<i>…</i>⌋` 保留 ⌈…⌋ 以便识别；
 * - 其余标签丢弃，空白折叠。
 */
export function toPlain(raw: string): string {
  // 部分行的 localized 标签没有闭合，本地名会一直延伸到下一个标签，把后面的语法词一并吞进去
  // （如 `…磁轨炮 II完全没有打中`）；这里把本地名换成 hint，并保留其后的语法词/分隔符。
  let s = raw.replace(/<localized\s+hint="([^"]*)"[^>]*>([^<]*)/g, (_m, hint: string, text: string) => {
    const cut = [text.indexOf('完全没有打中'), text.indexOf(' - ')].filter((i) => i >= 0);
    return hint + (cut.length ? text.slice(Math.min(...cut)) : '');
  });
  s = s.replace(/<\/localized>/g, '');
  s = s.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]*>/g, '');
  s = s.replace(/&(?:amp|lt|gt|quot|#39|nbsp);/g, (m) => ENTITIES[m] ?? m);
  return s.replace(/\s+/g, ' ').trim();
}

/** 取 combat 行里第一个颜色码（不含 0x，小写）。 */
export function firstColor(raw: string): string | undefined {
  const m = /<color=0x([0-9a-fA-F]{8})>/.exec(raw);
  return m ? m[1].toLowerCase() : undefined;
}

const stripBrackets = (s: string) => s.replace(/^\[|\]$/g, '');

/**
 * 解析名字标记（纯文本后）。已见的几种写法：
 *   `Name[TICK](Ship)`           旧版
 *   `Ship ↹`                     9 月后的新版，只有舰船
 *   `Ship │ [CORP] [ALLI] Pilot` 带军团/联盟标记
 *   `⌈喊话⌋`                     NPC 喊话
 *   其它：整串当作名字
 */
export function parseActor(plain: string): LogActor {
  const s = plain.trim();
  const speech = /^⌈(.*)⌋$/.exec(s);
  if (speech) return { name: speech[1].trim(), speech: true };

  const arrow = /^(.*?)\s*↹$/.exec(s);
  if (arrow) return { name: arrow[1].trim(), ship: arrow[1].trim() };

  const bar = /^(.*?)\s*│\s*(.*)$/.exec(s);
  if (bar) {
    const tags = [...bar[2].matchAll(/\[[^\]]*\]/g)].map((m) => stripBrackets(m[0]));
    const pilot = bar[2].replace(/\[[^\]]*\]/g, '').trim();
    const actor: LogActor = { name: pilot || bar[1].trim(), ship: bar[1].trim() };
    if (tags[0] !== undefined) actor.ticker = tags[0];
    if (tags[1] !== undefined) actor.alliance = tags[1];
    return actor;
  }

  const tick = /^(.+?)\[([^\]]*)\]\(([^)]*)\)$/.exec(s);
  if (tick) return { name: tick[1].trim(), ticker: tick[2], ship: tick[3] };
  // 国服的另一种写法：`玩家'标签'(船型)`
  const quoted = /^(.+?)'([^']*)'\(([^)]*)\)$/.exec(s);
  if (quoted) return { name: quoted[1].trim(), ticker: quoted[2], ship: quoted[3] };

  return { name: s };
}
