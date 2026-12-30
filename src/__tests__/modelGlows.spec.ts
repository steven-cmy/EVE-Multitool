// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { EffectMesh } from '@/modules/items/ui/preview/modelApi';
import { glowsOf } from '../../scripts/model-preview/glows.mjs';
import { buildRecipe } from '../../scripts/model-preview/recipe.mjs';
import { findTexture, withState } from '../../scripts/model-preview/assemble.mjs';

const faction = { colorSet: { Primary: [2, 1, 0, 1], Hull: [2, 1, 0, 1] } };
const groups = new Set(['primary']);
/** 屏幕上的颜色换成亮度 */
const linear = (color: number[]) => color.map((v) => expect.closeTo(v ** 2.2, 6) as number);

describe('探照灯', () => {
  const item = {
    // 宽 2、长 10，从 (0, 0, 5) 朝 +z 照
    transform: [2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 10, 0, 0, 0, 5, 1],
    coneIntensity: 0.4,
    spriteIntensity: 1,
    flareIntensity: 1,
    spriteScale: [6, 12, 3],
    light: { intensity: 10, outerScaleMultiplier: 1.5 },
  };
  const hull = {
    sof6: true,
    spotlightSets: [
      { coneTextureResPath: 'res:/cone.dds', items: [item] },
      { visibilityGroup: 'police', items: [item] },
    ],
  };

  it('光锥从灯的位置照出去，锥尖在灯上；看不见的分组不画', () => {
    const { meshes } = glowsOf(hull, faction, groups, 1);
    expect(meshes).toHaveLength(1);
    const [cone] = meshes;
    expect(cone).toMatchObject({ kind: 'layers', billboard: true, blend: 'add' });
    // 方片 y = 0.5 的一头
    const at = cone!.matrix;
    expect([12, 13, 14].map((i) => at[i]! + at[i - 8]! / 2)).toEqual([0, 0, 5]);
  });

  it('光斑一个哪边都看得见，一个对着看才亮；附带的灯照亮船体', () => {
    const { flares, lights } = glowsOf(hull, faction, groups, 1);
    expect(flares.map(({ size, facing }) => [size[0], facing])).toEqual([
      [3, undefined],
      [6, [0, 0, 1]],
    ]);
    expect(Math.max(...flares[1]!.color)).toBe(1);
    expect(flares.map(({ sharp }) => sharp)).toEqual([true, true]);
    expect(lights).toMatchObject([{ position: [0, 0, 5], direction: [0, 0, 1], radius: 15 }]);
  });
});

describe('发光面片', () => {
  const planes = (item: object, set: object = {}, hull: object = { sof6: true }) =>
    glowsOf(
      { ...hull, planeSets: [{ maskMapResPath: 'res:/mask.dds', items: [item], ...set }] },
      { ...faction, planeSets: [{ groupIndex: 5, color: [0.3, 0.9, 0.6, 0] }] },
      groups,
      1,
    ).meshes as Extract<EffectMesh, { kind: 'layers' }>[];
  const maskOf = (mesh: { transforms?: number[][] } | undefined) => mesh?.transforms?.[2];

  it('遮罩是图集时只取自己那一格', () => {
    const [mesh] = planes({ maskMapAtlasIndex: 6 }, { atlasSize: 4 });
    expect(maskOf(mesh)).toEqual([0.5, 0.5, 0.25, -0.25]);
    expect(maskOf(planes({})[0])).toEqual([0, 1, 1, -1]);
  });

  it('早期的船体按分组编号取势力颜色，势力没写的用自己的', () => {
    const color = [1, 2, 3, 1];
    expect(planes({ groupIndex: 5, color }, {}, {})[0]!.color).toEqual(linear([0.3, 0.9, 0.6]));
    expect(planes({ groupIndex: 7, color }, {}, {})[0]!.color).toEqual(linear([1, 2, 3]));
    expect(planes({ groupIndex: 5, color })[0]!.color).toEqual(linear([2, 1, 0]));
  });

  it('势力登记了分组却没给颜色的不亮', () => {
    const sets = [{ maskMapResPath: 'res:/mask.dds', items: [{ groupIndex: 9 }] }];
    const colors = { ...faction, planeSets: [{ groupIndex: 9 }] };
    expect(glowsOf({ planeSets: sets }, colors, groups, 1).meshes).toEqual([]);
  });

  it('附带的灯用原来的颜色，不换算', () => {
    const { lights } = glowsOf(
      { sof6: true, planeSets: [{ items: [{ lights: [{ intensity: 1 }] }] }] },
      faction,
      groups,
      1,
    );
    expect(lights[0]!.color).toEqual([2, 1, 0]);
  });

  it('叠成一团的侧对镜头时淡下去；放视频的广告牌不画', () => {
    expect(planes({}, { usage: 5 })[0]).toMatchObject({ fresnel: [1, -1] });
    expect(planes({})[0]).toMatchObject({ fresnel: [0, -1] });
    expect(planes({}, { usage: 2 })).toEqual([]);
  });

  it('忽明忽暗的按快慢采样', () => {
    const { period, values } = planes({ blinkMode: 4, blinkRate: 0.5 })[0]!.loops!.color!;
    expect(period).toBe(2);
    expect((values[0] as number[])[0]).toBeCloseTo(2 ** 2.2 / 2);
    expect((values[values.length / 4] as number[])[0]).toBeCloseTo(2 ** 2.2);
    expect(planes({})[0]!.loops).toBeUndefined();
  });
});

