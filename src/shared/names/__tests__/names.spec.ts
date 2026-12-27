// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/core/i18n';
import { noteOfficialName, resetOfficialNames } from '@/core/sde/officialNames';
import { filterByName } from '../filterByName';
import { nameAtPoint, setDrawnText } from '../nameAtPoint';
import { placeTip } from '../tipPlacement';

const rect = (left: number, top: number, width: number, height: number) =>
  ({ left, top, width, height, right: left + width, bottom: top + height }) as DOMRect;

beforeEach(() => {
  resetOfficialNames();
  noteOfficialName({ en: 'Rifter', zh: '裂谷级' });
  noteOfficialName({ en: 'Jita', zh: '吉他' });
  // jsdom 不排版：每个字算 10px 宽，都在第一行
  Range.prototype.getClientRects = function (this: Range) {
    return [rect(this.startOffset * 10, 0, (this.endOffset - this.startOffset) * 10, 20)] as unknown as DOMRectList;
  };
});
afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

const html = (text: string): Element => {
  document.body.innerHTML = text;
  return document.body.firstElementChild!;
};

describe('指针下面的名称', () => {
  it('只认指着的那个名称', () => {
    const line = html('<p>Rifter → Jita</p>');
    expect(nameAtPoint(line, 5, 10, 'zh')?.originals).toEqual(['裂谷级']);
    expect(nameAtPoint(line, 95, 10, 'zh')?.originals).toEqual(['吉他']);
    expect(nameAtPoint(line, 75, 10, 'zh')).toBeUndefined();
    expect(nameAtPoint(line, 5, 60, 'zh')).toBeUndefined();
  });

  it('只有图标时看 title 和 alt', () => {
    const button = html('<button title="Rifter"><svg><path /></svg></button>');
    expect(nameAtPoint(button.querySelector('path')!, 0, 0, 'zh')?.originals).toEqual(['裂谷级']);
    expect(nameAtPoint(html('<img alt="Jita">'), 0, 0, 'zh')?.originals).toEqual(['吉他']);
    // alt 里没有名称时接着看外层的 title
    const tile = html('<div title="Jita"><img alt="图标"></div>');
    expect(nameAtPoint(tile.querySelector('img')!, 0, 0, 'zh')?.originals).toEqual(['吉他']);
    expect(nameAtPoint(html('<img alt="logo">'), 0, 0, 'zh')).toBeUndefined();
  });

  it('自己的弹窗里写了原文的元素不再提示', () => {
    const button = html('<button data-own-names title="Rifter"><i>Rifter</i></button>');
    expect(nameAtPoint(button.firstElementChild!, 5, 10, 'zh')).toBeUndefined();
  });

  it('输入框的整个内容是名称时也认', () => {
    const input = html('<input>') as HTMLInputElement;
    input.value = 'Rifter';
    expect(nameAtPoint(input, 0, 0, 'zh')?.originals).toEqual(['裂谷级']);
    input.value = 'my Rifter';
    expect(nameAtPoint(input, 0, 0, 'zh')).toBeUndefined();
  });

  it('画布上的名称由画布自己报', () => {
    const canvas = html('<canvas></canvas>');
    const box = { left: 1, top: 2, right: 3, bottom: 4 };
    setDrawnText(canvas, (x) => (x < 10 ? { text: 'Jita 0.9', box } : undefined));
    expect(nameAtPoint(canvas, 5, 5, 'zh')).toEqual({ originals: ['吉他'], box });
    expect(nameAtPoint(canvas, 50, 5, 'zh')).toBeUndefined();
  });
});

describe('原文提示的位置', () => {
  const anchor = { left: 100, top: 100, right: 160, bottom: 120 };
  const size = { width: 50, height: 20 };
  const viewport = { width: 800, height: 600 };

  it('默认在名称上方', () => {
    expect(placeTip(anchor, size, viewport, [])).toEqual({ left: 100, top: 74 });
  });

  it('上方有别的弹窗时换到下方', () => {
    const popup = { left: 60, top: 0, right: 300, bottom: 95 };
    expect(placeTip(anchor, size, viewport, [popup])).toEqual({ left: 100, top: 126 });
  });
});

it('下拉框里显示英文名时，输入英文或原文都能找到', () => {
  i18n.global.locale.value = 'zh-CN' as never;
  expect(filterByName('rif', { label: 'Rifter' })).toBe(true);
  expect(filterByName('裂谷', { label: 'Rifter (2)' })).toBe(true);
  expect(filterByName('吉他', { label: 'Rifter' })).toBe(false);
  i18n.global.locale.value = 'en-US' as never;
});
