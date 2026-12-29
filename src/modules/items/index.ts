/** items 模块的对外接口：其他模块只能从这里引用本模块的东西，不要深层 import 内部文件。 */
import { type Component, defineAsyncComponent } from 'vue';
import { modelsReady } from '@/core/backend/models';
import type { ModelQuality } from './ui/preview/simple/quality';

export { default as TabError } from './ui/tabs/TabError.vue';

/** 星系内地图上的模型和天体；3D 预览没开时是 undefined */
export const loadSimpleModels = async () => {
  if (!(await modelsReady())) return undefined;
  const [{ SimpleModels }, { loadMapPack }] = await Promise.all([
    import('./ui/preview/simple/SimpleModels'),
    import('./ui/preview/simple/pack'),
  ]);
  const pack = await loadMapPack();
  return (onChange: () => void, quality: ModelQuality) => new SimpleModels(onChange, pack, quality);
};

/** 进星系后在后台先下载小模型；没有打包好的数据时是 undefined */
export const loadPreloader = async () => {
  if (!(await modelsReady())) return undefined;
  const [{ createPreloader }, { loadMapPack }] = await Promise.all([
    import('./ui/preview/simple/preloadFiles'),
    import('./ui/preview/simple/pack'),
  ]);
  const pack = await loadMapPack();
  return pack && createPreloader(pack);
};

/** 有没有打包好的模型；没有时地图上只有低精度的，画质选项不起作用 */
export const hasMapPack = async (): Promise<boolean> => {
  if (!(await modelsReady())) return false;
  const { loadMapPack } = await import('./ui/preview/simple/pack');
  return !!(await loadMapPack());
};

/** 模型文件的下载进度，放在画面角落；没有在下载时不显示 */
export const ModelDownloads: Component = defineAsyncComponent(
  () => import('./ui/preview/DownloadCorner.vue'),
);
/** 物品的 3D 预览在物品页的哪个标签；没有预览时是 undefined */
export const previewTabOf = async (typeID: number) =>
  (await import('./ui/preview/previewTab')).previewTabOf(typeID);

export type { ModelQuality };
export type { SimpleModels, SimplePart } from './ui/preview/simple/SimpleModels';

/** 装配圆圈中心的 3D 舰船；能不能用看 `modelsAvailable` */
export const ShipStage: Component = defineAsyncComponent(
  () => import('./ui/preview/ShipStage.vue'),
);
export type { Stance } from './ui/preview/modelApi';

/** 天体的精细预览：放上去就开始下载，点按钮打开；3D 预览没开时什么都不显示 */
export const BodyPreviewBox: Component = defineAsyncComponent(
  () => import('./ui/preview/body/BodyPreviewBox.vue'),
);
