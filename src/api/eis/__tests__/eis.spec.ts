import { afterEach, describe, expect, it, vi } from 'vitest';

const load = async (base?: string) => {
  vi.resetModules();
  vi.stubEnv('VITE_TURTLE_ICON_BASE', base ?? '');
  return import('../eis');
};

afterEach(() => vi.unstubAllEnvs());

describe('getImageUrl', () => {
  it('未配置 TurtleTools 时全部走官方', async () => {
    const { getImageUrl } = await load();
    expect(getImageUrl({ category: 'types', id: 34, size: 32 })).toBe(
      'https://images.evetech.net/types/34/icon?size=32',
    );
  });

  it('配置后 64px 以内的物品图标走 TurtleTools，更大的和渲染图仍走官方', async () => {
    const { getImageUrl } = await load('https://icons.example/t/');
    expect(getImageUrl({ category: 'types', id: 34, size: 32 })).toBe('https://icons.example/t/34_64.png');
    expect(getImageUrl({ category: 'types', id: 34, variation: 'bpc' })).toBe(
      'https://icons.example/t/34_64_bpc.png',
    );
    expect(getImageUrl({ category: 'types', id: 34, size: 128 })).toContain('images.evetech.net');
    expect(getImageUrl({ category: 'types', id: 34, variation: 'render', size: 64 })).toContain(
      'images.evetech.net',
    );
    expect(getImageUrl({ category: 'characters', id: 1, size: 64 })).toContain('images.evetech.net');
  });

  it('TurtleTools 地址能换回官方地址', async () => {
    const { officialFallbackFor } = await load('https://icons.example/t');
    expect(officialFallbackFor('https://icons.example/t/587_64.png')).toBe(
      'https://images.evetech.net/types/587/icon?size=64',
    );
    expect(officialFallbackFor('https://icons.example/t/587_64_bpc.png')).toContain('/types/587/bpc');
    expect(officialFallbackFor('https://images.evetech.net/types/587/icon')).toBeUndefined();
  });
});
