import { afterEach, describe, expect, it, vi } from 'vitest';

const load = async (base?: string, backup?: string) => {
  vi.resetModules();
  vi.stubEnv('VITE_ICON_SERVICE_BASE', base ?? '');
  vi.stubEnv('VITE_ICON_SERVICE_FALLBACK_BASE', backup ?? '');
  return import('../eis');
};

afterEach(() => vi.unstubAllEnvs());

describe('主服务 → 备用服务 → 官方 的回退顺序', () => {
  it('主服务的图加载失败先换备用服务（路径相同），备用也失败才换官方', async () => {
    const { getImageUrl, officialFallbackFor } = await load('https://api.example/v1/icons', 'https://icons.example');
    expect(getImageUrl({ category: 'types', id: 34, size: 64, style: 'clean' })).toBe(
      'https://api.example/v1/icons/clean/34_64.png',
    );
    const backup = officialFallbackFor('https://api.example/v1/icons/clean/34_64.png');
    expect(backup).toBe('https://icons.example/clean/34_64.png');
    // 同一张图之后直接用备用服务
    expect(getImageUrl({ category: 'types', id: 34, size: 64, style: 'clean' })).toBe(backup);
    expect(officialFallbackFor(backup as string)).toBe('https://images.evetech.net/types/34/icon?size=64');
  });

  it('没有配置备用服务时主服务失败直接回官方', async () => {
    const { officialFallbackFor } = await load('https://api.example/v1/icons');
    expect(officialFallbackFor('https://api.example/v1/icons/587_64_bpc.png')).toBe(
      'https://images.evetech.net/types/587/bpc?size=64',
    );
  });
});

describe('getImageUrl', () => {
  it('未配置外部图标服务时全部走官方', async () => {
    const { getImageUrl } = await load();
    expect(getImageUrl({ category: 'types', id: 34, size: 32 })).toBe(
      'https://images.evetech.net/types/34/icon?size=32',
    );
  });

  it('配置后物品图标走外部服务：路径带 size，没传默认 64', async () => {
    const { getImageUrl } = await load('https://icons.example/t/');
    expect(getImageUrl({ category: 'types', id: 34, size: 32 })).toBe('https://icons.example/t/34_32.png');
    expect(getImageUrl({ category: 'types', id: 34, size: 128 })).toBe('https://icons.example/t/34_128.png');
    expect(getImageUrl({ category: 'types', id: 34 })).toBe('https://icons.example/t/34_64.png');
    expect(getImageUrl({ category: 'types', id: 34, variation: 'bp', size: 64 })).toBe(
      'https://icons.example/t/34_64.png',
    );
  });

  it('蓝图拷贝带 _bpc 后缀', async () => {
    const { getImageUrl } = await load('https://icons.example/t');
    expect(getImageUrl({ category: 'types', id: 34, variation: 'bpc' })).toBe(
      'https://icons.example/t/34_64_bpc.png',
    );
    expect(getImageUrl({ category: 'types', id: 34, variation: 'bpc', size: 256 })).toBe(
      'https://icons.example/t/34_256_bpc.png',
    );
  });

  it('clean 样式走 /clean/ 路径，不支持的尺寸和未配置服务时忽略并走官方，回退地址正确', async () => {
    const { getImageUrl, officialFallbackFor } = await load('https://icons.example/t');
    expect(getImageUrl({ category: 'types', id: 34, size: 64, style: 'clean' })).toBe(
      'https://icons.example/t/clean/34_64.png',
    );
    expect(getImageUrl({ category: 'types', id: 34, size: 512, style: 'clean' })).toBe(
      'https://icons.example/t/clean/34_512.png',
    );
    expect(officialFallbackFor('https://icons.example/t/clean/34_64.png')).toBe(
      'https://images.evetech.net/types/34/icon?size=64',
    );
    const off = await load('');
    expect(off.getImageUrl({ category: 'types', id: 34, size: 64, style: 'clean' })).toBe(
      'https://images.evetech.net/types/34/icon?size=64',
    );
  });

  it('512、1024 也走图标服务，失败回退官方同尺寸', async () => {
    const { getImageUrl, officialFallbackFor } = await load('https://icons.example/t');
    expect(getImageUrl({ category: 'types', id: 34, size: 256 })).toBe('https://icons.example/t/34_256.png');
    expect(getImageUrl({ category: 'types', id: 34, size: 512 })).toBe('https://icons.example/t/34_512.png');
    expect(getImageUrl({ category: 'types', id: 34, size: 1024 })).toBe('https://icons.example/t/34_1024.png');
    expect(officialFallbackFor('https://icons.example/t/34_1024.png')).toBe(
      'https://images.evetech.net/types/34/icon?size=1024',
    );
  });

  it('渲染图、其他类别和非法 size 不走外部服务', async () => {
    const { getImageUrl } = await load('https://icons.example/t');
    expect(getImageUrl({ category: 'types', id: 34, variation: 'render', size: 64 })).toContain(
      'images.evetech.net',
    );
    expect(getImageUrl({ category: 'characters', id: 1, size: 64 })).toContain('images.evetech.net');
    expect(() => getImageUrl({ category: 'types', id: 34, size: 48 })).toThrow();
    expect(() => getImageUrl({ category: 'types', id: 34, size: 2048 })).toThrow();
  });

  it('外部服务地址能换回官方地址（含 size 和蓝图拷贝）', async () => {
    const { officialFallbackFor } = await load('https://icons.example/t');
    expect(officialFallbackFor('https://icons.example/t/587_64.png')).toBe(
      'https://images.evetech.net/types/587/icon?size=64',
    );
    expect(officialFallbackFor('https://icons.example/t/587_256.png')).toBe(
      'https://images.evetech.net/types/587/icon?size=256',
    );
    expect(officialFallbackFor('https://icons.example/t/587_32_bpc.png')).toBe(
      'https://images.evetech.net/types/587/bpc?size=32',
    );
    expect(officialFallbackFor('https://images.evetech.net/types/587/icon')).toBeUndefined();
    expect(officialFallbackFor('https://other.example/587_64.png')).toBeUndefined();
  });

  it('未配置时没有回退', async () => {
    const { officialFallbackFor } = await load();
    expect(officialFallbackFor('https://icons.example/t/587_64.png')).toBeUndefined();
  });
});

