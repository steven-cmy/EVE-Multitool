/** 行星、卫星的每颗长相不同，物品页只能拿其中一颗当例子；键是 typeID，值是天体的 ID */
export const PLANET_SAMPLES: Readonly<Record<number, number>> = {
  11: 40009235,
  12: 40131061,
  13: 40009098,
  2014: 40350052,
  2015: 40131015,
  2016: 40009123,
  2017: 40139398,
  2063: 40139384,
  30889: 40487622,
  73911: 40133172,
};
export const MOON_SAMPLES: Readonly<Record<number, number>> = {
  14: 40009083,
  52673: 40009087,
};

/** 例子由普通的黄色恒星照着 */
export const SAMPLE_STAR = 21457;

export const hasSample = (typeID: number): boolean =>
  typeID in PLANET_SAMPLES || typeID in MOON_SAMPLES;
