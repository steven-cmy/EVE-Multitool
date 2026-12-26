import { describe, expect, it } from 'vitest';
import {
  cylinder,
  missileEffects,
  missileFile,
  placeBody,
} from '../../scripts/model-preview/missiles.mjs';
import { buildModels } from '../../scripts/model-preview/models.mjs';

const warhead = {
  warheadLength: 10,
  warheadRadius: 1,
  spriteSet: { sprites: [{ position: [0, 0, -0.5], color: [1, 0.5, 0, 0.3], blinkRate: 0.2 }] },
  particleEmitters: [{ emissionDensity: 0.5, maxLifeTime: 1 }, { enabled: false }],
};

describe('导弹和炸弹', () => {
  it('从命中效果找到同一个目录里的弹体', () => {
    expect(missileFile('res:/dx9/model/turret/launcher/heavy/heavy_impact_nova.red')).toBe(
      'res:/dx9/model/turret/launcher/heavy/heavy_missile',
    );
    expect(missileFile('res:/dx9/model/turret/launcher/holiday/who_event_01b.red')).toBeUndefined();
    expect(missileFile('res:/dx9/model/turret/launcher/heavy/heavy_t1.red')).toBeUndefined();
    expect(missileFile(undefined)).toBeUndefined();
  });

  it('只有弹药算，没有弹体的弹药没有预览', () => {
    const models = buildModels({
      groups: [
        { groupID: 1, categoryID: 8 },
        { groupID: 2, categoryID: 7 },
      ],
      graphics: [
        { graphicID: 1, graphicFile: 'res:/dx9/model/turret/launcher/bomb/bomb_impact_nova.red' },
      ],
      types: [
        { typeID: 1, groupID: 1, graphicID: 1, published: true, name: {} },
        { typeID: 2, groupID: 2, graphicID: 1, published: true, name: {} },
        { typeID: 3, groupID: 1, published: true, name: {} },
      ],
    });
    expect([...models.keys()]).toEqual([1]);
    expect(models.get(1)).toMatchObject({ hull: '', race: 'generic' });
  });

  it('弹体的长度和半径照配方，整枚在地面以上', () => {
    const { data, info } = placeBody(cylinder(10, 1), warhead);
    const at = new Float32Array(data.buffer, 0, info.vertices * 3);
    const along = (axis: number) => Array.from(at).filter((_, i) => i % 3 === axis);
    expect(Math.min(...along(2))).toBeCloseTo(0);
    expect(Math.max(...along(2))).toBeCloseTo(10);
    expect(Math.max(...along(1)) - Math.min(...along(1))).toBeCloseTo(2);
    expect(Math.min(...along(1))).toBeGreaterThan(0);
  });

  it('飞行时才冒火焰和烟，往身后退；光点一直有', () => {
    const { lights, effects } = missileEffects(warhead);
    expect(lights).toHaveLength(1);
    expect(lights[0]!.color).toEqual([1, 0.5, 0]);
    expect(effects.still.emitters).toEqual([]);
    expect(effects.moving.emitters).toHaveLength(1);
    expect(effects.moving.emitters[0]!.rate).toBe(100);
    expect(effects.moving.emitters[0]!.drift![2]).toBeLessThan(0);
  });
});
