/**
 * 游戏里带格式的文字（简介、MOTD、装配和建筑描述、邮件）：读入成一行行带格式的段，再写回去。
 *
 * - 读：照客户端的标签解析器（CCP 开源的 carbonengine/trinity，`Tr2LabelTextParser.cpp`，MIT）的规则，
 *   包括写错时怎么跳过；解码只认 `&amp;` `&lt;` `&gt;` `&nbsp;`。
 * - 写：照客户端保存后的写法，所以写出来的长度就是游戏计数器显示的长度。
 */

/** 数组的最后一项 */
export const lastOf = <T>(list: readonly T[]): T | undefined => list[list.length - 1];

export interface Style {
  /** 像素整数；不写表示没有指定，按默认字号 */
  size?: number;
  /** `#aarrggbb`，透明度在前；不写表示没有指定，按默认颜色 */
  color?: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  /** 链接地址，原样保留（不认识的类型也不改） */
  href?: string;
}

export interface Run extends Style {
  text: string;
}

/** 字号和颜色；写进 `<font>` 的就是这两样 */
export type Font = Pick<Style, 'size' | 'color'>;
export type FullFont = Required<Font>;

export interface Line {
  runs: Run[];
  /** 行尾换行的字号和颜色；不写时跟着这一行最后一段。空行的高度由它决定（推断） */
  end?: Font;
}

export interface EveText {
  lines: Line[];
  /**
   * 写这段文字的客户端的默认字号和颜色。开头那段的格式和它不同时，客户端会在最前面多存一段空的 `<font>`
   * （抽查 176 份公开介绍，没有例外），那一段也占字数。
   */
  base: FullFont;
}

export const DEFAULT_FONT: FullFont = { size: 15, color: '#bfffffff' };

/** 读入时去掉的格式：游戏保存时本来就不留 */
export type DroppedFormat = 'align' | 'letterspace' | 'hint' | 'uppercase' | 'tab';

export interface ParsedText {
  text: EveText;
  dropped: DroppedFormat[];
}

// ---------- 颜色 ----------

/** 颜色名：解析器自己不管颜色，客户端认哪些没有查到，这里按网页的标准色值 */
const NAMED: Record<string, string> = {
  white: 'ffffff',
  black: '000000',
  red: 'ff0000',
  green: '008000',
  blue: '0000ff',
  yellow: 'ffff00',
  orange: 'ffa500',
  purple: '800080',
  gray: '808080',
  grey: '808080',
  silver: 'c0c0c0',
  maroon: '800000',
  navy: '000080',
  olive: '808000',
  teal: '008080',
  lime: '00ff00',
  aqua: '00ffff',
  cyan: '00ffff',
  magenta: 'ff00ff',
  fuchsia: 'ff00ff',
};

