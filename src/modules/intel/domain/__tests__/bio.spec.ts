import { describe, expect, it } from 'vitest';
import { linkTarget, parseBio } from '../bio';

const texts = (raw: string) =>
  parseBio(raw).map((node) => (node.type === 'br' ? '\n' : node.text)).join('');

describe('parseBio', () => {
  it('空字符串和未定义没有节点', () => {
    expect(parseBio('')).toEqual([]);
    expect(parseBio(undefined)).toEqual([]);
    expect(parseBio('   ')).toEqual([{ type: 'text', text: '   ' }]);
  });

  it('保留换行、粗斜下划线和字体颜色，丢掉字号', () => {
    const nodes = parseBio(
      '<font size="14" color="#ffff0000">Hello <b>bold</b></font><br><i>it</i> <u>under</u>',
    );
    expect(nodes).toEqual([
      { type: 'text', text: 'Hello ', color: '#ff0000' },
      { type: 'text', text: 'bold', bold: true, color: '#ff0000' },
      { type: 'br' },
      { type: 'text', text: 'it', italic: true },
      { type: 'text', text: ' ' },
      { type: 'text', text: 'under', underline: true },
    ]);
  });

  it('脚本标签连内容一起丢掉，其他标签只留文字', () => {
    expect(texts('a<script>alert(1)</script>b<style>x{}</style>c')).toBe('abc');
    expect(texts('<img src=x onerror=alert(1)>ok<div onclick="x()">fine</div>')).toBe('okfine');
    expect(JSON.stringify(parseBio('<script>alert(1)'))).not.toContain('alert');
  });

  it('showinfo 的角色、军团、联盟转成情报页链接', () => {
    expect(
      parseBio(
        '<a href="showinfo:1377//2112625428">me</a> <a href="showinfo:2//98000001">corp</a> <a href="showinfo:16159//99000001">ally</a>',
      ).filter((node) => node.type === 'intel'),
    ).toEqual([
      { type: 'intel', entity: 'character', id: 2112625428, text: 'me' },
      { type: 'intel', entity: 'corporation', id: 98000001, text: 'corp' },
      { type: 'intel', entity: 'alliance', id: 99000001, text: 'ally' },
    ]);
  });

  it('其他 showinfo（星系、物品、坏 ID）只显示文字', () => {
    const nodes = parseBio('<a href="showinfo:5//30000142">Jita</a> <a href="showinfo:2//x">bad</a>');
    expect(nodes.every((node) => node.type === 'text')).toBe(true);
    expect(texts('<a href="showinfo:5//30000142">Jita</a>')).toBe('Jita');
  });

  it('http 和 https 是外部链接；javascript: 等只剩文字', () => {
    expect(parseBio('<a href="https://example.com/x?a=1&amp;b=2">site</a>')).toEqual([
      { type: 'external', href: 'https://example.com/x?a=1&b=2', text: 'site' },
    ]);
    const bad = parseBio('<a href="javascript:alert(1)">click</a><a href=" data:text/html,x">d</a>');
    expect(bad).toEqual([
      { type: 'text', text: 'click' },
      { type: 'text', text: 'd' },
    ]);
    expect(linkTarget('JaVaScRiPt:alert(1)')).toBeUndefined();
    expect(linkTarget('//evil.example')).toBeUndefined();
    expect(linkTarget('ftp://x')).toBeUndefined();
  });

  it('链接没有文字时显示地址；链接里的标签不产生嵌套链接', () => {
    expect(parseBio('<a href="http://a.example/"></a>')).toEqual([
      { type: 'external', href: 'http://a.example/', text: 'http://a.example/' },
    ]);
    const nodes = parseBio('<a href="http://a.example/">x<a href="http://b.example/">y</a></a>');
    expect(nodes.map((node) => node.type)).toEqual(['external', 'external']);
  });

  it('解开 u\'...\' 包裹和转义字符', () => {
    const wrapped = "u'<font size=\"12\">line one\\r\\nline \\'two\\' \\xe9</font>'";
    expect(texts(wrapped)).toBe("line one\nline 'two' é");
    expect(texts("u'plain'")).toBe('plain');
    // 没有 u 前缀的引号不当作包裹
    expect(texts("'quoted'")).toBe("'quoted'");
  });

  it('实体解码，数字实体非法时丢掉；多余换行折叠，首尾换行去掉', () => {
    expect(texts('a &amp; b &lt;c&gt; &#65;&#x42; &#0; &unknown;')).toBe('a & b <c> AB  &unknown;');
    expect(texts('<br><br><br><br>x<br><br><br>y<br>')).toBe('x\n\ny');
  });

  it('残缺的标签不会把后面的文字吃掉或抛错', () => {
    expect(texts('before <b>bold')).toBe('before bold');
    expect(texts('x <a href="http://a.example/')).toBe('x ');
  });
  it('keeps only valid font colours', () => {
    const nodes = parseBio('<font size="14" color="#ffff0000">red</font> <font color="red;x">plain</font> <font color="#00ff00">green</font>');
    expect(nodes.filter((n) => n.type === 'text').map((n) => [n.type === 'text' && n.text, (n as { color?: string }).color])).toEqual([
      ['red', '#ff0000'],
      [' ', undefined],
      ['plain', undefined],
      [' ', undefined],
      ['green', '#00ff00'],
    ]);
  });
});
