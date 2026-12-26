/** items 模块的对外接口：其他模块只能从这里引用本模块的东西，不要深层 import 内部文件。 */
export { default as TabError } from './ui/tabs/TabError.vue';

/**
 * 客户端里的低精度模型，给星系内地图用。用到 CCP 的素材，只在开发环境有，正式构建里是 undefined。
 */
export const loadSimpleModels = import.meta.env.DEV
  ? () => import('./ui/preview/simple/SimpleModels').then(({ SimpleModels }) => SimpleModels)
  : undefined;
export type { SimpleModels, SimplePart } from './ui/preview/simple/SimpleModels';
