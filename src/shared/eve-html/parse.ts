/** EVE HTML（EVE 的 HTML-ish 标记）解析器：无 Vue 依赖，可复用于任意页面。 */

export type EveNode = EveText | EveElement;

export interface EveText {
  type: 'text';
  value: string;
}

export interface EveElement {
  type: 'element';
  tag: string;
  attrs: Record<string, string>;
  children: EveNode[];
}

const VOID_TAGS = new Set(['br', 't', 'left', 'right', 'center']);
const ENTITIES: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&nbsp;': ' ',
};

const decode = (text: string): string =>
  text.replace(/&(amp|lt|gt|nbsp);/gi, (match) => ENTITIES[match.toLowerCase()] ?? match);

const TAG = /<(\/)?([A-Za-z][A-Za-z0-9]*)([^>]*)>/g;
const ATTRIBUTE = /(?:\s|&nbsp;)*([A-Za-z][A-Za-z0-9]*)\s*=/gi;
const VALUE = /(?:"([^"]*)"|'([^']*)'|((?:(?!&nbsp;)[^\s>])*))/i;

const parseAttributes = (name: string, body: string): Record<string, string> => {
  const attrs: Record<string, string> = {};
  let position = 0;
  const trimmed = body.trim();
  if (trimmed.startsWith('=') || (name === 'url' && trimmed.startsWith(':'))) {
    const match = VALUE.exec(trimmed.slice(1));
    if (match) {
      attrs[name] = decode(match[1] ?? match[2] ?? match[3] ?? '');
      position = 1 + match.index + match[0].length;
    }
  }
  ATTRIBUTE.lastIndex = position;
  let attribute: RegExpExecArray | null;
  while ((attribute = ATTRIBUTE.exec(trimmed))) {
    const value = VALUE.exec(trimmed.slice(ATTRIBUTE.lastIndex));
    if (!value) {
      break;
    }
    attrs[attribute[1]!.toLowerCase()] = decode(value[1] ?? value[2] ?? value[3] ?? '');
    ATTRIBUTE.lastIndex = ATTRIBUTE.lastIndex + value.index + value[0].length;
  }
  return attrs;
};

export type EveToken =
  | { type: 'text'; value: string }
  | { type: 'open'; tag: string; attrs: Record<string, string>; void: boolean }
  | { type: 'close'; tag: string };

/** 按出现顺序拆成文字、开标签、闭标签；要嵌套结构用 parseEveHtml */
export const tokenizeEveHtml = (markup: string): EveToken[] => {
  const tokens: EveToken[] = [];
  let position = 0;
  TAG.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = TAG.exec(markup))) {
    if (match.index > position) {
      tokens.push({ type: 'text', value: decode(markup.slice(position, match.index)) });
    }
    const tag = match[2]!.toLowerCase();
    if (match[1]) {
      tokens.push({ type: 'close', tag });
    } else {
      tokens.push({
        type: 'open',
        tag,
        attrs: parseAttributes(tag, match[3] ?? ''),
        void: VOID_TAGS.has(tag) || /\/\s*$/.test(match[3] ?? ''),
      });
    }
    position = TAG.lastIndex;
  }
  if (position < markup.length) {
    tokens.push({ type: 'text', value: decode(markup.slice(position)) });
  }
  return tokens;
};

const build = (tokens: EveToken[]): EveNode[] => {
  const root: EveNode[] = [];
  const stack: { element: EveElement; parent: EveNode[] }[] = [];
  let current = root;

  for (const token of tokens) {
    if (token.type === 'text') {
      current.push({ type: 'text', value: token.value });
      continue;
    }
    if (token.type === 'open') {
      const element: EveElement = {
        type: 'element',
        tag: token.tag,
        attrs: token.attrs,
        children: [],
      };
      current.push(element);
      if (!token.void) {
        stack.push({ element, parent: current });
        current = element.children;
      }
      continue;
    }
    // 关闭 tag：找到最近的同名 open；交叉/孤立 close 都容忍
    for (let index = stack.length - 1; index >= 0; index--) {
      if (stack[index]!.element.tag === token.tag) {
        stack.length = index;
        current = index > 0 ? stack[index - 1]!.element.children : root;
        break;
      }
    }
  }
  return root;
};

export function parseEveHtml(markup: string | undefined | null): EveNode[] {
  if (!markup) {
    return [];
  }
  return build(tokenizeEveHtml(String(markup)));
}

/** EVE 颜色：0xAARRGGBB / #AARRGGBB / 末尾 L / 命名色 */
export function eveColorToCss(value: string | undefined): string | undefined {
  if (!value) {
    return undefined;
  }
  const raw = value.trim().replace(/L$/i, '');
  const named: Record<string, string> = {
    yellow: '#ffff00',
    white: '#ffffff',
  };
  if (named[raw.toLowerCase()]) {
    return named[raw.toLowerCase()];
  }
  const hex = raw.replace(/^0x/i, '').replace(/^#/, '');
  if (!/^[0-9a-f]{6,8}$/i.test(hex)) {
    return undefined;
  }
  const padded = hex.length === 6 ? `ff${hex}` : hex;
  const alpha = Number.parseInt(padded.slice(0, 2), 16) / 255;
  const r = padded.slice(2, 4);
  const g = padded.slice(4, 6);
  const b = padded.slice(6, 8);
  return `rgba(${Number.parseInt(r, 16)}, ${Number.parseInt(g, 16)}, ${Number.parseInt(b, 16)}, ${alpha.toFixed(3)})`;
}
