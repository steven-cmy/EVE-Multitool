/** 战报模块对外的部分：别的模块只从这里引用 */
export { buildKillList, type KillListRow } from './domain/killList';
export { ensureKillValues } from './domain/killValue';
export { normalizeKills } from './domain/normalize';
export { default as EveImage } from './ui/EveImage.vue';
