import { eveColorToCss, tokenizeEveHtml } from '@/shared/eve-html/parse';

/** 一段格式相同的文字；换行用 '\n' 表示 */
export interface Run {
  text: string;
  color?: string;
  size?: number;
  bold: boolean;
  italic: boolean;
  underline: boolean;
}

/** 颜色也可以写名字：<color=green> */
const cssColor = (raw: string) => eveColorToCss(raw) ?? (/^[a-z]+$/i.test(raw) ? raw : undefined);

/**
 * 把总览里的标记文本拆成一段段带格式的文字。
 * 和客户端一样，颜色、字号、粗体、斜体、下划线各记各的：关掉其中一种不影响别的，
 * 所以标签交叉（<b><color=…>…</b>…</color>）也能正确显示；没关的一直管到最后，多余的闭标签忽略。
 */
export function markupRuns(markup: string): Run[] {
  const colors: (string | undefined)[] = [];
  const sizes: (number | undefined)[] = [];
  const fonts: { color: boolean; size: boolean }[] = [];
  const depth = { b: 0, i: 0, u: 0 };
  const runs: Run[] = [];
  const add = (text: string) =>
    runs.push({
      text,
      color: colors[colors.length - 1],
      size: sizes[sizes.length - 1],
      bold: depth.b > 0,
      italic: depth.i > 0,
      underline: depth.u > 0,
    });

  for (const token of tokenizeEveHtml(markup)) {
    if (token.type === 'text') {
      add(token.value);
      continue;
    }
    const { tag } = token;
    const open = token.type === 'open';
    if (tag === 'br') {
      if (open) add('\n');
    } else if (tag === 'b' || tag === 'i' || tag === 'u') {
      depth[tag] = Math.max(0, depth[tag] + (open ? 1 : -1));
    } else if (tag === 'color') {
      if (token.type === 'open') colors.push(cssColor(token.attrs.color ?? ''));
      else colors.pop();
    } else if (tag === 'fontsize') {
      if (token.type === 'open') sizes.push(Number.parseFloat(token.attrs.fontsize ?? ''));
      else sizes.pop();
    } else if (tag === 'font') {
      if (token.type === 'open') {
        const { color, size } = token.attrs;
        if (color !== undefined) colors.push(cssColor(color));
        if (size !== undefined) sizes.push(Number.parseFloat(size));
        fonts.push({ color: color !== undefined, size: size !== undefined });
      } else {
        const font = fonts.pop();
        if (font?.color) colors.pop();
        if (font?.size) sizes.pop();
      }
    }
  }
  return runs;
}
