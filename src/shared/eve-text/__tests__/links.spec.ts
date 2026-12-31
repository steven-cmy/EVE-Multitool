import { AllSelection, EditorState, TextSelection } from 'prosemirror-state';
import { describe, expect, it } from 'vitest';
import { insertLink } from '../commands';
import { fromDocument, toDocument } from '../document';
import { parseEveText } from '../format';
import { linkColor, linkKind, linksIn } from '../links';

const open = (source: string, from: number, to = from) => {
  const doc = toDocument(parseEveText(source).text);
  const state = EditorState.create({ doc });
  return state.apply(state.tr.setSelection(TextSelection.create(doc, from, to)));
};
const runs = (state: EditorState) => fromDocument(state.doc).lines.map((line) => line.runs);
const JITA = { href: 'showinfo:5//30000142', text: 'Jita', color: '#ffd98d00' };

describe('链接的类型和颜色', () => {
  it('按地址开头分，不认识的算其他', () => {
    expect(linkKind('joinChannel:player_1')).toBe('joinChannel');
    expect(linkKind('HTTPS://example.com')).toBe('web');
    expect(linkKind('contract:0//1')).toBe('other');
    expect(linkKind('constructor:1')).toBe('other');
    expect(linkColor('sharedSetting:x')).toBe('#ff00a99d');
    expect(linkColor('https://example.com')).toBe('#ffffe400');
  });

  it('从文字里找：跨颜色、跨行的合成一条，重复的只留一条，地址不改', () => {
    const { text } = parseEveText(
      '<a href="newKind:A//B"> 甲<b>乙</b><br>丙</a> 中 <a href="showinfo:34">矿</a><a href="showinfo:34">又</a>',
    );
    expect(linksIn(text)).toEqual([
      { href: 'newKind:A//B', text: '甲乙 丙' },
      { href: 'showinfo:34', text: '矿' + '又' },
    ]);
  });
});

describe('插入链接', () => {
  it('没有选中时插在光标处，后面的字不带链接和颜色', () => {
    const start = open('甲乙', 2);
    const state = start.apply(insertLink(start, JITA));
    expect(runs(state)[0]).toEqual([
      { text: '甲' },
      { text: 'Jita', href: JITA.href, color: JITA.color },
      { text: '乙' },
    ]);
    const typed = state.apply(state.tr.insertText('丙'));
    expect(runs(typed)[0]![2]).toEqual({ text: '丙乙' });
  });

  it('选中几行时加在原来的字上，保留粗体', () => {
    const start = open('甲<b>乙</b>\n丙', 1, 5);
    const text = '甲乙\n丙'.slice(0, 3);
    const state = start.apply(insertLink(start, { ...JITA, text }));
    const link = { href: JITA.href, color: JITA.color };
    expect(runs(state)[0]).toEqual([
      { text: '甲', ...link },
      { text: '乙', bold: true, ...link },
    ]);
  });

  it('全选后替换文字，光标停在链接末尾', () => {
    const start = EditorState.create({ doc: toDocument(parseEveText('<b>老家</b>').text) });
    const all = start.apply(start.tr.setSelection(new AllSelection(start.doc)));
    const state = all.apply(insertLink(all, JITA));
    expect(runs(state)).toEqual([
      [{ text: 'Jita', bold: true, href: JITA.href, color: JITA.color }],
    ]);
    expect(state.selection.from).toBe(5);
  });

  it('光标在别的链接里时插到它后面，不改动它', () => {
    const start = open('<a href="showinfo:34">矿石</a>尾', 2);
    const state = start.apply(insertLink(start, JITA));
    expect(runs(state)[0]!.map(({ text, href }) => [text, href])).toEqual([
      ['矿石', 'showinfo:34'],
      ['Jita', JITA.href],
      ['尾', undefined],
    ]);
  });
});
