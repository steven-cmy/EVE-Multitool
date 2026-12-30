// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest';
import { chooseQuality, PRESETS, readQuality } from '@/shared/quality/quality';
import { Lamps } from '../effects';
import { type ModelRecipe, textureLimit } from '../modelApi';
import { previewQuality, qualityOf, wantsCloud } from '../previewQuality';

beforeEach(() => (previewQuality.value = readQuality(null, 'high')));

it('没动过设置是“高”；画得慢降到“中”，之后不再量', () => {
  const { quality, onSlow } = qualityOf();
  expect(quality).toEqual(PRESETS.high);
  onSlow!();
  expect(previewQuality.value).toEqual({ items: PRESETS.medium, chosen: false, slow: true });
  expect(qualityOf().onSlow).toBeUndefined();
});

it('自己选过的不量；量的时候选了的不改', () => {
  const { onSlow } = qualityOf();
  previewQuality.value = chooseQuality(PRESETS.high);
  expect(qualityOf().onSlow).toBeUndefined();
  onSlow!();
  expect(previewQuality.value.items).toEqual(PRESETS.high);
});

it('贴图大小只管船体、涂装和贴花', () => {
  const recipe = {
    areas: [{ textures: { albedo: 'hull' } }],
    decals: [{ textures: { albedo: 'decal' } }],
    pattern: [{ texture: 'pattern' }],
  } as unknown as ModelRecipe;
  const sizes = (size: 'small' | 'medium' | 'large') =>
    ['hull', 'decal', 'pattern', 'glow'].map(textureLimit(recipe, size));
  expect(sizes('small')).toEqual([512, 512, 512, undefined]);
  expect(sizes('medium')).toEqual([1024, 1024, 1024, undefined]);
  expect(sizes('large')).toEqual([undefined, undefined, undefined, undefined]);
});

it('关掉灯光时船体不受灯影响，再打开就回来', () => {
  const lamps = new Lamps(1, {});
  lamps.use([
    { position: [0, 0, 0], direction: [0, 0, 1], color: [1, 1, 1], radius: 5, innerRadius: 0 },
  ]);
  const lit = (on: boolean) => {
    lamps.on = on;
    lamps.update(0);
    return lamps.uniforms.uLamps.value;
  };
  expect([lit(true), lit(false), lit(true)]).toEqual([1, 0, 1]);
});

it('leaves the cloud out on a phone until the quality is picked by hand', () => {
  expect(wantsCloud()).toBe(true);
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  expect(wantsCloud()).toBe(false);
  previewQuality.value = chooseQuality(PRESETS.high);
  expect(wantsCloud()).toBe(true);
  previewQuality.value = chooseQuality(PRESETS.medium);
  expect(wantsCloud()).toBe(false);
  vi.unstubAllGlobals();
});
