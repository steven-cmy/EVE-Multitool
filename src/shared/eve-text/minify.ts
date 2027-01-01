import {
  DEFAULT_FONT,
  isUnformatted,
  lastOf,
  markupLength,
  sameStyle,
  type EveText,
  type Font,
  type Line,
  type Run,
} from './format';
import { defaultColorFor, markupFor, useSpec, type MotdDefault, type UseId } from './uses';

/**
 * 省字数：只动看不出来的格式。
 *
 * 先去掉看不出来的格式，减少标签的个数：
 * - 空格和换行没有笔画，颜色跟着前后的字走，就不用单独成段。带下划线或链接的空格看得见，不动；
 * - 中日韩文字、制表线和链接加不加粗画出来一样（依据游戏截图，预览也这样画），粗体跟着前面走。
 *   这些字 EVE Sans 里没有，用的是只有一种粗细的字体。别处的空格加粗会变宽，不动；
 * - 行尾的空格不显示，去掉；
 * - 开头空的 `<font>` 里没有字，去掉。
 * 字号会改变空格的宽度和行高，斜体看得出来，都不动。
 *
 * 再用嵌套的 `<font>`（`UseSpec.nested`）：客户端保存后会改写成一段接一段、不嵌套的写法，
 * 但频道 MOTD 的上限在提交时按原文检查，改写后变长不受影响。实测改写前后每个字的字号、颜色、
 * 粗体和链接都一致。别的用途没有试过。网址里的 %XX 不能换成汉字：客户端会把那个链接改成红色。
 */

interface Atom {
  line: number;
  /** 没有时是行尾的换行 */
  run?: Run;
  font: Font;
  /** 颜色看不出来，可以改 */
  free: boolean;
}

/** 空格、只有一种粗细的字、其他字 */
const PLAIN =
  '\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\p{Script=Hangul}\\u3001-\\u303f\\uff01-\\uffef\\u2500-\\u257f';
const PIECES = new RegExp(`\\s+|[${PLAIN}]+|[^\\s${PLAIN}]+`, 'gu');
const ONE_WEIGHT = new RegExp(`^[${PLAIN}]+$`, 'u');

const sizeOf = ({ size }: Font) => size ?? DEFAULT_FONT.size;

/** 去掉行尾看不见的空格；整行都是空格、或者空格的字号撑高了这一行时不动 */
function trimEnd(runs: Run[]): Run[] {
  const seen = runs.filter(({ text }) => text.trim());
  const tallest = Math.max(0, ...seen.map(sizeOf));
  const out = [...runs];
  while (seen.length && out.length) {
    const last = out.pop()!;
    const text = last.text.trimEnd();
    const hidden = !last.underline && !last.href && sizeOf(last) <= tallest;
    if (text || !hidden) {
      out.push(hidden ? { ...last, text } : last);
      break;
    }
  }
  return out;
}

function toAtoms(lines: Line[]): Atom[] {
  const atoms: Atom[] = [];
  lines.forEach(({ runs, end }, line) => {
    for (const run of trimEnd(runs)) {
      for (const text of run.text.match(PIECES) ?? []) {
        const free = !run.underline && !run.href && !text.trim();
        atoms.push({ line, run: { ...run, text }, font: run, free });
      }
    }
    if (line < lines.length - 1) {
      atoms.push({ line, font: end ?? lastOf(runs) ?? {}, free: true });
    }
  });
  return atoms;
}

const withColor = <T extends Font>(font: T, color: string | undefined): T => {
  const next = { ...font };
  if (color) next.color = color;
  else delete next.color;
  return next;
};

/** 看不出粗细的字跟前面的字 */
function spreadBold(atoms: Atom[]) {
  let bold = false;
  for (const atom of atoms) {
    const { run } = atom;
    if (!run) continue;
    if (run.href || ONE_WEIGHT.test(run.text)) atom.run = { ...run, bold };
    else bold = !!run.bold;
  }
}

/**
 * 看不出颜色的位置跟前面的字；中间字号变了、反正要换段的，从最后一次变的地方起跟后面的字。
 * 开头的跟后面第一个字。
 */
function simplify(text: EveText): EveText {
  const atoms = toAtoms(text.lines);
  spreadBold(atoms);
  const colors = atoms.map(({ font }) => font.color);
  for (let start = 0; start < atoms.length; start++) {
    if (!atoms[start]!.free) continue;
    let stop = start;
    while (atoms[stop]?.free) stop++;
    const after = atoms[stop]?.font;
    const before = atoms[start - 1]?.font ?? after ?? atoms[start]!.font;
    let turn = stop;
    if (after) {
      const sizes = [before, ...atoms.slice(start, stop + 1).map(({ font }) => font)].map(sizeOf);
      for (let i = sizes.length - 1; i > 0; i--) {
        if (sizes[i] === sizes[i - 1]) continue;
        turn = start + i - 1;
        break;
      }
    }
    for (let i = start; i < stop; i++) colors[i] = i < turn ? before.color : after!.color;
    start = stop;
  }

  const lines: Line[] = text.lines.map(() => ({ runs: [] }));
  atoms.forEach(({ line, run, font }, index) => {
    const { runs } = lines[line]!;
    const last = lastOf(runs);
    if (!run) {
      const end = withColor<Font>(font.size ? { size: font.size } : {}, colors[index]);
      const follows = last ? last.size === end.size && last.color === end.color : false;
      // 空的 `end` 读回来会当成没有写，所以写明字号
      if (!follows) lines[line]!.end = end.size || end.color ? end : { size: DEFAULT_FONT.size };
      return;
    }
    const next = withColor(run, colors[index]);
    if (last && sameStyle(last, next)) last.text += next.text;
    else runs.push(next);
  });
  // 最后一行的行尾不写出去，只是编辑时接着打字的格式
  const end = lastOf(text.lines)?.end;
  if (end) lastOf(lines)!.end = end;
  return { ...text, lines };
}

