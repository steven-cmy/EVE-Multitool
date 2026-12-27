/** 画布的 `font` 不认 CSS 变量，从主站的 `--font-ui` 取同一套字体（含中日韩文字的回退顺序） */
let family = '';
export function canvasFont(style: string): string {
  family ||= getComputedStyle(document.documentElement).getPropertyValue('--font-ui').trim();
  return `${style} ${family || 'sans-serif'}`;
}

/** 地图上用到的几种字形都加载好以后调用一次；加载失败也调用，用回退字体画 */
export async function whenMapFontsReady(ready: () => void): Promise<void> {
  const styles = ['12px', '600 12px', 'italic 12px'];
  await Promise.allSettled(styles.map((style) => document.fonts.load(canvasFont(style), 'A')));
  ready();
}
