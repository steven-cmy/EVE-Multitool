import { describe, expect, it } from 'vitest';
import { eveColorToCss, parseEveHtml } from '../parse';

describe('EVE HTML parser', () => {
  it('保留未知标签的内容并容忍未闭合/交叉标签', () => {
    const nodes = parseEveHtml('<b>Bold <i>both</b> italic</i> <blink>kept</blink>');
    expect(JSON.stringify(nodes)).toContain('Bold');
    expect(JSON.stringify(nodes)).toContain('both');
    expect(JSON.stringify(nodes)).toContain('italic');
    expect(JSON.stringify(nodes)).toContain('kept');
  });

  it('解析 tag=value 和无引号 href', () => {
    const nodes = parseEveHtml(
      '<url=showinfo:587 alt=x>Rifter</url> <a href=showinfo:3302>Turret</a>',
    );
    const json = JSON.stringify(nodes);
    expect(json).toContain('showinfo:587');
    expect(json).toContain('showinfo:3302');
  });

  it('EVE 颜色 AARRGGBB 转 rgba，支持 L 后缀和命名色', () => {
    expect(eveColorToCss('0x80ff0000')).toBe('rgba(255, 0, 0, 0.502)');
    expect(eveColorToCss('#ff00ff00')).toBe('rgba(0, 255, 0, 1.000)');
    expect(eveColorToCss('0xff4cffccL')).toBe('rgba(76, 255, 204, 1.000)');
    expect(eveColorToCss('yellow')).toBe('#ffff00');
  });

  it('实体只解码支持的四种', () => {
    const json = JSON.stringify(parseEveHtml('&lt;b&gt; &amp; &quot;'));
    expect(json).toContain('<b> & ');
    expect(json).toContain('&quot;');
  });
});
