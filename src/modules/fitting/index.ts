/** fitting 模块的对外接口：其他模块只能从这里引用本模块的东西，不要深层 import 内部文件。 */
export { estimateTheoreticalDps, type TheoreticalDps } from './domain/theoreticalDps';
export type { FitStats } from './domain/engine/esf';
export type { Neut, Threatened } from './domain/engine/threat';
export type { SiteProfile, SiteWave } from './domain/siteProfiles';
export type { CheckedFit, FitCheck, FitCheckResult } from './ui/fitCheck';
/** 拿一套装配反复计算（副本地图的装配检查）；引擎不小，用到时才加载 */
export const loadFitCheck = () => import('./ui/fitCheck');
export type { FitForLink, SavedFit } from './ui/fitLink';
/** 把装配变成游戏链接里的 DNA（文本编辑器）；要用引擎读 EFT，用到时才加载 */
export const loadFitLink = () => import('./ui/fitLink');