/** 统一成小写 `#aarrggbb`；认 `#RRGGBB`、`#AARRGGBB`、`0xAARRGGBB`（可带 L）和颜色名 */
export function normalizeColor(value: string | undefined): string | undefined {
  const raw = (value ?? '').trim().toLowerCase();
  const named = Object.prototype.hasOwnProperty.call(NAMED, raw) ? NAMED[raw] : undefined;
  if (named) return `#ff${named}`;
  const hex = /^(?:#|0x)?([0-9a-f]{8}|[0-9a-f]{6})l?$/.exec(raw)?.[1];
  if (!hex) return undefined;
  return `#${hex.length === 6 ? 'ff' : ''}${hex}`;
}

// ---------- 读 ----------

const MAX_SIZE = 200;

const parseSize = (value: string | undefined): number | undefined => {
  const size = Math.round(Number.parseFloat(value ?? ''));
  return size > 0 && size <= MAX_SIZE ? size : undefined;
};

type Attributes = Record<string, string>;
const SPACE = /(?:[ \t]|&nbsp;)+/iy;

/**
 * 从 `at` 读属性，直到 `>`。`firstKey` 用于 `<color=…>` 这类标签名就是属性名的写法。
 * 写错时返回 `attrs: undefined`，位置停在下一个 `>` 后面，和客户端一样。
 */
function readAttributes(source: string, at: number, firstKey?: string) {
  const attrs: Attributes = {};
  let pos = at;
  let key = firstKey ?? '';
  const fail = () => {
    const close = source.indexOf('>', pos);
    return { attrs: undefined, pos: close < 0 ? source.length : close + 1 };
  };
  if (!key && source[pos] === '>') return { attrs, pos: pos + 1 };
  for (;;) {
    if (!key) {
      SPACE.lastIndex = pos;
      const space = SPACE.exec(source);
      if (!space) return fail();
      pos += space[0].length;
      const equals = source.indexOf('=', pos);
      const close = source.indexOf('>', pos);
      if (equals < 0 || (close >= 0 && close < equals)) return fail();
      key = source
        .slice(pos, equals)
        .replace(/&nbsp;/g, ' ')
        .split(/[ \t]/)
        .pop()!;
      pos = equals + 1;
    }
    const quote = source[pos];
    if (quote === '"' || quote === "'") {
      const end = source.indexOf(quote, pos + 1);
      if (end < 0) return fail();
      attrs[key.toLowerCase()] = source.slice(pos + 1, end);
      pos = end + 1;
    } else {
      const value = /^(?:(?!&nbsp;)[^ \t>])*/i.exec(source.slice(pos))![0];
      if (pos + value.length >= source.length) return fail();
      attrs[key.toLowerCase()] = value;
      pos += value.length;
    }
    key = '';
    if (source[pos] === '>') return { attrs, pos: pos + 1 };
  }
}

type Tag =
  | { kind: 'text'; text: string }
  | { kind: 'open'; name: string; attrs: Attributes }
  | { kind: 'close'; name: string };

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', nbsp: ' ' };
const decode = (text: string) =>
  text.replace(/&(amp|lt|gt|nbsp);/gi, (_, name: string) => ENTITIES[name.toLowerCase()]!);

/** 不带属性、必须写成 `<b>` 这样的标签 */
const BARE = /<(b|i|u|t|center|left|right|uppercase)>/iy;
const BREAK = /<br(?:[ \t]|&nbsp;)*\/?>/iy;
const KEYED = /<(color|fontsize|letterspace|hint|url)=|<url:/iy;
const WITH_ATTRIBUTES = /<(font|localized|a)/iy;
const CLOSE = /<\/(a|b|color|font|fontsize|hint|i|letterspace|localized|u|url|uppercase)>/iy;

const match = (pattern: RegExp, source: string, at: number) => {
  pattern.lastIndex = at;
  return pattern.exec(source);
};

function* tokenize(source: string): Generator<Tag> {
  let pos = 0;
  while (pos < source.length) {
    if (source[pos] !== '<') {
      const next = source.indexOf('<', pos);
      const end = next < 0 ? source.length : next;
      yield { kind: 'text', text: decode(source.slice(pos, end)) };
      pos = end;
      continue;
    }
    if (source[pos + 1] === '/') {
      const close = match(CLOSE, source, pos);
      if (close) {
        yield { kind: 'close', name: close[1]!.toLowerCase() };
        pos += close[0].length;
      } else {
        const end = source.indexOf('>', pos);
        pos = end < 0 ? source.length : end + 1;
      }
      continue;
    }
    const simple = match(BREAK, source, pos) ?? match(BARE, source, pos);
    if (simple) {
      yield { kind: 'open', name: simple[1]?.toLowerCase() ?? 'br', attrs: {} };
      pos += simple[0].length;
      continue;
    }
    const keyed = match(KEYED, source, pos);
    const plain = keyed ?? match(WITH_ATTRIBUTES, source, pos);
    pos += plain?.[0].length ?? 1;
    if (plain) {
      const name = plain[1]?.toLowerCase() ?? 'url';
      const read = readAttributes(source, pos, keyed ? name : undefined);
      pos = read.pos;
      if (read.attrs) {
        yield { kind: 'open', name, attrs: read.attrs };
        continue;
      }
    }
    // 不认识或写错的标签：跳到下一个 `>`；没有的话后面全部丢掉
    const end = source.indexOf('>', pos);
    pos = end < 0 ? source.length : end + 1;
  }
}

const DROPPED: Record<string, DroppedFormat> = {
  center: 'align',
  left: 'align',
  right: 'align',
  letterspace: 'letterspace',
  hint: 'hint',
  uppercase: 'uppercase',
  t: 'tab',
};

const sameFont = (a: Font, b: Font) => a.size === b.size && a.color === b.color;
export const sameStyle = (a: Style, b: Style) =>
  sameFont(a, b) &&
  !a.bold === !b.bold &&
  !a.italic === !b.italic &&
  !a.underline === !b.underline &&
  a.href === b.href;

/** 去掉没有值的键，比较和测试时干净 */
const clean = <T extends object>(value: T): T =>
  Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined && v !== false)) as T;

