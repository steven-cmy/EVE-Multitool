import { EditorState, TextSelection } from 'prosemirror-state';
import { describe, expect, it } from 'vitest';
import {
  clearFormat,
  currentStyle,
  findMatches,
  plainSlice,
  removeLink,
  replaceDocument,
  replaceMatches,
  rewriteLines,
  setFont,
  setLink,
  splitLine,
  toggleFlag,
} from '../commands';
import { fromDocument, toDocument } from '../document';
import { parseEveText, serializeEveText } from '../format';
import { gradientLines } from '../shape';
import { hasGameTags } from '../view';

const open = (source: string, from?: number, to = from) => {
  const doc = toDocument(parseEveText(source).text);
  const state = EditorState.create({ doc });
  if (from === undefined) return state;
  return state.apply(state.tr.setSelection(TextSelection.create(doc, from, to)));
};
const linesOf = (state: EditorState) => fromDocument(state.doc).lines.map(({ runs }) => runs);

it('放进编辑器再取出来，写法不变', () => {
  const source = serializeEveText(
    parseEveText('甲<b>乙<br><br>丙</b><font size=24>丁</font>').text,
  );
  expect(serializeEveText(fromDocument(open(source).doc))).toBe(source);
});

describe('格式', () => {
  it('跨行改字号和颜色，连同中间的空行', () => {
    let state = open('甲乙\n\n丙丁', 2, 8);
    state = state.apply(setFont(state, { size: 24, color: '#ffff0000' }));
    const { lines } = fromDocument(state.doc);
    expect(lines[0]!.runs).toEqual([{ text: '甲' }, { text: '乙', size: 24, color: '#ffff0000' }]);
    expect(lines[1]!.end).toEqual({ size: 24, color: '#ffff0000' });
    expect(lines[2]!.runs[0]).toMatchObject({ text: '丙', size: 24 });
  });

  it('粗体开关；选中的格式不一致时标出来', () => {
    let state = open('甲乙', 1, 2);
    state = state.apply(toggleFlag(state, 'bold'));
    expect(linesOf(state)[0]![0]).toEqual({ text: '甲', bold: true });
    state = state.apply(toggleFlag(state, 'bold'));
    expect(linesOf(state)).toEqual([[{ text: '甲乙' }]]);
    state = state.apply(setFont(state, { size: 30 }));
    state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, 1, 3)));
    expect(currentStyle(state).mixed.size).toBe(true);
  });

  it('清除格式保留链接', () => {
    const state = open('<font size=24><b><a href="showinfo:587">甲</a></b></font>', 1, 2);
    expect(linesOf(state.apply(clearFormat(state)))).toEqual([
      [{ text: '甲', href: 'showinfo:587' }],
    ]);
  });

  it('加上和移除链接', () => {
    let state = open('甲乙', 1, 3);
    state = state.apply(
      setLink(state, { href: 'https://example.com/', text: '网站', color: '#ffffe400' }),
    );
    expect(linesOf(state)[0]![0]).toMatchObject({ text: '网站', href: 'https://example.com/' });
    state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, 2)));
    state = state.apply(removeLink(state));
    expect(linesOf(state)[0]![0]!.href).toBeUndefined();
  });

  it('只改写选中的字', () => {
    const state = open('甲乙丙', 2, 3);
    const next = state.apply(
      rewriteLines(state, (lines) => gradientLines(lines, '#ff112233', '#ff445566')),
    );
    expect(linesOf(next)[0]).toEqual([
      { text: '甲' },
      { text: '乙', color: '#ff112233' },
      { text: '丙' },
    ]);
    expect([next.selection.from, next.selection.to]).toEqual([2, 3]);
  });
});

it('回车分行，接着打的字格式不变', () => {
  let state = open('<font size=24>甲乙</font>', 2);
  splitLine(state, (tr) => (state = state.apply(tr)));
  expect(linesOf(state).map((runs) => runs[0]!.text)).toEqual(['甲', '乙']);
  expect(state.storedMarks?.some((mark) => mark.attrs.value === 24)).toBe(true);
});

it('查找替换保留格式，特殊字符按原样找', () => {
  let state = open('a.b <b>A.B</b> axb');
  expect(findMatches(state.doc, 'a.b', true)).toHaveLength(1);
  const matches = findMatches(state.doc, 'a.b', false);
  expect(matches).toHaveLength(2);
  state = state.apply(replaceMatches(state, matches, '好'));
  expect(linesOf(state)[0]).toEqual([
    { text: '好 ' },
    { text: '好', bold: true },
    { text: ' axb' },
  ]);
});

it('纯文字粘贴用光标处的格式，多行分开', () => {
  const { content } = plainSlice('甲\r\n乙\t丙', []);
  expect(content.childCount).toBe(2);
  expect(content.child(1).textContent).toBe('乙 丙');
});

it('认得出游戏标签，不把普通的小于号当标签', () => {
  expect(hasGameTags('<font size="12">x</font>')).toBe(true);
  expect(hasGameTags('<url=showinfo:587>x</url>')).toBe(true);
  expect(hasGameTags('a < b, c > d <div>')).toBe(false);
});

it('整份换掉', () => {
  const state = open('甲');
  const next = state.apply(replaceDocument(state, parseEveText('乙\n丙').text));
  expect(
    linesOf(next)
      .flat()
      .map((run) => run.text),
  ).toEqual(['乙', '丙']);
});
