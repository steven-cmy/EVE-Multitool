/** “影响技能”窗口的分组，按显示顺序 */
export const SKILL_GROUPS = [
  'fitting',
  'capacitor',
  'damage',
  'rate',
  'range',
  'precision',
  'heat',
  'effect',
] as const;
export type SkillGroup = (typeof SKILL_GROUPS)[number];

/** 属性 ID → 分组；没列出的是装备自己的效果（回复量、抗性、速度加成等） */
const GROUP_OF: Record<number, SkillGroup> = {
  // 能量栅格、CPU、校准值
  30: 'fitting',
  50: 'fitting',
  1153: 'fitting',
  // 启用耗电量
  6: 'capacitor',
  // 伤害倍数，四种伤害，导弹伤害倍数
  64: 'damage',
  114: 'damage',
  116: 'damage',
  117: 'damage',
  118: 'damage',
  212: 'damage',
  // 射击速度、运转时间、装填时间
  51: 'rate',
  73: 'rate',
  1795: 'rate',
  // 最佳射程、失准、导弹速度、飞行时间
  54: 'range',
  158: 'range',
  2044: 'range',
  37: 'range',
  281: 'range',
  // 跟踪速度，爆炸半径和爆炸速度
  160: 'precision',
  653: 'precision',
  654: 'precision',
  1353: 'precision',
  // 过载产生的热量损伤
  1211: 'heat',
};

export const skillGroupOf = (attributeID: number): SkillGroup => GROUP_OF[attributeID] ?? 'effect';
