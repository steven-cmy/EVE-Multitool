import { describe, expect, it } from 'vitest';
import {
  DEFAULT_FONT,
  lastOf,
  markupLength,
  parseEveText,
  type EveText,
  type Line,
  type Run,
} from '../format';
import { minifyMarkup } from '../minify';
import { defaultColorFor, markupFor, type MotdDefault, type UseId } from '../uses';

const ONE_WEIGHT = /[一-鿿━─]/;

/** 游戏里看得出来的全部：每个字的样式和链接，空格的宽度，每行的高度；行尾的空格看不见 */
const looks = (markup: string, use: UseId, motdDefault: MotdDefault) => {
  const { text } = parseEveText(markup);
  const fallback = defaultColorFor(use, motdDefault);
  return text.lines.map(({ runs, end }, index) => {
    const chars = runs.flatMap(({ text: value, color = fallback, size = 15, bold, ...style }) =>
      [...value].map((char) => {
        const seen = !!(char.trim() || style.underline || style.href);
        const thick = !!(style.href || ONE_WEIGHT.test(char)) || !!bold;
        return { char, size, ...style, bold: thick, color: seen ? color : undefined };
      }),
    );
    const height = Math.max(0, ...chars.map(({ size }) => size));
    if (chars.some(({ char }) => char.trim())) {
      while (!lastOf(chars)!.color) chars.pop();
    }
    const last = index === text.lines.length - 1;
    return { chars, height, end: last ? undefined : ((end ?? lastOf(runs))?.size ?? 15) };
  });
};

const check = (text: EveText, use: UseId = 'bio', motdDefault: MotdDefault = 'white') => {
  const before = markupFor(text, use, motdDefault);
  const after = minifyMarkup(text, use, motdDefault);
  expect(looks(after, use, motdDefault)).toEqual(looks(before, use, motdDefault));
  expect(after.includes('<font')).toBe(before.includes('<font'));
  expect(markupLength(after)).toBeLessThanOrEqual(markupLength(before));
  // 读回来再压缩不会变长
  const again = minifyMarkup(parseEveText(after).text, use, motdDefault);
  expect(markupLength(again)).toBeLessThanOrEqual(markupLength(after));
  return after;
};
const minify = (source: string, use?: UseId) => check(parseEveText(source).text, use);

const font = (color: string, text: string, size = 15) =>
  `<font size="${size}" color="${color}">${text}</font>`;
const WHITE = '#bfffffff';
const ORANGE = '#ffd98d00';
const GREEN = '#ff00a99d';

