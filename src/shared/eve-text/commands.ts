import { Fragment, Slice, type Mark, type Node, type ResolvedPos } from 'prosemirror-model';
import { Selection, TextSelection, type Command, type EditorState, type Transaction } from 'prosemirror-state';
import {
  FLAGS,
  endFont,
  lineRuns,
  marksOf,
  runNodes,
  schema,
  styleOf,
  lineNode,
  toDocument,
  type Flag,
} from './document';
import { lastOf, type EveText, type Font, type Line, type Run, type Style } from './format';

/** 编辑动作。每个函数只算出要做的改动，由调用方派发 */

/** 选中了哪几行；`start`、`end` 是行内文字的起止位置 */
interface LineAt {
  node: Node;
  pos: number;
  start: number;
  end: number;
}
export const linesAt = (doc: Node, from: number, to: number): LineAt[] => {
  const lines: LineAt[] = [];
  doc.nodesBetween(from, to, (node, pos) => {
    lines.push({ node, pos, start: pos + 1, end: pos + 1 + node.content.size });
    return false;
  });
  return lines;
};

/** 接着打字会用的格式；空行里沿用这一行换行的格式 */
export const typingMarks = (state: EditorState, $pos: ResolvedPos = state.selection.$from) => {
  if (state.storedMarks) return state.storedMarks;
  const line = $pos.parent;
  if (line.type === schema.nodes.line && !line.content.size) return marksOf(line.attrs.end ?? {});
  return $pos.marks();
};

export interface CurrentStyle {
  /** 选中的字格式不一致时没有值，`mixed` 里标出 */
  style: Style;
  mixed: { size: boolean; color: boolean };
}

export function currentStyle(state: EditorState): CurrentStyle {
  const { from, to, empty } = state.selection;
  const styles: Style[] = [];
  if (!empty) {
    for (const line of linesAt(state.doc, from, to)) {
      const runs = lineRuns(
        line.node,
        Math.max(0, from - line.start),
        Math.min(line.end, to) - line.start,
      );
      styles.push(...(line.node.content.size ? runs : [(line.node.attrs.end ?? {}) as Style]));
    }
  }
  if (!styles.length) styles.push(styleOf(typingMarks(state)));
  const first = styles[0]!;
  const all = (key: keyof Style) => styles.every((style) => style[key] === first[key]);
  const style: Style = {};
  if (all('size')) style.size = first.size;
  if (all('color')) style.color = first.color;
  if (all('href')) style.href = first.href;
  for (const flag of FLAGS) style[flag] = styles.every((s) => s[flag]);
  return { style, mixed: { size: !all('size'), color: !all('color') } };
}

/** 改字号、颜色：选中的换行跟着改；没有选中时管接下来打的字。值为 null 表示清掉 */
export function setFont(state: EditorState, font: { size?: number | null; color?: string | null }) {
  const { from, to, empty } = state.selection;
  const keys = (['size', 'color'] as const).filter((key) => font[key] !== undefined);
  const merge = (end: Font | null): Font | null => {
    const next: Font = { ...end };
    if (font.size !== undefined) next.size = font.size ?? undefined;
    if (font.color !== undefined) next.color = font.color ?? undefined;
    return endFont(marksOf(next));
  };
  const { tr } = state;
  if (empty) {
    let marks: readonly Mark[] = typingMarks(state);
    for (const key of keys) {
      const type = schema.marks[key];
      const value = font[key];
      marks = value ? type.create({ value }).addToSet(marks) : type.removeFromSet(marks);
    }
    const line = state.selection.$from.parent;
    if (!line.content.size) tr.setNodeAttribute(from - 1, 'end', merge(line.attrs.end));
    return tr.setStoredMarks(marks);
  }
  for (const key of keys) {
    const type = schema.marks[key];
    const value = font[key];
    if (value) tr.addMark(from, to, type.create({ value }));
    else tr.removeMark(from, to, type);
  }
  for (const line of linesAt(state.doc, from, to)) {
    if (to < line.end) continue;
    // 有字的行，换行跟着最后一个字；空行直接改
    if (line.node.content.size) {
      if (line.node.attrs.end) tr.setNodeAttribute(line.pos, 'end', null);
    } else tr.setNodeAttribute(line.pos, 'end', merge(line.node.attrs.end));
  }
  return tr;
}