/** 第一段写出来的字号和颜色：和它一样时不写开头空的 `<font>` */
const firstFont = (text: EveText, use: UseId, motdDefault: MotdDefault): EveText['base'] => {
  const [line] = text.lines;
  const font = line?.runs[0] ?? line?.end ?? {};
  return {
    size: sizeOf(font),
    color: font.color ?? defaultColorFor(use, motdDefault),
  };
};

const SEGMENT = /<font size="(\d+)" color="(#[0-9a-f]{8})">(.*?)<\/font>/gs;

interface Segment {
  size: string;
  color: string;
  body: string;
}
const openFont = ({ size, color }: Omit<Segment, 'body'>) =>
  `<font size="${size}" color="${color}">`;
const inner = (color: string, body: string) => `<font color="${color}">${body}</font>`;

/**
 * 字号相同的几段放进同一个 `<font>`，颜色不同的在里面另写颜色。逐段往后算：到这一段为止、
 * 外层是某种颜色时最短多长，这一段要么留在原来的外层里，要么另开一个。
 */
function nest(flat: string): string {
  const segments: Segment[] = [...flat.matchAll(SEGMENT)].map(([, size, color, body]) => ({
    size: size!,
    color: color!,
    body: body!,
  }));
  // 有字不在标签里就不动
  const covered = segments.reduce((sum, s) => sum + `${openFont(s)}${s.body}</font>`.length, 0);
  if (!segments.length || covered !== flat.length) return flat;
  interface Step {
    cost: number;
    /** 外层从这一段开始 */
    opened: boolean;
  }
  const steps: Map<string, Step>[] = [];
  /** 到每一段为止最短时的外层颜色 */
  const best: string[] = [];
  const INNER = inner('#00000000', '').length;
  for (let start = 0; start < segments.length;) {
    const { size } = segments[start]!;
    let stop = start;
    while (segments[stop]?.size === size) stop++;
    const colors = new Set(segments.slice(start, stop).map(({ color }) => color));
    const outer = openFont({ size, color: '#00000000' }).length + '</font>'.length;
    for (let i = start; i < stop; i++) {
      const before = i ? steps[i - 1]!.get(best[i - 1]!)!.cost : 0;
      const step = new Map<string, Step>();
      let least = Infinity;
      for (const color of colors) {
        const stay = i > start ? steps[i - 1]!.get(color)!.cost : Infinity;
        const opened = before + outer < stay;
        const cost = (opened ? before + outer : stay) + (segments[i]!.color === color ? 0 : INNER);
        step.set(color, { cost, opened });
        if (cost < least) {
          least = cost;
          best[i] = color;
        }
      }
      steps.push(step);
    }
    start = stop;
  }

  const parts: string[] = [];
  let color = lastOf(best)!;
  let closing = true;
  for (let i = segments.length - 1; i >= 0; i--) {
    const { size, color: own, body } = segments[i]!;
    const { opened } = steps[i]!.get(color)!;
    if (closing) parts.push('</font>');
    parts.push(own === color ? body : inner(own, body));
    if (opened) parts.push(openFont({ size, color }));
    if (opened && i) color = best[i - 1]!;
    closing = opened;
  }
  return parts.reverse().join('');
}

/** 压缩后的原文；省不了时和 `markupFor` 一样 */
export function minifyMarkup(
  text: EveText,
  use: UseId,
  motdDefault: MotdDefault = 'white',
): string {
  const plain = markupFor(text, use, motdDefault);
  const { motd, nested } = useSpec(use);
  const next = simplify(text);
  next.base = firstFont(next, use, motdDefault);
  // MOTD 全文没有格式时会变成粉色，不能把仅有的格式省掉
  const keeps = !motd || isUnformatted(next) === isUnformatted(text);
  const flat = keeps ? markupFor(next, use, motdDefault) : plain;
  const short = nested ? nest(flat) : flat;
  return markupLength(short) < markupLength(plain) ? short : plain;
}

/** 复制或写进游戏的原文，按用户选的压不压缩 */
export const outputFor = (
  text: EveText,
  use: UseId,
  motdDefault: MotdDefault,
  short: boolean,
): string => (short ? minifyMarkup : markupFor)(text, use, motdDefault);
