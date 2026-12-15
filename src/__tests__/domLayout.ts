// jsdom 没有布局引擎：Naive UI 的虚拟滚动依赖 ResizeObserver 给出的容器尺寸，
// 这里给测试环境一个固定高度，让虚拟列表在单测里也能渲染可见行。
if (typeof window !== 'undefined') {
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
    configurable: true,
    get() {
      return 600;
    },
  });
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
    configurable: true,
    get() {
      return 1000;
    },
  });
  globalThis.ResizeObserver = class ResizeObserver {
    private callback: ResizeObserverCallback;
    constructor(callback: ResizeObserverCallback) {
      this.callback = callback;
    }
    observe(target: Element) {
      const entry = {
        target,
        contentRect: {
          width: 1000,
          height: 600,
          top: 0,
          left: 0,
          bottom: 600,
          right: 1000,
          x: 0,
          y: 0,
          toJSON: () => ({}),
        },
        borderBoxSize: [{ inlineSize: 1000, blockSize: 600 }],
        contentBoxSize: [{ inlineSize: 1000, blockSize: 600 }],
        devicePixelContentBoxSize: [{ inlineSize: 1000, blockSize: 600 }],
      } as unknown as ResizeObserverEntry;
      setTimeout(() => this.callback([entry], this), 0);
    }
    unobserve() {}
    disconnect() {}
  };
}
