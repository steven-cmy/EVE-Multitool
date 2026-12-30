/** 情报模块对外的部分：别的模块只从这里引用 */
export {
  IntelError,
  killsCoverage,
  loadAlliance,
  loadCharacter,
  loadCorporation,
  loadOwnKills,
  resolveEntity,
  type EntityRef,
} from './domain/api';
export { killedBy, type Field } from './domain/stats';
