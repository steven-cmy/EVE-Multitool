import { describe, expect, it } from 'vitest';
import type { Line } from '../format';
import { alignColumns, gradientLines, type Measure } from '../shape';

const line = (text: string): Line => ({ runs: [{ text }] });
const textOf = ({ runs }: Line) => runs.map((run) => run.text).join('');
/** 数字窄、汉字宽、空格 4 像素 */
const measure: Measure = (text) =>
  [...text].reduce((sum, char) => sum + (char === ' ' ? 4 : /\d/.test(char) ? 8 : 15), 0);

describe('渐变', () => {
  it('两端是选的颜色，空格跟前一个字', () => {
    const [out] = gradientLines([line('甲 乙丙')], '#ff000000', '#80ff00ff');
    expect(out!.runs.map((run) => [run.text, run.color])).toEqual([
      ['甲 ', '#ff000000'],
      ['乙', '#c0800080'],
      ['丙', '#80ff00ff'],
    ]);
  });

  it('跨行接着过渡，粗体和组合表情不受影响', () => {
    const out = gradientLines(
      [{ runs: [{ text: '甲', bold: true }] }, line('👩‍🚀')],
      '#ff000000',
      '#ffffffff',
    );
    expect(out[0]!.runs[0]).toMatchObject({ bold: true, color: '#ff000000' });
    expect(out[1]!.runs).toEqual([{ text: '👩‍🚀', color: '#ffffffff' }]);
  });

  it('只有一个字时用开头的颜色', () => {
    expect(gradientLines([line('甲')], '#ff112233', '#ffffffff')[0]!.runs[0]!.color).toBe(
      '#ff112233',
    );
  });
});

describe('列对齐', () => {
  const rows = ['1,234  击毁  甲', '5  损失很多  乙', '', '99.5%  效率  丙'].map(line);
  const startOf = (row: Line, word: string) => measure(textOf(row).split(word)[0]!, {});

  it('各列左端最多差半个空格', () => {
    const out = alignColumns(rows, measure);
    const second = [startOf(out[0]!, '击毁'), startOf(out[1]!, '损失'), startOf(out[3]!, '效率')];
    const third = [startOf(out[0]!, '甲'), startOf(out[1]!, '乙'), startOf(out[3]!, '丙')];
    for (const column of [second, third]) {
      expect(Math.max(...column) - Math.min(...column)).toBeLessThanOrEqual(4);
    }
    expect(textOf(out[2]!)).toBe('');
  });

  it('第一列可以靠右', () => {
    const out = alignColumns(rows, measure, true);
    const ends = [0, 1, 3].map((i) => measure(/^\s*\S+/.exec(textOf(out[i]!))![0], {}));
    expect(Math.max(...ends) - Math.min(...ends)).toBeLessThanOrEqual(4);
  });

  it('再对齐一次不变，单个空格不分列', () => {
    const once = alignColumns(rows, measure);
    expect(alignColumns(once, measure).map(textOf)).toEqual(once.map(textOf));
    expect(textOf(alignColumns([line('a b')], measure)[0]!)).toBe('a b');
  });
});
