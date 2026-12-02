/// <reference types="vite/client" />

declare const __APP_VERSION__: string;

interface ImportMetaEnv {
  /** 外部图标服务地址（不带结尾斜杠）；不设置则只用官方图片服务 */
  readonly VITE_ICON_SERVICE_BASE?: string;
}