export function toggleFlag(state: EditorState, flag: Flag) {
  const { from, to, empty } = state.selection;
  const type = schema.marks[flag];
  const on = !!currentStyle(state).style[flag];
  if (empty) {
    const marks = typingMarks(state);
    return state.tr.setStoredMarks(on ? type.removeFromSet(marks) : type.create().addToSet(marks));
  }
  return on ? state.tr.removeMark(from, to, type) : state.tr.addMark(from, to, type.create());
}

/** 清除格式：链接留着，它有自己的移除按钮 */
export function clearFormat(state: EditorState) {
  const { from, to, empty } = state.selection;
  if (empty) return setFont(state, { size: null, color: null }).setStoredMarks([]);
  const tr = setFont(state, { size: null, color: null });
  for (const flag of FLAGS) tr.removeMark(from, to, schema.marks[flag]);
  return tr;
}

/** 光标所在的整条链接，或者选中的范围 */
export function linkRange(state: EditorState): { from: number; to: number; href?: string } {
  const { from, to, empty, $from } = state.selection;
  const type = schema.marks.link;
  if (!empty) return { from, to, href: currentStyle(state).style.href };
  const mark = type.isInSet($from.marks()) ?? type.isInSet($from.nodeAfter?.marks ?? []);
  if (!mark) return { from, to };
  const start = $from.start();
  const range = { from, to };
  $from.parent.forEach((node, offset) => {
    if (!mark.isInSet(node.marks)) return;
    const [a, b] = [start + offset, start + offset + node.nodeSize];
    if (a <= range.from) range.from = Math.min(range.from, a);
    if (b >= range.to && a <= range.to) range.to = b;
  });
  return { ...range, href: mark.attrs.href };
}

/** 加上或改掉链接。`text` 没变时保留原来各段的格式，只改颜色；链接后面接着打的字用原来的格式 */
export function setLink(state: EditorState, link: { href: string; text: string; color: string }) {
  const { from, to, href } = linkRange(state);
  const { tr } = state;
  const before = state.doc.resolve(from).marks();
  const after = schema.marks.link.removeFromSet(from === to ? typingMarks(state) : before);
  let end = to;
  if (from === to || state.doc.textBetween(from, to, '\n') !== link.text) {
    const style = styleOf(from === to ? after : (state.doc.nodeAt(from)?.marks ?? before));
    tr.replaceWith(from, to, runNodes([{ ...style, text: link.text }]));
    end = from + link.text.length;
  }
  tr.addMark(from, end, schema.marks.link.create({ href: link.href }));
  // 已有的链接只改地址，颜色用户可能调过
  if (href === undefined) tr.addMark(from, end, schema.marks.color.create({ value: link.color }));
  return tr.setSelection(TextSelection.create(tr.doc, end)).setStoredMarks(after);
}

/**
 * 插入一条链接：有选中时加在选中的文字上；光标在别的链接里时插到它后面，不改动它。
 * 后面接着打的字用原来的格式。
 */
export function insertLink(state: EditorState, link: { href: string; text: string; color: string }) {
  const { empty, $from } = state.selection;
  // 全选的两端在行外面，收到第一行和最后一行的文字里
  const from = $from.parent.inlineContent ? $from.pos : Selection.atStart(state.doc).from;
  const to = state.selection.$to.parent.inlineContent
    ? state.selection.to
    : Selection.atEnd(state.doc).to;
  const type = schema.marks.link;
  const inside = empty && !!type.isInSet($from.marks());
  const at = inside ? linkRange(state).to : from;
  let after = type.removeFromSet(typingMarks(state));
  // 链接的颜色不带到后面
  if (inside) after = schema.marks.color.removeFromSet(after);
  const { tr } = state;
  let end = empty ? at : to;
  if (empty || state.doc.textBetween(from, to, '\n') !== link.text) {
    const style = styleOf(empty ? after : type.removeFromSet(state.doc.nodeAt(from)?.marks ?? after));
    tr.replaceWith(at, end, runNodes([{ ...style, text: link.text }]));
    end = at + link.text.length;
  }
  tr.addMark(at, end, type.create({ href: link.href }));
  tr.addMark(at, end, schema.marks.color.create({ value: link.color }));
  return tr.setSelection(TextSelection.create(tr.doc, end)).setStoredMarks(after);
}

