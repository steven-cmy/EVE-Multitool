/**
 * 制造改装件目录（public/sde/rigs.json 的计算部分，纯函数，构建脚本与单测共用）。
 *
 * 为什么放在构建时：每个改装件的加成都在 typeDogma 记录里，前端运行时只能一个个下载。
 * 构建脚本本来就流式读完 typeDogma，这里只是把制造改装件整理成一张小表（约 60 KB）。
 *
 * 数值与默认值必须和 src/core/sde/industry.ts 的 getRigBonuses / getRigFitInfo 一致：
 * 2594 材料 %、2593 时间 %、2595 费用 %（缺省 0），2355 / 2356 / 2357 高 / 低 / 零安放大倍数（缺省 1），
 * 1547 尺寸、1153 校准值（缺省 0）。
 */

/**
 * 制造改装件所在的组，与 src/modules/industry/domain/rigs.ts 的 RIG_GROUP_COVERAGE 一致
 * （单测会比对两边，改一边忘另一边会失败）。
 */
export const MANUFACTURING_RIG_GROUPS = [
  1816, 1819, 1850, 1820, 1821, 1851, 1822, 1823, 1852, 1824, 1825, 1853, 1826, 1827, 1854, 1828,
  1829, 1855, 1830, 1831, 1856, 1832, 1833, 1857, 1834, 1835, 1858, 1836, 1837, 1860, 1838, 1839,
  1861, 1840, 1841, 1862, 1859, 1867, 1868, 1869,
];

/**
 * 图纸类活动（研究、复制、发明）的改装件组，与 src/modules/industry/domain/blueprints/labRigs.ts 的 LAB_RIG_COVERAGE 一致
 * （单测会比对）。属性和制造改装件是同一套，单独列一份，不混进制造改装件的清单。
 */
export const LAB_RIG_GROUPS = [
  1842, 1843, 1844, 1845, 1846, 1847, 1848, 1849, 1863, 1864, 1865, 1866, 1870,
];

/**
 * @param {Iterable<[number, ...unknown[]]>} searchRows types-search 的行：[typeID, en, zh, groupID, marketGroupID, names, …]
 * @param {Map<number, Map<number, number>>} attributes typeID → (属性 id → 值)，只需要包含制造改装件
 */
export function buildRigRows(searchRows, attributes) {
  const rows = [];
  for (const row of searchRows) {
    const attrs = attributes.get(row[0]);
    if (!attrs) {
      continue;
    }
    rows.push({
      typeID: row[0],
      groupID: row[3],
      name: row[5],
      materialPercent: attrs.get(2594) ?? 0,
      timePercent: attrs.get(2593) ?? 0,
      costPercent: attrs.get(2595) ?? 0,
      hiSec: attrs.get(2355) ?? 1,
      lowSec: attrs.get(2356) ?? 1,
      nullSec: attrs.get(2357) ?? 1,
      size: attrs.get(1547) ?? 0,
      calibration: attrs.get(1153) ?? 0,
    });
  }
  return rows.sort((a, b) => a.typeID - b.typeID);
}
