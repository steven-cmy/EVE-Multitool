// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { canvasFont, whenMapFontsReady } from '@/shared/orbit/canvasFont';

it('画布上的字用主站的字体；字体加载失败也会重画', async () => {
  document.documentElement.style.setProperty('--font-ui', "'Eve Sans Neue', sans-serif");
  expect(canvasFont('600 13px')).toBe("600 13px 'Eve Sans Neue', sans-serif");

  const load = vi.fn().mockRejectedValue(new Error('offline'));
  Object.defineProperty(document, 'fonts', { value: { load }, configurable: true });
  const ready = vi.fn();
  await whenMapFontsReady(ready);
  expect(load).toHaveBeenCalledWith("italic 12px 'Eve Sans Neue', sans-serif", 'A');
  expect(ready).toHaveBeenCalledOnce();
});
