export const BASE_PATH = 'https://images.evetech.net';

export type CATEGORY = 'alliances' | 'characters' | 'corporations' | 'types';
export type ID = number;
export type VARIATION = string;
export type TENANT = 'tranquility' | 'singularity';

export interface IMAGE {
  category: CATEGORY;
  id: ID;
  variation?: VARIATION;
  size?: number;
  tenant?: TENANT;
  /** 仅外部图标服务有效：'clean' 为无角标的版本；服务不可用或尺寸不支持时忽略，走官方 */
  style?: 'clean';
}

/**
 * 外部图标服务（可选）。只有构建时设置了 VITE_ICON_SERVICE_BASE 才启用，未设置时全部走官方图片服务。
 * 路径约定：物品图标 `{base}/{typeID}_{size}.png`，蓝图拷贝 `{base}/{typeID}_{size}_bpc.png`，
 * 蓝图原版与普通物品相同；服务只支持 32/64/128/256，没传默认 64，
 * 其他尺寸（官方可到 1024）直接走官方图片服务。
 * 启用后要把该服务的域名加进 CSP 的 img-src。
 * 加载失败时按 主服务 → 备用服务（VITE_ICON_SERVICE_FALLBACK_BASE，可选）→ 官方图片服务 的顺序回退：
 * 主服务是自家后端的 /v1/icons，备用是原来的独立图标服务，两者路径约定相同。
 */
const cleanBase = (value: string | undefined): string => (value ?? '').trim().replace(/\/+$/, '');
const ICON_SERVICE_BASE = cleanBase(import.meta.env.VITE_ICON_SERVICE_BASE as string | undefined);
const ICON_SERVICE_FALLBACK_BASE = cleanBase(
  import.meta.env.VITE_ICON_SERVICE_FALLBACK_BASE as string | undefined,
);
const ICON_SERVICE_DEFAULT_SIZE = 64;
const ICON_SERVICE_SIZES = new Set([32, 64, 128, 256]);
const ICON_SERVICE_CLEAN_PREFIX = 'clean';
const ICON_SERVICE_FILE = /\/(\d+)_(\d+)(_bpc)?\.png$/;

/**
 * 外部图标服务的失败记忆（只在当前页面会话内）：
 * - 某个地址失败过（404 等），之后同一张图直接用官方地址，不再每次先请求一次必然失败的地址；
 * - 一直失败（服务不可达）时短时间整体停用，避免每个图标都先等一次失败再回退。
 * 服务端对成功的图标已返回 Cache-Control: max-age=86400，浏览器 HTTP 缓存负责命中，这里不重复缓存图片。
 */
const failedServiceUrls = new Set<string>();
const BREAKER_FAILURES = 8;
const BREAKER_PAUSE_MS = 5 * 60 * 1000;
let consecutiveFailures = 0;
let pausedUntil = 0;

const serviceUsable = (): boolean => Date.now() >= pausedUntil;

const noteServiceResult = (ok: boolean): void => {
  if (ok) {
    consecutiveFailures = 0;
    return;
  }
  consecutiveFailures += 1;
  if (consecutiveFailures >= BREAKER_FAILURES) {
    pausedUntil = Date.now() + BREAKER_PAUSE_MS;
    consecutiveFailures = 0;
  }
};

const DEFAULT_TENANT: TENANT = 'tranquility';
const MIN_SIZE = 32;
const MAX_SIZE = 1024;

const isValidSize = (size: number): boolean => {
  return size >= MIN_SIZE && size <= MAX_SIZE && (size & (size - 1)) === 0;
};

const isValidId = (id: number): boolean => {
  return Number.isInteger(id) && id > 0;
};

const defaultVariant = (category: CATEGORY): VARIATION | undefined => {
  switch (category) {
    case 'alliances':
    case 'corporations':
      return 'logo';
    case 'characters':
      return 'portrait';
    case 'types':
      return 'icon';
    default:
      return undefined;
  }
};