describe('早期船体的探照灯', () => {
  const item = { transform: [2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 10, 0, 0, 0, 0, 1], coneIntensity: 0.5 };
  const old = { spotlightSets: [{ coneTextureResPath: 'res:/cone.dds', items: [item] }] };

  it('颜色写在势力配方里，势力没写的不亮', () => {
    const colors = { ...faction, spotlightSets: [{ groupIndex: 1, coneColor: [0.4, 0.6, 1, 1] }] };
    const lit = {
      spotlightSets: [{ ...old.spotlightSets[0], items: [{ ...item, groupIndex: 1 }] }],
    };
    expect(glowsOf(lit, colors, groups, 1).meshes[0]).toMatchObject({ color: [0.2, 0.3, 0.5] });
    expect(glowsOf(old, colors, groups, 1).meshes).toEqual([]);
  });
});

describe('光雾', () => {
  const haze = (more: object) => ({
    hazeSets: [
      { items: [{ position: [1, 2, 3], scaling: [4, 4, 4], hazeBrightness: 0.5, ...more }] },
    ],
  });

  it('颜色乘亮度；跟着引擎亮的，熄火时不画', () => {
    expect(glowsOf(haze({}), faction, groups, 0).meshes).toMatchObject([
      { kind: 'haze', color: linear([1, 0.5, 0]), source: [0.2, 2] },
    ]);
    const linked = haze({ boosterGainInfluence: true });
    expect(glowsOf(linked, faction, groups, 0).meshes).toEqual([]);
    expect(glowsOf(linked, faction, groups, 1).meshes).toHaveLength(1);
  });
});

describe('船体配方里的灯', () => {
  const item = { position: [1, 2, 3], lightColor: undefined, brightness: 2, radius: 50 };

  it('颜色乘亮度；聚光灯带照射角度；看不见的分组不亮', () => {
    const { lights } = glowsOf(
      {
        sof6: true,
        lightSets: [
          {
            items: [
              item,
              { ...item, _type: 'EveSOFDataHullLightSetSpotLight', outerAngle: 40, innerAngle: 10 },
            ],
          },
          { visibilityGroup: 'police', items: [item] },
        ],
      },
      faction,
      groups,
      1,
    );
    expect(lights).toHaveLength(2);
    expect(lights[0]).toMatchObject({ position: [1, 2, 3], color: [4, 2, 0], radius: 50 });
    expect(lights[0]!.cone).toBeUndefined();
    expect(lights[1]!.cone).toEqual([40, 10]);
  });
});

describe('特效的贴图', () => {
  it('配方写着 .tga 时改用客户端里的 .dds，都没有就算缺', async () => {
    const has = async (file: string) => file === 'res:/spot.dds';
    expect(await findTexture('res:/spot.tga', has)).toBe('res:/spot.dds');
    expect(await findTexture('res:/spot.dds', has)).toBe('res:/spot.dds');
    expect(await findTexture('res:/none.tga', has)).toBeUndefined();
  });
});

describe('玩家建筑的状态配方', () => {
  it('灯和全息叠在建筑上，不跟着骨骼动，别的字段不变', () => {
    const line = { spacing: 10, boneIndex: 4 };
    const hull = withState(
      { sof6: true, geometryResFilePath: 'res:/a.gr2', spriteLineSets: [{ items: [{}] }] },
      { geometryResFilePath: 'res:/b.gr2', spriteLineSets: [{ items: [line] }] },
    );
    expect(hull.geometryResFilePath).toBe('res:/a.gr2');
    expect(hull.spriteLineSets).toEqual([
      { items: [{}] },
      { skinned: false, items: [{ spacing: 10, boneIndex: undefined }] },
    ]);
  });
});

describe('灯带和细节贴图', () => {
  const build = (hull: object) =>
    buildRecipe(
      { geometryResFilePath: 'res:/ship.gr2', ...hull },
      faction,
      {},
      {
        sky: 'res:/sky.dds',
        generic: {},
      },
    );

  it('早期船体的徽标直接列在船体配方里', () => {
    const banners = [{ usage: 1 }];
    const old = build({ banners }).banners;
    expect(old).toHaveLength(1);
    expect(build({ sof6: true, bannerSets: [{ banners }] }).banners).toEqual(old);
    expect(build({ sof6: true, banners }).banners).toEqual([]);
  });

  it('灯带展开成一盏盏等距的灯，依次闪', () => {
    const line = { position: [1, 0, 0], scaling: [3, 0, 0], spacing: 10, blinkPhaseShift: 0.1 };
    const { lights } = build({ spriteLineSets: [{ items: [line] }] });
    expect(lights.map((light) => light.position[0])).toEqual([1, 11, 21]);
    expect(lights[2]!.blinkPhase).toBeCloseTo(0.2);
    const ring = { scaling: [5, 5, 0], spacing: 4, isCircle: true };
    expect(build({ spriteLineSets: [{ items: [ring] }] }).lights).toHaveLength(4);
  });

  it('只有细节着色器的分区带细节', () => {
    const parameters = [
      { name: 'Detail1Data', value: [5, 0.8, 0, 0] },
      { name: 'DetailSelector', value: [1, 0, 0, 1] },
    ];
    const { areas } = build({
      opaqueAreas: [
        { shader: 'quad/quaddetailv5.fx', parameters },
        { shader: 'quad/quadv5.fx', parameters },
        { shader: 'quad/quadheatdetailv5.fx' },
      ],
    });
    expect(areas.map((area) => area.details?.layers[0])).toEqual([
      [5, 0.8, 0],
      undefined,
      undefined,
    ]);
  });
});
