import type { EntityKind } from './stats';

/**
 * 角色和军团的简介是游戏内富文本：`<font>`、`<br>`、`<b>`、`<i>`、`<u>`、
 * `<a href="showinfo:类型ID//实体ID">`、`<a href="http...">`，有时整段还包在 Python 风格的 `u'...'` 里。
 * 这里把它解析成安全的节点：只保留换行、粗斜下划线和链接，其余标签和全部属性（含字体颜色大小）一律丢弃，
 * 页面用节点渲染，不把原文塞进 `v-html`。
 */

export interface BioStyle {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  /** 字体颜色，只接受 #RRGGBB（游戏里的 #AARRGGBB 去掉透明度） */
  color?: string;
}

export type BioNode =
  | { type: 'br' }
  | ({ type: 'text'; text: string } & BioStyle)
  | ({ type: 'intel'; entity: EntityKind; id: number; text: string } & BioStyle)
  | ({ type: 'external'; href: string; text: string } & BioStyle);

/** 角色类型 ID（各种族各血统），军团和联盟各一个 */
const CHARACTER_TYPES = new Set([1373, 1374, 1375, 1376, 1377, 1378, 1379, 1380, 1381, 1382, 1383, 1384, 1385, 1386]);
const CORPORATION_TYPE = 2;
const ALLIANCE_TYPE = 16159;

const MAX_BREAKS = 2;
const DROP_WITH_CONTENT = new Set(['script', 'style', 'iframe', 'object', 'embed', 'template']);

const NAMED: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

const decode = (text: string): string =>
  text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, body: string) => {
    if (body[0] === '#') {
      const code = body[1]!.toLowerCase() === 'x' ? parseInt(body.slice(2), 16) : Number(body.slice(1));
      return Number.isInteger(code) && code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff)
        ? String.fromCodePoint(code)
        : '';
    }
    return NAMED[body.toLowerCase()] ?? whole;
  });

/** Python 2 字符串字面量（`u'...'`）里的转义 */
function unwrapPython(raw: string): string {
  const match = /^\s*[uU]?(['"])([\s\S]*)\1\s*$/.exec(raw);
  if (!match || !/^\s*[uU]['"]/.test(raw)) return raw;
  return match[2]!.replace(/\\(x[0-9a-fA-F]{2}|u[0-9a-fA-F]{4}|[\s\S])/g, (_, code: string) => {
    if (code[0] === 'x' && code.length === 3) return String.fromCharCode(parseInt(code.slice(1), 16));
    if (code[0] === 'u' && code.length === 5) return String.fromCharCode(parseInt(code.slice(1), 16));
    if (code === 'n') return '\n';
    if (code === 'r') return '';
    if (code === 't') return '\t';
    return code;
  });
}

/** 只认 #RRGGBB 和 #AARRGGBB，其余一律不要，免得把任意样式带进页面 */
export function fontColor(value: string | undefined): string | undefined {
  const match = /^#(?:[0-9a-f]{2})?([0-9a-f]{6})$/i.exec(value ?? '');
  return match ? `#${match[1]!.toLowerCase()}` : undefined;
}

const attribute = (attrs: string, name: string): string | undefined => {
  const match = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(attrs);
  const value = match?.[1] ?? match?.[2] ?? match?.[3];
  return value === undefined ? undefined : decode(value).trim();
};

type Target =
  | { type: 'intel'; entity: EntityKind; id: number }
  | { type: 'external'; href: string };

/** 只认情报页能打开的 showinfo 和 http(s) 链接；其余（javascript:、data:、别的 showinfo）返回 undefined */
export function linkTarget(href: string | undefined): Target | undefined {
  if (!href) return undefined;
  const info = /^showinfo:(\d+)\/\/(\d+)$/i.exec(href);
  if (info) {
    const type = Number(info[1]);
    const id = Number(info[2]);
    if (!Number.isSafeInteger(id) || id <= 0) return undefined;
    if (CHARACTER_TYPES.has(type)) return { type: 'intel', entity: 'character', id };
    if (type === CORPORATION_TYPE) return { type: 'intel', entity: 'corporation', id };
    if (type === ALLIANCE_TYPE) return { type: 'intel', entity: 'alliance', id };
    return undefined;
  }
  if (!/^https?:\/\//i.test(href)) return undefined;
  try {
    const url = new URL(href);
    return url.protocol === 'http:' || url.protocol === 'https:' ? { type: 'external', href: url.href } : undefined;
  } catch {
    return undefined;
  }
}

export function parseBio(raw: string | undefined): BioNode[] {
  if (!raw) return [];
  const source = unwrapPython(raw);
  const nodes: BioNode[] = [];
  const style = { b: 0, i: 0, u: 0 };
  const colors: (string | undefined)[] = [];
  let link: { target: Target; text: string } | undefined;
  let skipUntil: string | undefined;

  const flags = (): BioStyle => ({
    ...(style.b > 0 ? { bold: true } : {}),
    ...(style.i > 0 ? { italic: true } : {}),
    ...(style.u > 0 ? { underline: true } : {}),
    ...(colors[colors.length - 1] ? { color: colors[colors.length - 1] } : {}),
  });
  const lineBreak = () => {
    let run = 0;
    for (let i = nodes.length - 1; i >= 0 && nodes[i]!.type === 'br'; i--) run++;
    if (nodes.length && run < MAX_BREAKS) nodes.push({ type: 'br' });
  };
  const addText = (text: string) => {
    if (!text) return;
    if (link) {
      link.text += text.replace(/\s*\n\s*/g, ' ');
      return;
    }
    const lines = text.split(/\r?\n/);
    lines.forEach((line, index) => {
      if (index > 0) lineBreak();
      if (line) nodes.push({ type: 'text', text: line, ...flags() });
    });
  };
  const closeLink = () => {
    if (!link) return;
    const text = link.text.trim() || (link.target.type === 'external' ? link.target.href : '');
    if (text) nodes.push({ ...link.target, text, ...flags() } as BioNode);
    link = undefined;
  };

  const tag = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)((?:"[^"]*"?|'[^']*'?|[^'">])*)>?/g;
  let last = 0;
  for (let match = tag.exec(source); match; match = tag.exec(source)) {
    if (!skipUntil) addText(decode(source.slice(last, match.index)));
    last = tag.lastIndex;
    const closing = match[1] === '/';
    const name = match[2]!.toLowerCase();
    if (skipUntil) {
      if (closing && name === skipUntil) skipUntil = undefined;
      continue;
    }
    if (!closing && DROP_WITH_CONTENT.has(name)) {
      skipUntil = name;
      continue;
    }
    switch (name) {
      case 'br':
        if (link) addText(' ');
        else lineBreak();
        break;
      case 'b':
      case 'strong':
        style.b = Math.max(0, style.b + (closing ? -1 : 1));
        break;
      case 'i':
      case 'em':
        style.i = Math.max(0, style.i + (closing ? -1 : 1));
        break;
      case 'u':
        style.u = Math.max(0, style.u + (closing ? -1 : 1));
        break;
      case 'font':
        if (closing) colors.pop();
        else colors.push(fontColor(attribute(match[3] ?? '', 'color')));
        break;
      case 'a':
        if (closing) closeLink();
        else {
          closeLink();
          const target = linkTarget(attribute(match[3] ?? '', 'href'));
          if (target) link = { target, text: '' };
        }
        break;
      default:
        break;
    }
  }
  if (!skipUntil) addText(decode(source.slice(last).replace(/<[^>]*$/, '')));
  closeLink();
  while (nodes.length && nodes[nodes.length - 1]!.type === 'br') nodes.pop();
  return nodes;
}
