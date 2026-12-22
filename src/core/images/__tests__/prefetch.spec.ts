// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const created: { src: string; onload?: () => void }[] = [];

beforeEach(() => {
  created.length = 0;
  vi.resetModules();
  vi.stubGlobal(
    'Image',
    class {
      onload?: () => void;
      onerror?: () => void;
      decoding = '';
      set src(value: string) {
        created.push({ src: value, onload: this.onload });
      }
    },
  );
});
afterEach(() => vi.unstubAllGlobals());

describe('图标预取', () => {
  it('同一地址只取一次，同时最多 6 个，一次调用最多 48 个', async () => {
    const { prefetchImages } = await import('../prefetch');
    const urls = Array.from({ length: 60 }, (_, index) => `/icon/${index}.png`);
    prefetchImages([...urls, '/icon/0.png', undefined]);
    expect(created).toHaveLength(6);
    // 一个完成后补上下一个
    created[0]!.onload?.();
    expect(created).toHaveLength(7);
    prefetchImages(['/icon/0.png']);
    expect(created).toHaveLength(7);
  });
});
