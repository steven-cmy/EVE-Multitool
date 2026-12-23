import { describe, expect, it } from 'vitest';
import { detectImportFormat, extractEsfLink, looksLikeFit, normalizeEft } from '../importDetect';

describe('detectImportFormat', () => {
  it('EFT 以 [Ship, Name] 开头', () => {
    expect(detectImportFormat('[Rifter, My fit]\n\n200mm AutoCannon II')).toBe('eft');
  });

  it('DNA：裸 DNA / fitting: / EVE HTML', () => {
    expect(detectImportFormat('28665:47777;2:18979;2::')).toBe('dna');
    expect(detectImportFormat('fitting:28665:1;1::')).toBe('dna');
    expect(detectImportFormat('&lt;url=fitting:28665:1;1::&gt;RDF&lt;/url&gt;')).toBe('dna');
  });

  it('ESI JSON', () => {
    expect(detectImportFormat('{"name":"x","ship_type_id":587,"items":[]}')).toBe('esi');
  });

  it('esf 分享链接 / 完整 URL', () => {
    const link = `esf1:${'A'.repeat(60)}`;
    expect(detectImportFormat(link)).toBe('esf');
    expect(detectImportFormat(`https://eveship.fit/?fit=${encodeURIComponent(link)}`)).toBe('esf');
  });

  it('空文本回退 EFT', () => {
    expect(detectImportFormat('   ')).toBe('eft');
  });
});

describe('extractEsfLink', () => {
  it('剥掉 esf1: 前缀', () => {
    expect(extractEsfLink(`esf1:${'B'.repeat(50)}`)).toBe('B'.repeat(50));
  });

  it('从 URL 里取 fit 参数并解码', () => {
    const payload = 'C'.repeat(50);
    const url = `https://eveship.fit/?fit=${encodeURIComponent(`esf1:${payload}`)}`;
    expect(extractEsfLink(url)).toBe(payload);
  });

  it('普通 EFT 不认', () => {
    expect(extractEsfLink('[Rifter, x]')).toBeUndefined();
  });
});

describe('looksLikeFit', () => {
  it('整套装配才算，搜索词和单个物品名不算', () => {
    expect(looksLikeFit('[Rifter, a]\r\nDamage Control II\r\n')).toBe(true);
    expect(looksLikeFit('<?xml version="1.0"?><fittings/>')).toBe(true);
    expect(looksLikeFit('587:2048;1::')).toBe(true);
    expect(looksLikeFit('Damage Control II')).toBe(false);
    expect(looksLikeFit('[Empty Low slot]')).toBe(false);
  });
});

describe('normalizeEft', () => {
  it('去掉本地化标签和翻译标记，不动装配名', () => {
    expect(
      normalizeEft('[裂谷级*, *主力*]\n损伤控制 II*\n200mm AutoCannon II*, Hail S* /OFFLINE\n药* x3\n'),
    ).toBe('[裂谷级, *主力*]\n损伤控制 II\n200mm AutoCannon II, Hail S /offline\n药 x3\n');
    expect(normalizeEft('[Rifter, a]\n<localized hint="Hail S">冰雹 S*</localized> x2')).toBe(
      '[Rifter, a]\nHail S x2',
    );
  });
});
