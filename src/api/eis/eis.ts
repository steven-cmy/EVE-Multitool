import axios from 'axios';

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
}

/**
 * TurtleTools（SentientTurtle/EVE-TurtleTools）的替代图标，只提供按 typeID 命名的 64px PNG：
 * `{typeID}_64.png`、蓝图拷贝 `{typeID}_64_bpc.png`。它的 README 没有给出公开地址，
 * 所以这里不写死任何域名：只有构建时设置了 VITE_TURTLE_ICON_BASE（指向自行托管的图标目录）才启用，
 * 未设置时全部走官方图片服务。启用后记得把该域名加进 CSP 的 img-src。
 */
const TURTLE_BASE = ((import.meta.env.VITE_TURTLE_ICON_BASE as string | undefined) ?? '')
  .trim()
  .replace(/\/+$/, '');
const TURTLE_SIZE = 64;
const TURTLE_FILE = /\/(\d+)_64(_bpc)?\.png$/;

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
  const { category, id, size, variation, tenant = DEFAULT_TENANT } = image;

  const variant = variation ?? defaultVariant(category);

  if (!isValidId(id)) {
    throw new Error(`Invalid ID: ${id}. ID must be a positive integer.`);
  }

  if (size && !isValidSize(size)) {
    throw new Error(
      `Invalid size: ${size}. Size must be a power of 2 between ${MIN_SIZE} and ${MAX_SIZE}.`,
    );
  }

  // 物品图标优先用 TurtleTools；它只有 64px，更大的尺寸仍用官方
  if (
    TURTLE_BASE &&
    category === 'types' &&
    tenant === DEFAULT_TENANT &&
    (!size || size <= TURTLE_SIZE) &&
    (variant === 'icon' || variant === 'bp' || variant === 'bpc')
  ) {
    return `${TURTLE_BASE}/${id}_64${variant === 'bpc' ? '_bpc' : ''}.png`;
  }

  return getOfficialImageUrl(image);
};

/** 官方图片服务地址，也是 TurtleTools 取不到时的回退 */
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

export const getVariations = async (
  category: CATEGORY,
  id: ID,
  tenant: TENANT = DEFAULT_TENANT,
): Promise<string[]> => {
  if (!isValidId(id)) {
    throw new Error(`Invalid ID: ${id}. ID must be a positive integer.`);
  }

  const params = tenant !== DEFAULT_TENANT ? `?tenant=${tenant}` : '';
  try {
    const response = await axios.get(`${BASE_PATH}/${category}/${id}${params}`);
    return response.data;
  } catch (error) {
    if (axios.isAxiosError(error)) {
      throw new Error(`Failed to fetch variations: ${error.message}`);
    }
    throw error;
  }
};

/**
 * 图片加载失败时，把 TurtleTools 地址换回官方地址（每张图只换一次）。
 * 返回 undefined 表示这不是 TurtleTools 的图，或已经换过。
 */
export const officialFallbackFor = (src: string): string | undefined => {
  if (!TURTLE_BASE || !src.startsWith(`${TURTLE_BASE}/`)) {
    return undefined;
  }
  const match = TURTLE_FILE.exec(src);
  if (!match) {
    return undefined;
  }
  return getOfficialImageUrl({
    category: 'types',
    id: Number(match[1]),
    variation: match[2] ? 'bpc' : 'icon',
    size: TURTLE_SIZE,
  });
};

/**
 * 全局兜底：任何 <img>（含拖拽预览临时插入的）加载 TurtleTools 图标失败时回退官方。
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
};
