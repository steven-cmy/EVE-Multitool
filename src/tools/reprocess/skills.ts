/** 技能等级来源：共用档案里的角色（预设或自定义/ESI），或页面上手填的值 */
export interface LevelSource {
  preset: 'all0' | 'all5' | 'custom';
  skills: Record<number, number>;
}

const clamp = (value: number): number => Math.min(5, Math.max(0, Math.floor(value)));

/**
 * 返回“技能 typeID → 等级”的查询函数。
 * - 有档案：all5 全 5、all0 全 0、custom 查 skills（没有记录算 0）；
 * - 没档案（手动输入）：查 manual，没填的技能按 manualDefault（默认 5）。
 * skillID 为 undefined（物品没有对应技能）时返回 0。
 */
export function levelResolver(
  source: LevelSource | undefined,
  manual: Record<number, number>,
  manualDefault = 5,
): (skillID: number | undefined) => number {
  return (skillID) => {
    if (skillID === undefined) return 0;
    if (source) {
      if (source.preset === 'all5') return 5;
      if (source.preset === 'all0') return 0;
      const value = source.skills[skillID];
      return typeof value === 'number' && Number.isFinite(value) ? clamp(value) : 0;
    }
    const value = manual[skillID];
    return typeof value === 'number' && Number.isFinite(value) ? clamp(value) : manualDefault;
  };
}
