/**
 * 把效应信标的属性值整理成"加成 / 减益百分比"。
 *
 * 信标上抗性属性写的是正数，但游戏里它加在"承受伤害的比例"上，所以实际是抗性降低；
 * 其余都是倍率（1.3 = +30%）。
 */
const ARMOR_RESISTS = [1465, 1466, 1467, 1468];
const SHIELD_RESISTS = [1489, 1490, 1491, 1492];

/** SDE 没有名称，或名称容易误解的属性，用自己的文案 */
const OWN_LABELS: Record<number, string> = {
  652: 'signature',
  1500: 'capRecharge',
  1840: 'remoteCap',
};

/** 数值变大对驾驶员不利的属性：信号半径、惯性、电容回充时间、超载伤害、爆炸半径 */
const HIGHER_IS_WORSE = new Set([652, 169, 1500, 1485, 1967]);

export interface EffectRow {
  /** 自有文案的键；没有时用 attributeID 查 SDE 名称 */
  label?: string;
  attributeID: number;
  percent: number;
  good: boolean;
}

export function effectRows(values: readonly (readonly [number, number])[]): EffectRow[] {
  const rows: EffectRow[] = [];
  for (const [attributeID, value] of values) {
    const resist = ARMOR_RESISTS.includes(attributeID)
      ? 'armorResist'
      : SHIELD_RESISTS.includes(attributeID)
        ? 'shieldResist'
        : undefined;
    if (resist) {
      // 四种伤害的数值相同，合成一行
      const percent = -value;
      if (!rows.some((row) => row.label === resist && row.percent === percent)) {
        rows.push({ label: resist, attributeID, percent, good: percent > 0 });
      }
      continue;
    }
    const percent = Math.round((value - 1) * 1000) / 10;
    rows.push({
      label: OWN_LABELS[attributeID],
      attributeID,
      percent,
      good: percent > 0 !== HIGHER_IS_WORSE.has(attributeID),
    });
  }
  return rows;
}
