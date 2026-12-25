import { describe, expect, it } from 'vitest';
import { mapKey } from '../mapKeys';

const press = (key: string, held = {}) =>
  mapKey({ key, ctrlKey: false, metaKey: false, altKey: false, ...held });

describe('mapKey', () => {
  it('方向键移动，加减号缩放', () => {
    expect(press('ArrowLeft')).toEqual({ move: [-1, 0] });
    expect(press('ArrowDown')).toEqual({ move: [0, 1] });
    expect(press('+')).toEqual(press('='));
    expect((press('+') as { zoom: number }).zoom).toBeLessThan(1);
    expect((press('-') as { zoom: number }).zoom).toBeGreaterThan(1);
  });
  it('不抢浏览器快捷键和其他按键', () => {
    expect(press('-', { ctrlKey: true })).toBeUndefined();
    expect(press('ArrowLeft', { altKey: true })).toBeUndefined();
    expect(press('a')).toBeUndefined();
  });
});
