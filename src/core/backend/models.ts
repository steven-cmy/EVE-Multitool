import { backendMeta, backendSettled, backendUrl, isBackendOnline } from '.';
import { modelPreviewEnabled } from '@/core/runtimeConfig';

/**
 * 3D 预览要的客户端文件由后端的 `models` 模块转发。
 * 没有后端、没启用这个模块、或网站关掉了 3D 预览时，页面上不出现任何入口。
 * 开发时不用后端，由开发服务器转发（scripts/model-preview/plugin.mjs）。
 */
export const modelsBase = (): string =>
  import.meta.env.DEV ? '/__model' : backendUrl('/v1/models');

/** 响应式：后端探测完成后会更新 */
export const modelsAvailable = (): boolean =>
  modelPreviewEnabled() &&
  (import.meta.env.DEV ||
    (isBackendOnline() &&
      (backendMeta.value?.modules.some(({ id, enabled }) => id === 'models' && enabled) ?? false)));

/** 刚打开页面时后端可能还在探测，等它有结果 */
export const modelsReady = async (): Promise<boolean> => {
  await backendSettled();
  return modelsAvailable();
};