export const fontOf = ({ size, color }: Font): Font => clean({ size, color });

/** 开头空的 `<font>`；没有时取第一段的格式 */
const LEAD = /^(?:<loc>)?<font size="(\d+)" color="(#[0-9a-f]{8})">(<\/font>)?/;

export function parseEveText(source: string): ParsedText {
  const lead = LEAD.exec(source);
  const base = lead
    ? { size: parseSize(lead[1]) ?? DEFAULT_FONT.size, color: lead[2]! }
    : DEFAULT_FONT;
  const lines: Line[] = [{ runs: [] }];
  const dropped = new Set<DroppedFormat>();
  const depth = { b: 0, i: 0, u: 0 };
  // 颜色、字号、链接各记各的，交叉的标签也能读；关掉一种不影响别的
  const colors: (string | undefined)[] = [];
  const sizes: (number | undefined)[] = [];
  const links: (string | undefined)[] = [];
  const fonts: { size: boolean; color: boolean }[] = [];

  const font = (): Font => fontOf({ size: lastOf(sizes), color: lastOf(colors) });
  const add = (text: string) => {
    if (!text) return;
    const { runs } = lastOf(lines)!;
    const style: Style = clean({
      ...font(),
      bold: depth.b > 0,
      italic: depth.i > 0,
      underline: depth.u > 0,
      href: lastOf(links) || undefined,
    });
    const last = lastOf(runs);
    if (last && sameStyle(last, style)) last.text += text;
    else runs.push({ ...style, text });
  };
  const endLine = () => {
    const line = lastOf(lines)!;
    const last = lastOf(line.runs);
    if (!last || !sameFont(last, font())) line.end = font();
  };
  const breakLine = () => {
    endLine();
    lines.push({ runs: [] });
  };

  for (const tag of tokenize(source)) {
    if (tag.kind === 'text') {
      tag.text
        .replace(/\t/g, ' ')
        .split(/\r?\n/)
        .forEach((part, index) => {
          if (index) breakLine();
          add(part.replace(/\r/g, ''));
        });
      continue;
    }
    const { name } = tag;
    const drop = DROPPED[name];
    if (tag.kind === 'open') {
      if (drop) dropped.add(drop);
      else if (name === 'br') breakLine();
      else if (name === 'b' || name === 'i' || name === 'u') depth[name]++;
      else if (name === 'color') colors.push(normalizeColor(tag.attrs.color) ?? lastOf(colors));
      else if (name === 'fontsize') sizes.push(parseSize(tag.attrs.fontsize) ?? lastOf(sizes));
      else if (name === 'a') links.push(tag.attrs.href);
      else if (name === 'url') links.push(tag.attrs.url);
      else if (name === 'font') {
        const color = normalizeColor(tag.attrs.color);
        const size = parseSize(tag.attrs.size);
        if (color) colors.push(color);
        if (size) sizes.push(size);
        fonts.push({ color: !!color, size: !!size });
      }
    } else if (name === 'b' || name === 'i' || name === 'u') {
      depth[name] = Math.max(0, depth[name] - 1);
    } else if (name === 'color') colors.pop();
    else if (name === 'fontsize') sizes.pop();
    else if (name === 'a' || name === 'url') links.pop();
    else if (name === 'font') {
      const closed = fonts.pop();
      if (closed?.color) colors.pop();
      if (closed?.size) sizes.pop();
    }
  }
  // 停在空行时记下格式，接着打字沿用它；不会写出去
  if (!lastOf(lines)!.runs.length) endLine();
  for (const line of lines) if (line.end && !line.end.size && !line.end.color) delete line.end;
  return { text: { lines, base }, dropped: [...dropped] };
}

// ---------- 写 ----------

