/**
 * 运行时配置：web 镜像启动时按环境变量生成 /config.js（`window.__EVE_CONFIG__`），这里统一读取。
 * 优先级：运行时的值 → 构建时的 VITE_* 默认值。没有 config.js、里面没有这一项或值不合法时，行为与以前完全一致。
 * 地址类的项写 `none` 表示在运行时关闭（不再退回构建时的默认地址）。
 *
 * 每次调用都重新读取，不缓存；脚本是普通 <script>，先于模块脚本执行，所以模块加载时就能读到。
 */
export interface RuntimeConfig {
  ssoClientId?: string;
  statusUrl?: string;
  backendBase?: string;
  iconServiceBase?: string;
  iconServiceFallbackBase?: string;
  modelPreview?: string;
}

declare global {
  interface Window {
    __EVE_CONFIG__?: unknown;
  }
}

const CLIENT_ID = /^[A-Za-z0-9_-]{1,128}$/;
const HTTP_URL = /^https?:\/\/[^\s"'<>\\`]+$/;
const DISABLED = 'none';

const raw = (): Record<string, unknown> => {
  const value = typeof window === 'undefined' ? undefined : window.__EVE_CONFIG__;
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
};

const runtimeValue = (key: keyof RuntimeConfig): string | undefined => {
  const value = raw()[key];
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
};

const url = (key: keyof RuntimeConfig, buildTime: string | undefined): string => {
  const runtime = runtimeValue(key);
  if (runtime?.toLowerCase() === DISABLED) return '';
  if (runtime && HTTP_URL.test(runtime)) return runtime.replace(/\/+$/, '');
  return (buildTime ?? '').trim().replace(/\/+$/, '');
};

/** SSO 的 client_id（公开值）。回调地址不在这里配，始终按当前域名生成 */
export const ssoClientId = (): string => {
  const runtime = runtimeValue('ssoClientId');
  if (runtime && CLIENT_ID.test(runtime)) return runtime;
  return import.meta.env.VITE_EVE_ESI_CLIENT_ID ?? '';
};

/** 页脚状态页链接；空串表示不显示 */
export const statusUrl = (): string => {
  const runtime = runtimeValue('statusUrl');
  if (runtime?.toLowerCase() === DISABLED) return '';
  if (runtime && HTTP_URL.test(runtime)) return runtime;
  const buildTime = (import.meta.env.VITE_STATUS_URL ?? '').trim();
  return /^https?:\/\//.test(buildTime) ? buildTime : '';
};

/** 后端地址（不带结尾斜杠）；空串表示不使用后端 */
export const backendBaseConfig = (): string => url('backendBase', import.meta.env.VITE_BACKEND_BASE);

/** 网站要不要 3D 预览；写 `none` 就整个关掉 */
export const modelPreviewEnabled = (): boolean =>
  (runtimeValue('modelPreview') ?? import.meta.env.VITE_MODEL_PREVIEW ?? '').trim().toLowerCase() !==
  DISABLED;

export const iconServiceBase = (): string => url('iconServiceBase', import.meta.env.VITE_ICON_SERVICE_BASE);

export const iconServiceFallbackBase = (): string =>
  url('iconServiceFallbackBase', import.meta.env.VITE_ICON_SERVICE_FALLBACK_BASE);
