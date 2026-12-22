import type { components } from './schema';

/**
 * 唯一的 ESI 兼容日期：所有请求（esiFetch）都带它，`schema.d.ts` 也按它生成。
 *
 * 升级时先看 https://esi.evetech.net/meta/changelog ，改这里，再运行 `npm run esi:types`；
 * 只改日期不重新生成类型的话，下面的 `satisfies` 会让类型检查失败。
 */
export const COMPAT_DATE = '2026-11-19' satisfies components['parameters']['CompatibilityDate'];

export const TENANT = 'tranquility' as const;

/** 规范里的接口都在这个根下 */
export const ESI_ROOT = 'https://esi.evetech.net';

/** 旧式根路径；已从规范移除的静态接口（星系、天体、空间站）只在这里还能用 */
export const ESI_BASE = `${ESI_ROOT}/latest`;
