export type DamageKey = 'em' | 'thermal' | 'kinetic' | 'explosive';
export const DAMAGE_KEYS: readonly DamageKey[] = ['em', 'thermal', 'kinetic', 'explosive'];
/** 四种伤害各一个数；抗性是 0..1 的比例 */
export type DamageValues = Record<DamageKey, number>;
