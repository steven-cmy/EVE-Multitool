import { describe, expect, it } from 'vitest';
import { parseEveHtml, type EveNode } from '@/shared/eve-html/parse';
import { TRAIT_COLORS } from '@/shared/eve-text/palette';
import { highlightImplant } from '../implantBonus';

const text = (nodes: EveNode[]): string =>
  nodes.map((node) => (node.type === 'text' ? node.value : text(node.children))).join('');

/** 某种颜色的文字片段 */
const colored = (markup: string, color: string): string[] => {
  const found: string[] = [];
  const walk = (nodes: EveNode[]) => {
    for (const node of nodes) {
      if (node.type !== 'element') continue;
      if (node.tag === 'color' && node.attrs.color === color) found.push(text(node.children));
      else walk(node.children);
    }
  };
  walk(parseEveHtml(highlightImplant(markup)));
  return found;
};

const labels = (markup: string) => colored(markup, TRAIT_COLORS.heading);
const values = (markup: string) => colored(markup, TRAIT_COLORS.value);

describe('highlightImplant', () => {
  const zh =
    '专门修改。\n\n主要效果：记忆属性值增加4\n套件效果：所有“水晶”植入体次要效果增加15%\n注：对旗舰级装备不起作用。';

  it('效果名和数值上色，原文不变', () => {
    expect(labels(zh)).toEqual(['主要效果：', '套件效果：']);
    expect(values(zh)).toEqual(['4', '15%']);
    expect(text(parseEveHtml(highlightImplant(zh)))).toBe(zh);
  });

  it('描述里自带的标签保留', () => {
    const en = '<b>Primary Effect:</b> +4 bonus to Memory<br>Secondary Effect: 2% bonus';
    expect(labels(en)).toEqual(['Primary Effect:', 'Secondary Effect:']);
    expect(values(en)).toEqual(['+4', '2%']);
  });

  it('几个效果写在一行时各自分开，序数不算数值', () => {
    const ja =
      '改良した。第1効果：記憶力が4ポイント増加第2効果：ブースト量が2%増加セット効果：第2効果が15%増加';
    expect(labels(ja)).toEqual(['第1効果：', '第2効果：', 'セット効果：']);
    expect(values(ja)).toEqual(['4', '2%', '15%']);
  });

  it('型号、日期和时限里的数不算', () => {
    const other = 'The CA-1 and D5-10T.\nExpiry date: February 2nd YC124\nBase Duration: 24 Hours';
    expect(values(other)).toEqual([]);
    expect(labels(other)).toEqual([]);
  });

  it('没有效果名的行只给百分数和带号的数上色', () => {
    expect(values('增加感知属性值。感知+4')).toEqual(['+4']);
    expect(values('4 % de bonus après 35 jours')).toEqual(['4 %']);
  });
});

describe('highlightImplant 属性植入体', () => {
  const values = (markup: string) =>
    [...highlightImplant(markup).matchAll(/<color=#ffc3e9ff><b>(.*?)<\/b>/g)].map((m) => m[1]);

  it('加号后带空格、只写点数的写法也认', () => {
    expect(values('Bonus de mémoire : + 3')).toEqual(['+ 3']);
    expect(values('知性が2ポイント増加')).toEqual(['2']);
    expect(values('характеристики «Память» на 3 единицы.')).toEqual(['3']);
  });
});
