/**
 * 估价表格开了虚拟滚动：jsdom 没有排版也没有 ResizeObserver，虚拟列表拿不到容器高度，
 * 一行都不画。这里补一个立刻回报固定高度的 ResizeObserver，让它照常画出前几十行。
 */
export const stubLayoutHeight = (height = 640): void => {
  class FixedResizeObserver {
    private readonly callback: (entries: unknown[]) => void;
    constructor(callback: (entries: unknown[]) => void) {
      this.callback = callback;
    }
    observe(target: Element): void {
      this.callback([{ target, contentRect: { width: 1000, height } }]);
    }
    unobserve(): void {}
    disconnect(): void {}
  }
  (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = FixedResizeObserver;
};

// 先于表格库被导入就生效（库在加载时就取 ResizeObserver）
stubLayoutHeight();
