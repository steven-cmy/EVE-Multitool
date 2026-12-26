/** items 模块的对外接口：其他模块只能从这里引用本模块的东西，不要深层 import 内部文件。 */
import { type Component, defineAsyncComponent } from 'vue';

export { default as TabError } from './ui/tabs/TabError.vue';

/**
 * 客户端里的低精度模型，给星系内地图用。用到 CCP 的素材，只在开发环境有，正式构建里是 undefined。
 */
export const loadSimpleModels = import.meta.env.DEV
  ? () => import('./ui/preview/simple/SimpleModels').then(({ SimpleModels }) => SimpleModels)
  : undefined;
export type { SimpleModels, SimplePart } from './ui/preview/simple/SimpleModels';

/** 装配圆圈中心的 3D 舰船；同样只在开发环境有 */
export const ShipStage: Component | undefined = import.meta.env.DEV
  ? defineAsyncComponent(() => import('./ui/preview/ShipStage.vue'))
  : undefined;
export type { Stance } from './ui/preview/modelApi';

/** 天体的精细预览，点按钮打开；同样只在开发环境有 */
export const BodyPreviewBox: Component | undefined = import.meta.env.DEV
  ? defineAsyncComponent(() => import('./ui/preview/body/BodyPreviewBox.vue'))
  : undefined;
