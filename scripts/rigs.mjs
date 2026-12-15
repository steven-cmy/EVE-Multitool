/**
 * 制造改装件从 typeDogma 属性到 rigs.json 行的转换（与 src/core/sde/industry.ts 的
 * getRigBonuses / getRigFitInfo 默认值和属性 id 完全一致）。
 */
export function buildRigEntry(typeID, groupID, name, attributes) {
  const value = (id, fallback) => attributes.get(id) ?? fallback;
  return {
    typeID,
    groupID,
    name,
    materialPercent: value(2594, 0),
    timePercent: value(2593, 0),
    costPercent: value(2595, 0),
    hiSec: value(2355, 1),
    lowSec: value(2356, 1),
    nullSec: value(2357, 1),
    size: value(1547, 0),
    calibration: value(1153, 0),
  };
}
