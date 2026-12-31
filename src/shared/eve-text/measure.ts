import { DEFAULT_FONT, type Style } from './format';
import type { Measure } from './shape';

/** 预览用的字体：西文是网站已经内嵌的 EVE Sans Neue，中日韩用系统字体 */
export const FONT_FAMILY =
  "'Eve Sans Neue', 'EVE Text CJK', 'PingFang SC', 'Microsoft YaHei', 'Noto Sans SC', 'Noto Sans JP', 'Noto Sans KR', sans-serif";

const cssFont = ({ size, bold, italic, href }: Style) =>
  `${italic ? 'italic ' : ''}${bold || href ? 'bold ' : ''}${size ?? DEFAULT_FONT.size}px ${FONT_FAMILY}`;

/** 量宽度前先把字体载入，否则量到的是替代字体 */
export const loadFonts = async (): Promise<void> => {
  if (!document.fonts?.load) return;
  await Promise.allSettled(
    [{}, { bold: true }, { italic: true }, { bold: true, italic: true }].map((style) =>
      document.fonts.load(cssFont(style), 'A中'),
    ),
  );
};

let context: CanvasRenderingContext2D | null | undefined;

export const measureText: Measure = (text, style) => {
  context ??= document.createElement('canvas').getContext('2d');
  if (!context) return text.length * (style.size ?? DEFAULT_FONT.size);
  context.font = cssFont(style);
  return context.measureText(text).width;
};