export const getImageUrl = (image: IMAGE): string => {
  const { category, id, size, variation, tenant = DEFAULT_TENANT, style } = image;

  const variant = variation ?? defaultVariant(category);

  if (!isValidId(id)) {
    throw new Error(`Invalid ID: ${id}. ID must be a positive integer.`);
  }

  if (size && !isValidSize(size)) {
    throw new Error(
      `Invalid size: ${size}. Size must be a power of 2 between ${MIN_SIZE} and ${MAX_SIZE}.`,
    );
  }

  // 物品图标优先用外部图标服务（若已配置）；渲染图等其他变体仍用官方
  if (
    ICON_SERVICE_BASE &&
    category === 'types' &&
    tenant === DEFAULT_TENANT &&
    (variant === 'icon' || variant === 'bp' || variant === 'bpc') &&
    ICON_SERVICE_SIZES.has(size ?? ICON_SERVICE_DEFAULT_SIZE)
  ) {
    const px = size ?? ICON_SERVICE_DEFAULT_SIZE;
    const prefix = style === 'clean' ? `${ICON_SERVICE_CLEAN_PREFIX}/` : '';
    const url = `${ICON_SERVICE_BASE}/${prefix}${id}_${px}${variant === 'bpc' ? '_bpc' : ''}.png`;
    // 失败过的地址（或服务暂停期间）换备用服务，再不行走官方；官方同样没有 clean 版，clean 失败时用普通版
    if (serviceUsable() && !failedServiceUrls.has(url)) {
      return url;
    }
    if (ICON_SERVICE_FALLBACK_BASE) {
      const backup = `${ICON_SERVICE_FALLBACK_BASE}${url.slice(ICON_SERVICE_BASE.length)}`;
      if (!failedServiceUrls.has(backup)) {
        return backup;
      }
    }
  }

  return getOfficialImageUrl(image);
};

/** 官方图片服务地址，也是外部图标服务取不到时的回退 */
export const getOfficialImageUrl = (image: IMAGE): string => {
  const { category, id, size, variation, tenant = DEFAULT_TENANT } = image;
  const variant = variation ?? defaultVariant(category);
  const base = `${BASE_PATH}/${category}/${id}`;
  const queryParams = [];

  if (size) {
    queryParams.push(`size=${size}`);
  }

  if (tenant !== DEFAULT_TENANT) {
    queryParams.push(`tenant=${tenant}`);
  }

  const query = queryParams.length > 0 ? `?${queryParams.join('&')}` : '';
  return variant ? `${base}/${variant}${query}` : `${base}${query}`;
};

/**
 * 图片加载失败时，把外部图标服务的地址换回官方地址（每张图只换一次）。
 * 返回 undefined 表示这不是外部图标服务的图，或已经换过。
 */
export const officialFallbackFor = (src: string): string | undefined => {
  const fromPrimary = Boolean(ICON_SERVICE_BASE) && src.startsWith(`${ICON_SERVICE_BASE}/`);
  const fromBackup =
    Boolean(ICON_SERVICE_FALLBACK_BASE) && src.startsWith(`${ICON_SERVICE_FALLBACK_BASE}/`);
  if (!fromPrimary && !fromBackup) {
    return undefined;
  }
  const match = ICON_SERVICE_FILE.exec(src);
  if (!match) {
    return undefined;
  }
  failedServiceUrls.add(src);
  if (fromPrimary) {
    noteServiceResult(false);
    // 主服务失败：先试备用服务（同样的路径）
    if (ICON_SERVICE_FALLBACK_BASE) {
      const backup = `${ICON_SERVICE_FALLBACK_BASE}${src.slice(ICON_SERVICE_BASE.length)}`;
      if (!failedServiceUrls.has(backup)) {
        return backup;
      }
    }
  }
  return getOfficialImageUrl({
    category: 'types',
    id: Number(match[1]),
    variation: match[3] ? 'bpc' : 'icon',
    size: Number(match[2]),
  });
};

/**
 * 全局兜底：任何 <img>（含拖拽预览临时插入的）加载外部图标服务的图标失败时回退官方。
 * error 事件不冒泡，所以用捕获阶段监听。
 */
export const installIconFallback = (target: Document = document): void => {
  target.addEventListener(
    'error',
    (event) => {
      const element = event.target;
      if (!(element instanceof HTMLImageElement)) {
        return;
      }
      const fallback = officialFallbackFor(element.currentSrc || element.src);
      if (fallback) {
        element.src = fallback;
      }
    },
    true,
  );
  // 成功加载也要计数：只有“一直失败”才触发整体暂停
  target.addEventListener(
    'load',
    (event) => {
      const element = event.target;
      if (
        element instanceof HTMLImageElement &&
        ICON_SERVICE_BASE &&
        element.src.startsWith(`${ICON_SERVICE_BASE}/`)
      ) {
        noteServiceResult(true);
      }
    },
    true,
  );
};

/**
 * 官方角标（T2、T3、势力……）的地址，来自自家后端图标服务的 `/badges/{new|old}/{名称}.png`（16×16）。
 * 返回按主服务 → 备用服务排好的候选；没有配置外部图标服务时为空（调用方改用文字标签）。
 * 后端还是旧版本、没有这条路由时图片会 404，调用方依次试下一个，全失败再用文字标签。
 */
export const getBadgeUrls = (name: string, set: 'new' | 'old' = 'new'): string[] =>
  [ICON_SERVICE_BASE, ICON_SERVICE_FALLBACK_BASE]
    .filter(Boolean)
    .map((base) => `${base}/badges/${set}/${name}.png`);
