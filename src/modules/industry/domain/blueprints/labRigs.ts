/**
 * 图纸类活动（材料研究、时间研究、复制、发明）的工程改装件：哪一组对哪个活动生效，合计多少加成。
 *
 * 加成数值读 SDE（2593 时间 %、2595 费用 %，按星系安全等级放大），映射按改装件组名和它的 dogma 效果
 * （6830 / 6831 发明，6832 / 6833 材料研究，6834 / 6835 时间研究，6836 / 6837 复制）对应。
 */
import type { SecurityClass } from './science';
import { rigSecurityMultiplier, type ManufacturingRigBonus } from '../rigs';

export type LabActivity = 'me' | 'te' | 'copying' | 'invention';

export const LAB_RIG_COVERAGE: Readonly<Record<number, readonly LabActivity[]>> = {
  1842: ['invention'], 1843: ['invention'], 1863: ['invention'],
  1844: ['me'], 1845: ['me'], 1864: ['me'],
  1846: ['te'], 1847: ['te'], 1865: ['te'],
  1848: ['copying'], 1849: ['copying'], 1866: ['copying'],
  1870: ['me', 'te', 'copying', 'invention'],
};

/** 成本指数的活动名 → 改装件管的活动（逆向工程在游戏里就是发明任务） */
const ACTIVITY_OF: Record<string, LabActivity> = {
  researching_material_efficiency: 'me',
  researching_time_efficiency: 'te',
  copying: 'copying',
  invention: 'invention',
  reverse_engineering: 'invention',
};

export interface LabRigFactors {
  time: number;
  cost: number;
  applied: number[];
}

/** 装的改装件对某个活动的合计系数：各件 1 + 加成% × 安全等级倍数 / 100，相乘 */
export function labRigFactors(
  rigs: readonly ManufacturingRigBonus[],
  activity: string,
  security: SecurityClass,
): LabRigFactors {
  const out: LabRigFactors = { time: 1, cost: 1, applied: [] };
  const lab = ACTIVITY_OF[activity];
  for (const rig of rigs) {
    if (!lab || !LAB_RIG_COVERAGE[rig.groupID]?.includes(lab)) continue;
    const multiplier = rigSecurityMultiplier(rig, security);
    out.time *= 1 + (rig.timePercent * multiplier) / 100;
    out.cost *= 1 + (rig.costPercent * multiplier) / 100;
    out.applied.push(rig.typeID);
  }
  return out;
}
