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
import { markupFor, useSpec, type MotdDefault, type UseId } from './uses';

/**
 * 省字数：只动看不出来的颜色。
 *
 * 客户端保存时会把文字重写成一段接一段、不嵌套的 `<font size color>`（抽查的公开介绍没有例外），
 * 所以嵌套、省略属性、缩短颜色都留不下来，能省的只有 `<font>` 的段数。空格和换行没有笔画，
 * 颜色跟着前后的字走，就不用单独成段。字号、粗体会改变空格的宽度和行高，斜体一并不动；
 * 带下划线或链接的空格看得见，也不动。
 */

interface Atom {
  line: number;
  /** 没有时是行尾的换行 */
  run?: Run;
  font: Font;
  /** 颜色看不出来，可以改 */
  free: boolean;
}

const sizeOf = ({ size }: Font) => size ?? DEFAULT_FONT.size;

function toAtoms(lines: Line[]): Atom[] {
  const atoms: Atom[] = [];
  lines.forEach(({ runs, end }, line) => {
    for (const run of runs) {
      for (const text of run.text.match(/\s+|\S+/g) ?? []) {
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

/** 看不出颜色的位置跟前面的字；中间字号变了、反正要换段的，从最后一次变的地方起跟后面的字 */
function recolor(text: EveText): EveText {
  const atoms = toAtoms(text.lines);
  const colors = atoms.map(({ font }) => font.color);
  for (let start = 0; start < atoms.length; start++) {
    if (!atoms[start]!.free) continue;
    let stop = start;
    while (atoms[stop]?.free) stop++;
    const before = atoms[start - 1]?.font ?? text.base;
    const after = atoms[stop]?.font;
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

/** 压缩后的文字和省下的字符数；省不了时原样返回 */
export function minifyText(
  text: EveText,
  use: UseId,
  motdDefault: MotdDefault = 'white',
): { text: EveText; saved: number } {
  const same = { text, saved: 0 };
  const next = recolor(text);
  // MOTD 全文没有格式时会变成粉色，不能把仅有的格式省掉
  if (useSpec(use).motd && isUnformatted(next) !== isUnformatted(text)) return same;
  const length = (value: EveText) => markupLength(markupFor(value, use, motdDefault));
  const saved = length(text) - length(next);
  return saved > 0 ? { text: next, saved } : same;
}
