/**
 * 图标组合 → 图标服务的地址。可用的素材和 server/crates/mod-icons 的白名单一致（layout.rs）。
 */
export const SIZES = [32, 64, 128, 256, 512, 1024] as const;
export const LAYERS = ['bpo', 'bpc'] as const;
export type Layer = (typeof LAYERS)[number];
export const BADGE_SETS = ['old', 'new'] as const;
export type BadgeSet = (typeof BADGE_SETS)[number];

/** 角标按位置分三组：左上、右上、右下，每个位置最多一个 */
export const BADGES = {
  meta: [
    't1',
    't2',
    't3',
    'faction',
    'deadspace',
    'officer',
    'storyline',
    'abyssal',
    'aberrant',
    'academy',
    'nes',
    'timelimited',
    'structure-t1',
    'structure-t2',
    'structure-faction',
    't4',
    'early-t1',
    'early-t2',
    'early-t3',
  ],
  clone: ['alpha', 'omega'],
  module: ['high', 'medium', 'low', 'rig', 'subsystem'],
} as const;
export type Corner = keyof typeof BADGES;
export const CORNERS = Object.keys(BADGES) as Corner[];

/** 未发布的角标：客户端里有，但没有物品使用；列在最后 */
const UNPUBLISHED_BADGES: readonly string[] = ['t4', 'early-t1', 'early-t2', 'early-t3'];
export const isUnpublishedBadge = (name: string) => UNPUBLISHED_BADGES.includes(name);

/** 一套里有哪些角标：最早的科技等级图案只在旧版里 */
export const badgeNames = (set: BadgeSet, corner: Corner): readonly string[] =>
  BADGES[corner].filter((name) => set === 'old' || !name.startsWith('early-'));

export interface PlacedBadge {
  set: BadgeSet;
  /** 不含位置前缀，如 `t2` */
  name: string;
}

export interface Composition {
  size: number;
  icon?: number;
  /** 图标是蓝图时用它的拷贝图 */
  copy?: boolean;
  background?: Layer;
  overlay?: Layer;
  badges: Partial<Record<Corner, PlacedBadge>>;
}

/** 损伤控制 II：图标四周透明，选了背景能看出变化（舰船图标不透明，会盖住背景） */
export const DEFAULT_ICON = 2048;
export const DEFAULT_SIZE = 128;

const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const oneOf = <T extends string>(list: readonly T[], value: string): T | undefined =>
  list.find((item) => item === value);

const placed = (composition: Composition) =>
  CORNERS.flatMap((corner) => {
    const badge = composition.badges[corner];
    return badge ? [{ set: badge.set, name: `${corner}-${badge.name}` }] : [];
  });
const badgeList = (composition: Composition): string =>
  placed(composition)
    .map(({ set, name }) => `${set}:${name}`)
    .join(',');

/** 页面网址里的参数 → 组合；认不出的值忽略。没有 `icon` 参数时用默认物品，`none` 表示不要图标 */
export function parseComposition(query: Record<string, unknown>): Composition {
  const icon = text(query.icon);
  const badges: Composition['badges'] = {};
  for (const token of text(query.badges).split(',')) {
    const [, set, corner, name] = /^(\w+):(\w+)-(.+)$/.exec(token) ?? [];
    const knownSet = oneOf(BADGE_SETS, set ?? '');
    const knownCorner = oneOf(CORNERS, corner ?? '');
    if (knownSet && knownCorner && name && badgeNames(knownSet, knownCorner).includes(name)) {
      badges[knownCorner] = { set: knownSet, name };
    }
  }
  return {
    size: SIZES.find((size) => String(size) === query.size) ?? DEFAULT_SIZE,
    icon: icon === 'none' ? undefined : /^[1-9]\d{0,8}$/.test(icon) ? Number(icon) : DEFAULT_ICON,
    ...(query.look === 'copy' && { copy: true }),
    background: oneOf(LAYERS, text(query.background)),
    overlay: oneOf(LAYERS, text(query.overlay)),
    badges,
  };
}