export function removeLink(state: EditorState) {
  const { from, to } = linkRange(state);
  return state.tr.removeMark(from, to, schema.marks.link);
}

/** 用 `change` 重写选中的文字，保持选中。`whole` 时按整行算 */
export function rewriteLines(
  state: EditorState,
  change: (lines: Line[]) => Line[],
  whole = false,
): Transaction {
  const { from, to } = state.selection;
  const spots = linesAt(state.doc, from, to).map((line) => {
    const start = whole ? line.start : Math.max(from, line.start);
    const end = whole ? line.end : Math.min(to, line.end);
    return { start, end, runs: lineRuns(line.node, start - line.start, end - line.start) };
  });
  const changed = change(spots.map(({ runs }) => ({ runs })));
  const { tr } = state;
  // 从后往前换，前面的位置不受影响
  for (let i = spots.length - 1; i >= 0; i--) {
    const { start, end } = spots[i]!;
    const nodes = runNodes(changed[i]!.runs);
    if (start !== end || nodes.length) tr.replaceWith(start, end, nodes);
  }
  const first = spots[0]!.start;
  const last = tr.mapping.map(lastOf(spots)!.end);
  return tr.setSelection(TextSelection.create(tr.doc, first, Math.max(first, last)));
}

/** 整篇换掉，可以撤销 */
export function replaceDocument(state: EditorState, text: EveText): Transaction {
  const doc = toDocument(text);
  const { tr } = state;
  tr.replaceWith(0, state.doc.content.size, doc.content);
  tr.setDocAttribute('base', text.base);
  return tr.setSelection(TextSelection.atEnd(tr.doc));
}

const sliceOf = (lines: Line[]) => new Slice(Fragment.from(lines.map(lineNode)), 1, 1);

/** 粘贴的纯文字：跟着光标处的格式，制表符当空格 */
export const plainSlice = (text: string, marks: readonly Mark[]): Slice => {
  const style = styleOf(schema.marks.link.removeFromSet(marks));
  const end = endFont(marks) ?? undefined;
  return sliceOf(
    text
      .replace(/\t/g, ' ')
      .split(/\r\n?|\n/)
      .map((line): Line =>
        line ? { runs: [{ ...style, text: line } as Run] } : { runs: [], end },
      ),
  );
};
export const markupSlice = (text: EveText): Slice => sliceOf(text.lines);

/** 回车：分成两行，格式接着用 */
export const splitLine: Command = (state, dispatch) => {
  if (!dispatch) return true;
  const marks = schema.marks.link.removeFromSet(typingMarks(state));
  const { tr } = state;
  tr.deleteSelection();
  const { $from } = tr.selection;
  const { end } = $from.parent.attrs;
  const atStart = $from.parentOffset === 0;
  const atEnd = $from.parentOffset === $from.parent.content.size;
  const pos = $from.before();
  tr.split($from.pos, 1, [
    { type: schema.nodes.line, attrs: { end: atEnd ? endFont(marks) : end } },
  ]);
  tr.setNodeAttribute(pos, 'end', atStart ? endFont(marks) : null);
  dispatch(tr.setStoredMarks(marks).scrollIntoView());
  return true;
};

// ---------- 查找替换 ----------

export interface Match {
  from: number;
  to: number;
}

export function findMatches(doc: Node, query: string, matchCase: boolean): Match[] {
  if (!query) return [];
  const pattern = new RegExp(
    query.replace(/[\\^$.*+?()[\]{}|/-]/g, '\\$&'),
    matchCase ? 'gu' : 'giu',
  );
  const matches: Match[] = [];
  doc.forEach((line, offset) => {
    for (const found of line.textContent.matchAll(pattern)) {
      const from = offset + 1 + found.index;
      matches.push({ from, to: from + found[0].length });
    }
  });
  return matches;
}

/** 只换文字，用原来第一个字的格式 */
export function replaceMatches(state: EditorState, matches: Match[], text: string): Transaction {
  const { tr } = state;
  for (const { from, to } of [...matches].reverse()) {
    const marks = state.doc.nodeAt(from)?.marks ?? [];
    if (text) tr.replaceWith(from, to, schema.text(text, marks));
    else tr.delete(from, to);
  }
  return tr;
}
