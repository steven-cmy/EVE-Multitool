import { Fragment, Schema, type Mark, type Node, type Slice } from 'prosemirror-model';
import {
  DEFAULT_FONT,
  fontOf,
  lastOf,
  sameStyle,
  type EveText,
  type Font,
  type Line,
  type Run,
  type Style,
} from './format';
import { splitColor } from './palette';

/**
 * 编辑器里的文档：一行一个段落，格式都是文字上的标记。
 * 页面上只用 `data-et-*` 记格式，粘贴进来的网页标签因此一概不认，链接也不会变成能点开的 `<a>`。
 */
const dataMark = (name: string) => ({
  toDOM: () => ['span', { [`data-et-${name}`]: '', class: `et-${name}` }, 0] as const,
  parseDOM: [{ tag: `span[data-et-${name}]` }],
});

const percent = (alpha: number) => `${Math.round(alpha * 1000) / 10}%`;

export const schema = new Schema({
  nodes: {
    doc: { content: 'line+', attrs: { base: { default: DEFAULT_FONT } } },
    line: {
      content: 'text*',
      whitespace: 'pre',
      attrs: { end: { default: null } },
      toDOM: (node) => [
        'p',
        { 'data-et-line': node.attrs.end ? JSON.stringify(node.attrs.end) : '' },
        0,
      ],
      parseDOM: [
        {
          tag: 'p[data-et-line]',
          preserveWhitespace: 'full',
          getAttrs: (dom) => {
            try {
              return { end: JSON.parse(dom.getAttribute('data-et-line') || 'null') };
            } catch {
              return { end: null };
            }
          },
        },
      ],
    },
    text: {},
  },
  // 先后就是嵌套的次序，外层在前
  marks: {
    size: {
      attrs: { value: {} },
      toDOM: (mark) => [
        'span',
        { 'data-et-size': mark.attrs.value, style: `font-size: ${mark.attrs.value}px` },
        0,
      ],
      parseDOM: [
        {
          tag: 'span[data-et-size]',
          getAttrs: (dom) => ({ value: Number(dom.dataset.etSize) || 15 }),
        },
      ],
    },
    color: {
      attrs: { value: {} },
      toDOM: (mark) => {
        const { rgb, alpha } = splitColor(mark.attrs.value);
        // 混合方式和底色由外层按用途给出，换用途不用重画
        const style = `color: color-mix(in var(--et-mix), ${rgb} ${percent(alpha)}, var(--et-bg))`;
        return ['span', { 'data-et-color': mark.attrs.value, style }, 0];
      },
      parseDOM: [
        {
          tag: 'span[data-et-color]',
          getAttrs: (dom) => {
            const value = dom.dataset.etColor ?? '';
            return /^#[0-9a-f]{8}$/.test(value) ? { value } : false;
          },
        },
      ],
    },
    link: {
      attrs: { href: {} },
      inclusive: false,
      toDOM: (mark) => [
        'span',
        {
          'data-et-link': mark.attrs.href,
          class: /^showinfo:/i.test(mark.attrs.href) ? 'et-link et-showinfo' : 'et-link',
          title: mark.attrs.href,
        },
        0,
      ],
      parseDOM: [
        { tag: 'span[data-et-link]', getAttrs: (dom) => ({ href: dom.dataset.etLink ?? '' }) },
      ],
    },
    bold: dataMark('bold'),
    italic: dataMark('italic'),
    underline: dataMark('underline'),
  },
});

export const FLAGS = ['bold', 'italic', 'underline'] as const;
export type Flag = (typeof FLAGS)[number];

export const marksOf = (style: Style): Mark[] => {
  const { marks } = schema;
  const out: Mark[] = [];
  if (style.size) out.push(marks.size.create({ value: style.size }));
  if (style.color) out.push(marks.color.create({ value: style.color }));
  if (style.href) out.push(marks.link.create({ href: style.href }));
  for (const flag of FLAGS) if (style[flag]) out.push(marks[flag].create());
  return out;
};

export const styleOf = (marks: readonly Mark[]): Style => {
  const style: Style = {};
  for (const { type, attrs } of marks) {
    if (type === schema.marks.size) style.size = attrs.value;
    else if (type === schema.marks.color) style.color = attrs.value;
    else if (type === schema.marks.link) style.href = attrs.href;
    else style[type.name as Flag] = true;
  }
  return style;
};

export const runNodes = (runs: Run[]): Node[] =>
  runs.filter((run) => run.text).map((run) => schema.text(run.text, marksOf(run)));

export const lineNode = (line: Line): Node =>
  schema.nodes.line.create({ end: line.end ?? null }, runNodes(line.runs));

export const toDocument = ({ lines, base }: EveText): Node =>
  schema.nodes.doc.create({ base }, (lines.length ? lines : [{ runs: [] }]).map(lineNode));

/** 一行里 `from` 到 `to`（相对行首的偏移）的文字 */
export function lineRuns(line: Node, from = 0, to = line.content.size): Run[] {
  const runs: Run[] = [];
  line.nodesBetween(from, to, (node, pos) => {
    const text = node.text!.slice(Math.max(0, from - pos), to - pos);
    if (!text) return;
    const run: Run = { ...styleOf(node.marks), text };
    const last = lastOf(runs);
    if (last && sameStyle(last, run)) last.text += text;
    else runs.push(run);
  });
  return runs;
}

const lineOf = (node: Node): Line => ({
  runs: lineRuns(node),
  ...(node.attrs.end ? { end: node.attrs.end as Font } : {}),
});

const linesIn = (fragment: Fragment): Line[] => {
  const lines: Line[] = [];
  fragment.forEach((node) => lines.push(lineOf(node)));
  return lines;
};

export const fromDocument = (doc: Node): EveText => ({
  lines: linesIn(doc.content),
  base: doc.attrs.base,
});

/** 复制到别处时的纯文字：每行一个换行，不带标签 */
export const plainText = (slice: Slice): string =>
  slice.content.textBetween(0, slice.content.size, '\n');

export const isEmptyDocument = (doc: Node): boolean =>
  doc.childCount === 1 && !doc.firstChild!.content.size;

/** 标记里的字号和颜色；都没有时为 null，和行的 `end` 属性一致 */
export const endFont = (marks: readonly Mark[]): Font | null => {
  const font = fontOf(styleOf(marks));
  return font.size || font.color ? font : null;
};