describe('图标服务失败记忆', () => {
  it('某个地址加载失败后，同一张图之后直接走官方，不再先请求外部服务', async () => {
    const { getImageUrl, officialFallbackFor } = await load('https://icons.example/t');
    const url = getImageUrl({ category: 'types', id: 34, size: 64 });
    expect(url).toBe('https://icons.example/t/34_64.png');
    officialFallbackFor(url);
    expect(getImageUrl({ category: 'types', id: 34, size: 64 })).toBe(
      'https://images.evetech.net/types/34/icon?size=64',
    );
    // 其他图不受影响
    expect(getImageUrl({ category: 'types', id: 35, size: 64 })).toBe('https://icons.example/t/35_64.png');
  });

  it('连续失败多次后整体暂停外部服务', async () => {
    const { getImageUrl, officialFallbackFor } = await load('https://icons.example/t');
    for (let id = 100; id < 108; id++) {
      officialFallbackFor(getImageUrl({ category: 'types', id, size: 64 }));
    }
    expect(getImageUrl({ category: 'types', id: 500, size: 64 })).toBe(
      'https://images.evetech.net/types/500/icon?size=64',
    );
  });
});

describe('官方角标地址', () => {
  it('按主服务、备用服务的顺序给出；没配置图标服务时为空', async () => {
    const withService = await load('https://api.example/v1/icons', 'https://icons.example');
    expect(withService.getBadgeUrls('meta-t2')).toEqual([
      'https://api.example/v1/icons/badges/new/meta-t2.png',
      'https://icons.example/badges/new/meta-t2.png',
    ]);
    expect(withService.getBadgeUrls('meta-t3', 'old')[0]).toBe(
      'https://api.example/v1/icons/badges/old/meta-t3.png',
    );
    const without = await load();
    expect(without.getBadgeUrls('meta-t2')).toEqual([]);
  });
});
