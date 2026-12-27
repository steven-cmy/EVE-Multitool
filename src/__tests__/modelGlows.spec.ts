// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { glowsOf } from '../../scripts/model-preview/glows.mjs';
import { buildRecipe } from '../../scripts/model-preview/recipe.mjs';

const faction = { colorSet: { Primary: [2, 1, 0, 1] } };
const groups = new Set(['primary']);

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
    expect(lights).toMatchObject([{ position: [0, 0, 5], direction: [0, 0, 1], radius: 15 }]);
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
      { kind: 'haze', color: [1, 0.5, 0], source: [0, 0] },
    ]);
    const linked = haze({ boosterGainInfluence: true });
    expect(glowsOf(linked, faction, groups, 0).meshes).toEqual([]);
    expect(glowsOf(linked, faction, groups, 1).meshes).toHaveLength(1);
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