describe('压缩', () => {
  it('链接之间的空格不再单独成段', () => {
    const jita = '<a href="showinfo:5//30000142">Jita</a>';
    const view = '<a href="overviewPreset:abc//1">总览</a>';
    const source = font(WHITE, '看 ') + font(ORANGE, jita) + font(WHITE, '  ') + font(GREEN, view);
    expect(minify(source)).toBe(font(WHITE, '看 ') + font(ORANGE, `${jita}  `) + font(GREEN, view));
  });

  it('换行和空行的颜色也跟着前面的字', () => {
    const source = font(WHITE, '甲') + font(GREEN, '<br><br>') + font(WHITE, '乙');
    expect(minify(source)).toBe(font(WHITE, '甲<br><br>乙'));
  });

  it('字号变了的地方顺便换颜色', () => {
    const source =
      font(WHITE, '甲') + font(WHITE, '<br>', 8) + font(GREEN, '乙', 8) + font(GREEN, '丙', 15);
    expect(minify(source)).toBe(
      font(WHITE, '甲') + font(GREEN, '<br>乙', 8) + font(GREEN, '丙', 15),
    );
  });

  it('看得见的空格不动：带下划线的、在链接里的', () => {
    const source =
      font(WHITE, '甲') +
      font(GREEN, '<u> </u>') +
      font(ORANGE, '<a href="showinfo:587"> </a>') +
      font(WHITE, '乙');
    expect(minify(source)).toBe(source);
  });

  it('频道 MOTD 仅有的格式在空格上时不省，免得整段变成粉色', () => {
    const { text } = parseEveText('甲<color=#ff00ff00> </color>乙');
    expect(check(text, 'channelMotd')).toContain('#ff00ff00');
    expect(check(text, 'bio')).not.toContain('#ff00ff00');
  });

  it('中日韩文字、制表线和链接的粗体看不出来，不单独开关；西文和空格的不动', () => {
    const link = '<a href="showinfo:587">Rifter</a>';
    expect(minify(font(WHITE, `<b>标题</b><br>a <b>b</b>${link}<b>c ──</b>──<b>──</b>`))).toBe(
      font(WHITE, `标题<br>a <b>b${link}c ──────</b>`),
    );
    expect(minify(font(WHITE, '<b>a</b> <b>b</b>'))).toBe(font(WHITE, '<b>a</b> <b>b</b>'));
  });

  it('去掉开头的空标签和行尾的空格；只有空格的行、撑高一行的空格不动', () => {
    const source = font(WHITE, '') + font(GREEN, '甲  <br>   <br>乙 ', 14);
    expect(minify(source)).toBe(font(GREEN, '甲<br>   <br>乙', 14));
    const tall = font(WHITE, '甲') + font(WHITE, ' ', 30);
    expect(minify(tall)).toBe(tall);
  });

  it('频道 MOTD：字号相同的嵌套在一起，粗体和链接照旧；别的用途不嵌套', () => {
    const link = (id: number) => `<a href="showinfo:${id}">L${id}</a>`;
    const BLUE = '#ff55aaff';
    const flat =
      font(BLUE, '交易：') +
      font(ORANGE, link(1)) +
      font(BLUE, '<b>a|') +
      font(ORANGE, link(2)) +
      font(BLUE, '|b</b>') +
      font(ORANGE, `${link(3)}<br>`) +
      font(GREEN, '小字', 12);
    const small = minify(flat, 'channelMotd');
    expect(small.match(/<font size/g)).toHaveLength(2);
    expect(small).not.toMatch(
      /<font color[^>]*>[^]*?<font color[^>]*>[^<]*<\/font><\/font><\/font>/,
    );
    expect(markupLength(flat) - markupLength(small)).toBe(5 * 41 - 3 * 31);
    expect(markupLength(minify(flat, 'bio'))).toBeGreaterThan(markupLength(small));
    expect(minify(flat, 'bio')).not.toContain('<font color');
  });

  it('网址里的 %XX 不换成汉字：客户端会把那个链接改成红色', () => {
    const url = '<a href="https://a.b/%E8%88%B9">船</a>';
    expect(minify(font(ORANGE, url), 'channelMotd')).toContain('%E8%88%B9');
  });

  it('很长的渐变：每个字一种颜色也套在一个标签里', () => {
    const runs = Array.from({ length: 400 }, (_, i) => ({
      text: '字',
      color: `#ff${i.toString(16).padStart(6, '0')}`,
    }));
    const small = check({ lines: [{ runs }], base: DEFAULT_FONT }, 'channelMotd');
    expect(small.match(/<font size/g)).toHaveLength(1);
  });

  it('随机文字：压缩前后看起来相同，且不能再短', () => {
    let seed = 7;
    const random = (n: number) => {
      seed = (seed * 48271) % 2147483647;
      return seed % n;
    };
    const pick = <T>(list: readonly T[]) => list[random(list.length)]!;
    const COLORS = [undefined, WHITE, ORANGE, GREEN] as const;
    const SIZES = [undefined, 15, 12] as const;
    const style = (): Partial<Run> => ({
      ...(random(5) ? {} : { bold: true }),
      ...(random(6) ? {} : { italic: true }),
      ...(random(6) ? {} : { underline: true }),
      ...(random(5) ? {} : { href: pick(['showinfo:587', 'https://a.b/?c=1&d=2']) }),
    });
    const look = () => {
      const size = pick(SIZES);
      const color = pick(COLORS);
      return { ...(size ? { size } : {}), ...(color ? { color } : {}) };
    };
    for (let round = 0; round < 1500; round++) {
      const lines: Line[] = Array.from({ length: 1 + random(3) }, () => {
        const runs = Array.from({ length: random(4) }, () => ({
          ...look(),
          ...style(),
          text: pick([' ', '  ', '甲', 'a b', ' <b>&', '乙 ', '━b']),
        }));
        return random(2) ? { runs, end: look() } : { runs };
      });
      const base = { size: pick([15, 12]), color: pick([WHITE, GREEN]) };
      const text: EveText = { lines, base };
      for (const [use, motd] of [
        ['bio', 'white'],
        ['channelMotd', 'pink'],
      ] as const) {
        check(text, use, motd);
      }

      // 换行颜色的所有选法都试一遍，没有比它更短的
      const best = markupLength(minifyMarkup(text, 'bio'));
      const ends = lines.slice(0, -1);
      for (let code = 0; code < 3 ** ends.length; code++) {
        const tried = lines.map((line, i): Line => {
          if (i >= ends.length) return line;
          const size = (line.end ?? lastOf(line.runs))?.size;
          const color = [WHITE, ORANGE, GREEN][Math.floor(code / 3 ** i) % 3]!;
          return { ...line, end: size ? { size, color } : { color } };
        });
        expect(markupLength(markupFor({ lines: tried, base }, 'bio'))).toBeGreaterThanOrEqual(best);
      }
    }
  });
});
