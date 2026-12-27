/// <reference types="vite/client" />

declare const __APP_VERSION__: string;

interface ImportMetaEnv {
  /** 外部图标服务地址（不带结尾斜杠）；不设置则只用官方图片服务 */
  readonly VITE_ICON_SERVICE_BASE?: string;
  readonly VITE_ICON_SERVICE_FALLBACK_BASE?: string;
  /** 后端地址（不带结尾斜杠）；不设置则不使用后端，所有工具直连 ESI/zKill 等 */
  readonly VITE_BACKEND_BASE?: string;
  /** 写 `none` 就关掉 3D 预览；不设置则后端启用了 models 模块就有 */
  readonly VITE_MODEL_PREVIEW?: string;
  /** 状态页地址（Uptime Kuma 的公开状态页）；不设置则页脚不显示链接 */
  readonly VITE_STATUS_URL?: string;
}
