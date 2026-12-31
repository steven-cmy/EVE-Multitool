/**
 * 地图区域的双指手势防护。浏览器默认的双指缩放、下拉刷新和横向回退由样式里的
 * `touch-action: none` / `overscroll-behavior: none` 拦住；这里补上 iOS Safari 的
 * gesture 事件，以及不认 touch-action 的浏览器上的多指 touchmove。
 * 单指点击、输入框和面板滚动不受影响。
 */
export function guardMapTouch(element: HTMLElement): () => void {
  const block = (event: Event) => {
    if (event.cancelable) event.preventDefault();
  };
  const blockMultiTouch = (event: TouchEvent) => {
    if (event.touches.length > 1 && event.cancelable) event.preventDefault();
  };
  const options = { capture: true, passive: false } as const;
  element.addEventListener('gesturestart', block, options);
  element.addEventListener('gesturechange', block, options);
  element.addEventListener('gestureend', block, options);
  element.addEventListener('touchmove', blockMultiTouch, options);
  return () => {
    element.removeEventListener('gesturestart', block, { capture: true });
    element.removeEventListener('gesturechange', block, { capture: true });
    element.removeEventListener('gestureend', block, { capture: true });
    element.removeEventListener('touchmove', blockMultiTouch, { capture: true });
  };
}
