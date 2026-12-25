import { describe, expect, it } from 'vitest';
import { LAB_RIG_GROUPS } from '../../../../../scripts/sdeRigs.mjs';
import { LAB_RIG_COVERAGE, labRigFactors } from '../blueprints/labRigs';

const rig = (typeID: number, groupID: number, timePercent: number, costPercent: number) => ({
  typeID, groupID, timePercent, costPercent, materialPercent: 0, hiSec: 1, lowSec: 1.9, nullSec: 2.1,
});

describe('labRigFactors', () => {
  it('构建脚本的改装件组与这里的表相同', () => {
    expect([...LAB_RIG_GROUPS].sort()).toEqual(Object.keys(LAB_RIG_COVERAGE).map(Number).sort());
  });

  it('只算对这个活动生效的改装件，按安全等级放大后相乘', () => {
    const rigs = [rig(43883, 1845, -20, 0), rig(43885, 1844, 0, -10), rig(43878, 1842, 0, -12)];
    const me = labRigFactors(rigs, 'researching_material_efficiency', 'low');
    expect(me.time).toBeCloseTo(0.62);
    expect(me.cost).toBeCloseTo(0.81);
    expect(me.applied).toEqual([43883, 43885]);
    expect(labRigFactors(rigs, 'copying', 'low')).toEqual({ time: 1, cost: 1, applied: [] });
    expect(labRigFactors(rigs, 'reverse_engineering', 'hi').cost).toBeCloseTo(0.88);
  });

  it('XL 实验室改装件对四种活动都生效', () => {
    const xl = [rig(37183, 1870, -20, -10)];
    for (const activity of ['researching_material_efficiency', 'researching_time_efficiency', 'copying', 'invention']) {
      expect(labRigFactors(xl, activity, 'hi').time).toBeCloseTo(0.8);
    }
  });
});