/** 没有任何格式：每个字都没有指定字号、颜色、粗斜体、下划线和链接 */
export const isUnformatted = ({ lines }: EveText): boolean =>
  lines.every(({ runs, end }) => !end && runs.every((run) => sameStyle(run, {})));

const escape = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** 地址里的引号会提前结束属性 */
const attribute = (value: string) => value.replace(/"/g, '%22');

export interface SerializeOptions {
  /** 没有指定颜色的字写成什么颜色；默认 `#bfffffff` */
  defaultColor?: string;
  /** 频道 MOTD：全文没有格式时不加标签，换行用真正的换行符 */
  plainWhenUnformatted?: boolean;
}

export function serializeEveText(text: EveText, options: SerializeOptions = {}): string {
  const { lines, base } = text;
  if (options.plainWhenUnformatted && isUnformatted(text)) {
    return lines.map(({ runs }) => escape(runs.map((run) => run.text).join(''))).join('\n');
  }
  const full = (font: Font): FullFont => ({
    size: font.size ?? DEFAULT_FONT.size,
    color: font.color ?? options.defaultColor ?? DEFAULT_FONT.color,
  });
  // 换行也占一个位置；粗斜体、下划线和链接只跟着字走，见 openTags / closeTags
  const atoms: { font: FullFont; run?: Run }[] = [];
  lines.forEach((line, index) => {
    for (const run of mergeRuns(line.runs, full)) atoms.push({ font: full(run), run });
    if (index < lines.length - 1) atoms.push({ font: full(line.end ?? lastOf(line.runs) ?? {}) });
  });
  if (!atoms.length) return '';

  let out = '';
  let font = base;
  const switchFont = (next: FullFont) => {
    if (out) out += '</font>';
    out += `<font size="${next.size}" color="${next.color}">`;
    font = next;
  };
  switchFont(sameFont(atoms[0]!.font, base) ? atoms[0]!.font : base);
  const texts = atoms.flatMap(({ run }) => run ?? []);
  let previous: Run | undefined;
  for (const atom of atoms) {
    if (!sameFont(atom.font, font)) switchFont(atom.font);
    if (!atom.run) {
      out += '<br>';
      continue;
    }
    const run = texts.shift()!;
    out += openTags(run, previous) + escape(run.text) + closeTags(run, texts[0]);
    previous = run;
  }
  return `${out}</font>`;
}

const FLAGS = [
  ['bold', 'b'],
  ['italic', 'i'],
  ['underline', 'u'],
] as const;

/**
 * 客户端边走边写：一种格式从开始的那个字写到结束的那个字，中间换行、换颜色都不断开，
 * 几种一起结束时按打开的顺序关（`<b><i>…</b></i>`），不管嵌套。
 */
const openTags = (run: Run, previous: Run | undefined): string => {
  const flags = FLAGS.filter(([key]) => run[key] && !previous?.[key]).map(([, tag]) => `<${tag}>`);
  const link = run.href && run.href !== previous?.href ? `<a href="${attribute(run.href)}">` : '';
  return flags.join('') + link;
};
const closeTags = (run: Run, next: Run | undefined): string => {
  const link = run.href && run.href !== next?.href ? '</a>' : '';
  const flags = FLAGS.filter(([key]) => run[key] && !next?.[key]).map(([, tag]) => `</${tag}>`);
  return link + flags.join('');
};

/** 写了默认值和没有写的，写出来一样，要并成一段 */
const mergeRuns = (runs: Run[], full: (font: Font) => FullFont): Run[] => {
  const out: Run[] = [];
  for (const run of runs) {
    if (!run.text) continue;
    const next = { ...run, ...full(run) };
    const last = lastOf(out);
    if (last && sameStyle(last, next)) last.text += next.text;
    else out.push(next);
  }
  return out;
};

// ---------- 字数 ----------

/**
 * 原文长度，一个字符算一个，`<br>` 算 4 个，和游戏计数器一致。
 * 基本平面以外的字符（表情）按 1 个算：游戏里算 1 还是 2 没有实例可查。
 */
export const markupLength = (markup: string): number => [...markup].length;

/** 看得见的字数：不含标签和换行 */
export const visibleLength = ({ lines }: EveText): number =>
  lines.reduce((sum, { runs }) => sum + runs.reduce((n, run) => n + [...run.text].length, 0), 0);
