import { lastOf, type Line, type Run, type Style } from './format';

/** 渐变和列对齐：只算文字，不碰界面 */

// ---------- 渐变 ----------

/** 项目的类型库还没有它；老浏览器也没有，那时按码位拆 */
const { Segmenter } = Intl as {
  Segmenter?: new (
    locale: undefined,
    options: { granularity: 'grapheme' },
  ) => { segment(text: string): Iterable<{ segment: string }> };
};

/** 按看得见的字拆：带音标的字母、组合表情算一个 */
const characters = (text: string): string[] =>
  Segmenter
    ? Array.from(
        new Segmenter(undefined, { granularity: 'grapheme' }).segment(text),
        (part) => part.segment,
      )
    : [...text];

const channels = (color: string) => [1, 3, 5, 7].map((at) => parseInt(color.slice(at, at + 2), 16));

const between = (from: string, to: string, ratio: number): string => {
  const end = channels(to);
  return `#${channels(from)
    .map((value, i) => Math.round(value + (end[i]! - value) * ratio))
    .map((value) => value.toString(16).padStart(2, '0'))
    .join('')}`;
};

const pushRun = (runs: Run[], run: Run) => {
  const last = lastOf(runs);
  const same =
    last && JSON.stringify({ ...last, text: '' }) === JSON.stringify({ ...run, text: '' });
  if (same) last.text += run.text;
  else runs.push(run);
};

/** 每个字一种颜色，从 `from` 过渡到 `to`；空格跟前一个字，不多占标签 */
export function gradientLines(lines: Line[], from: string, to: string): Line[] {
  const isSpace = (text: string) => /^\s+$/.test(text);
  const total = lines
    .flatMap(({ runs }) => runs.flatMap((run) => characters(run.text)))
    .filter((char) => !isSpace(char)).length;
  let index = 0;
  let color = from;
  return lines.map((line) => {
    const runs: Run[] = [];
    for (const run of line.runs) {
      for (const text of characters(run.text)) {
        if (!isSpace(text)) color = between(from, to, total > 1 ? index++ / (total - 1) : 0);
        pushRun(runs, { ...run, color, text });
      }
    }
    return { ...line, runs };
  });
}

// ---------- 列对齐 ----------

/** 一段文字在游戏字体里多宽（像素） */
export type Measure = (text: string, style: Style) => number;

const GAP = 2;

interface Column {
  runs: Run[];
  /** 这一列前面的空格用什么格式 */
  space: Style;
}

const spaceStyle = ({ size, color }: Style): Style => ({
  ...(size ? { size } : {}),
  ...(color ? { color } : {}),
});

/** 按两个以上的连续空格分列；行首的空格另外记，行尾的去掉 */
function splitColumns(line: Line): { columns: Column[]; indent: number } {
  const text = line.runs.map((run) => run.text).join('');
  const indent = /^\s*/.exec(text)![0].length;
  const end = text.trimEnd().length;
  const columns: Column[] = [];
  const gaps = [...text.matchAll(/\s{2,}/g)].map((m) => [m.index, m.index + m[0].length] as const);
  const starts = [indent, ...gaps.map(([, to]) => to)].filter((at) => at >= indent && at < end);
  for (const start of new Set(starts)) {
    const stop = gaps.find(([from]) => from >= start)?.[0] ?? end;
    const runs: Run[] = [];
    let at = 0;
    let space: Style | undefined;
    for (const run of line.runs) {
      const part = run.text.slice(Math.max(0, start - at), Math.max(0, Math.min(stop, end) - at));
      // 空格沿用原来那几个空格的格式；行首本来没有空格时跟第一段
      if (!space && at + run.text.length >= start) space = spaceStyle(run);
      if (part) runs.push({ ...run, text: part });
      at += run.text.length;
    }
    columns.push({ runs, space: space ?? {} });
  }
  return { columns, indent };
}

/** 从 `least` 起一个空格的范围里，挑一个补完空格后各行最齐的位置 */
function steadiest(least: number, rows: { x: number; one: number }[]): number {
  const STEPS = 16;
  const widest = Math.max(...rows.map(({ one }) => one));
  let best = { target: least, spread: Infinity };
  for (let step = 0; step < STEPS; step++) {
    const target = least + (widest * step) / STEPS;
    const ends = rows.map(({ x, one }) => x + Math.max(0, Math.round((target - x) / one)) * one);
    const spread = Math.max(...ends) - Math.min(...ends);
    if (spread < best.spread - 0.01) best = { target, spread };
  }
  return best.target;
}

/**
 * 每行按两个以上的连续空格分成几列，重新补空格让各列左端对齐；`rightFirst` 时第一列右端对齐。
 * 只能补整个空格，所以每列最多差半个空格，前一列的误差不会累积到后一列。
 */
export function alignColumns(lines: Line[], measure: Measure, rightFirst = false): Line[] {
  const rows = lines.map((line) => ({ line, ...splitColumns(line), runs: [] as Run[], x: 0 }));
  const filled = rows.filter(({ columns }) => columns.length);
  if (!filled.length) return lines;
  const width = (runs: Run[]) => runs.reduce((sum, run) => sum + measure(run.text, run), 0);
  const pad = (row: (typeof rows)[number], style: Style, target: number) => {
    const one = measure(' ', style);
    const count = Math.max(0, Math.round((target - row.x) / one));
    if (!count) return;
    pushRun(row.runs, { ...style, text: ' '.repeat(count) });
    row.x += count * one;
  };
  const put = (row: (typeof rows)[number], column: Column) => {
    for (const run of column.runs) pushRun(row.runs, { ...run });
    row.x += width(column.runs);
  };

  const indent = Math.min(...filled.map((row) => row.indent));
  const right = Math.max(...filled.map(({ columns }) => width(columns[0]!.runs)));
  for (const row of filled) {
    const first = row.columns[0]!;
    if (rightFirst) pad(row, first.space, right - width(first.runs));
    else pad(row, first.space, indent * measure(' ', first.space));
    put(row, first);
  }
  const most = Math.max(...filled.map(({ columns }) => columns.length));
  for (let index = 1; index < most; index++) {
    const here = filled.filter(({ columns }) => columns[index]);
    const least = Math.max(
      ...here.map((row) => row.x + GAP * measure(' ', row.columns[index]!.space)),
    );
    const target = steadiest(
      least,
      here.map((row) => ({ x: row.x, one: measure(' ', row.columns[index]!.space) })),
    );
    for (const row of here) {
      pad(row, row.columns[index]!.space, target);
      put(row, row.columns[index]!);
    }
  }
  return rows.map(({ line, runs, columns }) => (columns.length ? { ...line, runs } : line));
}