export const compositionQuery = (composition: Composition): Record<string, string> => ({
  icon: String(composition.icon ?? 'none'),
  ...(composition.copy && { look: 'copy' }),
  ...(composition.background && { background: composition.background }),
  ...(composition.overlay && { overlay: composition.overlay }),
  ...(badgeList(composition) && { badges: badgeList(composition) }),
  size: String(composition.size),
});

/** 有没有东西可画：叠加层只给下面的图加颜色，下面必须有图标或背景 */
export const isDrawable = (composition: Composition): boolean =>
  Boolean(composition.icon || composition.background) ||
  (!composition.overlay && placed(composition).length > 0);

/** 只选了一个角标、没有别的内容时，这个角标原图（16×16）的地址 */
export function badgePath(composition: Composition): string | undefined {
  const [badge, ...others] = placed(composition);
  if (!badge || others.length || composition.icon || composition.background || composition.overlay)
    return undefined;
  return `/badges/${badge.set}/${badge.name}.png`;
}

/**
 * 能用原有链接表示时返回它（旧版服务也认）：有图标，背景和叠加层同时是一种或都没有，角标出自同一套。
 * 蓝图、反应公式和遗物的图标自带背景，原有链接的 `_bpo` / `_bpc` 对它们是另外的意思，所以加了图层就不能用。
 * 蓝图拷贝图（`copy`）就是蓝图的 `_bpc`。
 */
export function classicPath(
  composition: Composition,
  hasOwnBackground: boolean,
): string | undefined {
  const { icon, size, copy, background, overlay } = composition;
  if (!icon || background !== overlay || (background && (hasOwnBackground || copy)))
    return undefined;
  const badges = placed(composition);
  const set = badges[0]?.set;
  if (badges.some((badge) => badge.set !== set)) return undefined;
  const variant = copy ? 'bpc' : background;
  const file = `/clean/${icon}_${size}${variant ? `_${variant}` : ''}.png`;
  return set ? `${file}?add=${badges.map((badge) => badge.name).join(',')}&badges=${set}` : file;
}

/** 原有链接做不到的地方 */
export type ClassicBlocker =
  'noIcon' | 'copyLayers' | 'ownBackground' | 'mixedLayers' | 'mixedBadges';

/**
 * 只能用原有链接时（服务没有自由组合接口，或者要蓝图拷贝图）怎么出图。`_bpo` / `_bpc` 总是把背景和叠加层一起画，
 * 所以只选了其中一层时补上另一层（`added`）；真的做不到时列出是哪几项（`blocked`）。
 */
export function classicResult(
  composition: Composition,
  hasOwnBackground: boolean,
): { path?: string; added?: 'background' | 'overlay'; blocked: ClassicBlocker[] } {
  const { icon, background, overlay } = composition;
  const look = background ?? overlay;
  const blocked: ClassicBlocker[] = [];
  if (!icon) blocked.push('noIcon');
  if (icon && look && composition.copy) blocked.push('copyLayers');
  else if (icon && look && hasOwnBackground) blocked.push('ownBackground');
  if (background && overlay && background !== overlay) blocked.push('mixedLayers');
  if (new Set(placed(composition).map((badge) => badge.set)).size > 1) blocked.push('mixedBadges');
  if (blocked.length) return { blocked };
  return {
    path: classicPath({ ...composition, background: look, overlay: look }, hasOwnBackground),
    ...(background !== overlay && { added: background ? 'overlay' : 'background' }),
    blocked,
  };
}

/** 自由组合接口的地址；它没有蓝图拷贝图 */
export function composePath(composition: Composition): string {
  const { icon, size, background, overlay } = composition;
  const badges = badgeList(composition);
  const params = [
    icon && `icon=${icon}`,
    background && `background=${background}`,
    overlay && `overlay=${overlay}`,
    badges && `badges=${badges}`,
  ].filter(Boolean);
  return `/compose/${size}.png?${params.join('&')}`;
}

const escapeHtml = (value: string): string =>
  value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

export const markdownImage = (url: string, alt: string): string =>
  `![${alt.replace(/[[\]\\]/g, '\\$&')}](${url})`;
export const htmlImage = (url: string, alt: string, size: number): string =>
  `<img src="${escapeHtml(url)}" alt="${escapeHtml(alt)}" width="${size}" height="${size}">`;
