/// <reference types="vite/client" />

declare const __APP_VERSION__: string;

interface ImportMetaEnv {
  /** TurtleTools 图标目录（不带结尾斜杠）；不设置则只用官方图片服务 */
  readonly VITE_TURTLE_ICON_BASE?: string;
}
