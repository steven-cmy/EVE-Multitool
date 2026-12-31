import { describe, expect, it } from 'vitest';
import { unwrapPython } from '@/shared/eve-html/python';
import {
  isUnformatted,
  markupLength,
  normalizeColor,
  parseEveText,
  serializeEveText,
  visibleLength,
} from '../format';
import { MOTD_PINK, markupFor } from '../uses';

const round = (source: string) => serializeEveText(parseEveText(source).text);
const runs = (source: string) => parseEveText(source).text.lines.map((line) => line.runs);

/** 照客户端的写法自己造的样本：空 font 开头、跨行粗体、按打开顺序关闭、链接、空行 */
const SAMPLE =
  '<font size="14" color="#bfffffff"></font><font size="24" color="#ffff0000"><b>测试标题<br>第二行</b></font>' +
  '<font size="14" color="#bfffffff"><br><br>正文 &amp; &lt;b&gt; 😀 </font>' +
  '<font size="14" color="#ffd98d00"><a href="showinfo:587">Rifter</a></font>' +
  '<font size="14" color="#80ff0000"> <b><i><u>都有</b></i></u></font>';

describe('游戏文字的读和写', () => {
  it('客户端的写法读入再写出一字不差', () => {
    expect(round(SAMPLE)).toBe(SAMPLE);
  });

  it('写出来的再读入再写出不变', () => {
    for (const source of [
      '纯文字\n第二行',
      '<b>粗<br>体',
      '<font size=12>a<color=red>b</color>c',
    ]) {
      const once = round(source);
      expect(round(once)).toBe(once);
    }
  });

  it('正文里的标签、实体和小于号不会变成格式', () => {
    const text = {
      lines: [{ runs: [{ text: '<b> &lt; a < b & c' }] }],
      base: { size: 15, color: '#bfffffff' },
    };
    const again = parseEveText(serializeEveText(text)).text;
    expect(again.lines[0]!.runs.map((run) => run.text).join('')).toBe('<b> &lt; a < b & c');
    expect(again.lines[0]!.runs[0]!.bold).toBeUndefined();
  });

  it('按客户端的规则容错', () => {
    expect(runs('<b>没关')[0]![0]).toMatchObject({ bold: true, text: '没关' });
    expect(runs('</b>多关').flat()).toEqual([{ text: '多关' }]);
    expect(runs('a<br/>b').length).toBe(2);
    expect(runs('<color=0xff112233>x</color>')[0]![0]!.color).toBe('#ff112233');
    expect(runs('<url=showinfo:587>x</url>')[0]![0]!.href).toBe('showinfo:587');
  });

  it('报告游戏不保留的格式', () => {
    expect(parseEveText('<center>x</center><hint="y">z</hint>').dropped).toEqual(
      expect.arrayContaining(['align', 'hint']),
    );
  });

  it('颜色统一成透明度在前的小写', () => {
    expect(normalizeColor('#FF0000')).toBe('#ffff0000');
    expect(normalizeColor('0x80FF0000')).toBe('#80ff0000');
    expect(normalizeColor('yellow')).toBe('#ffffff00');
    expect(normalizeColor('constructor')).toBeUndefined();
  });

  it('字数按原文算，可见字数不含标签和换行', () => {
    const { text } = parseEveText(SAMPLE);
    expect(markupLength(serializeEveText(text))).toBe([...SAMPLE].length);
    expect(visibleLength(text)).toBe([...'测试标题第二行正文 & <b> 😀 Rifter 都有'].length);
  });

  it('空内容写成空字符串', () => {
    expect(round('')).toBe('');
  });
});

describe('频道 MOTD', () => {
  it('没有格式时只有文字和真换行', () => {
    const { text } = parseEveText('第一行\n第二行');
    expect(isUnformatted(text)).toBe(true);
    expect(markupFor(text, 'channelMotd')).toBe('第一行\n第二行');
    expect(markupFor(text, 'bio')).toContain('<br>');
  });

  it('有一处格式就全部带标签，默认颜色可以选系统粉', () => {
    const { text } = parseEveText('甲<b>乙</b>');
    expect(markupFor(text, 'channelMotd')).toContain('color="#bfffffff">甲');
    expect(markupFor(text, 'channelMotd', 'pink')).toContain(`color="${MOTD_PINK}">甲`);
  });

  it('明确选了默认白也算格式', () => {
    const { text } = parseEveText('<color=#bfffffff>甲</color>');
    expect(isUnformatted(text)).toBe(false);
  });
});

it('ESI 返回的 Python 字面量还原成原文', () => {
  expect(unwrapPython(String.raw`u'a\u4e2d\U0001f600\nb'`)).toBe('a中😀\nb');
  expect(unwrapPython('普通文字')).toBe('普通文字');
});
