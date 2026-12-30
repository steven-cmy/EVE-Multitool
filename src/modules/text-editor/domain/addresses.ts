import { linkKind } from '@/shared/eve-text/links';
import { isNpcStation } from '@/core/sde/npcNames';

/**
 * 游戏内链接的地址。写法来自 CCP 开发文档的 EVE HTML 页，和抽查的公开介绍：
 * https://developers.eveonline.com/docs/guides/eve-html/
 */

const SYSTEM_TYPE = 5;
/** 角色的类型按血统分 1373 到 1386；固定用一个，点不点得开还没有在游戏里试过 */
const CHARACTER_TYPES = { first: 1373, last: 1386, used: 1377 };
const ENTITY_TYPES = { character: CHARACTER_TYPES.used, corporation: 2, alliance: 16159 };

export const typeAddress = (typeID: number) => `showinfo:${typeID}`;
const thingAddress = (typeID: number, id: number) => `showinfo:${typeID}//${id}`;
export const systemAddress = (id: number) => thingAddress(SYSTEM_TYPE, id);
export const stationAddress = (typeID: number, id: number) => thingAddress(typeID, id);
export const entityAddress = (kind: keyof typeof ENTITY_TYPES, id: number) =>
  thingAddress(ENTITY_TYPES[kind], id);
export const fittingAddress = (dna: string) => `fitting:${dna}`;
export const killAddress = (id: number, hash: string) => `killReport:${id}:${hash}`;
export const warAddress = (id: number) => `warReport:${id}`;

/** 这条链接在这里就能生成，不用从游戏里拿（玩家建筑的不行） */
export function canBuild(href: string): boolean {
  const kind = linkKind(href);
  if (kind !== 'showinfo') return ['fitting', 'killReport', 'warReport', 'web'].includes(kind);
  const [, type, id] = /^showinfo:(\d+)(?:\/\/(\d+))?$/i.exec(href.trim()) ?? [];
  if (!type) return false;
  if (!id) return true;
  const typeID = Number(type);
  return (
    [SYSTEM_TYPE, ENTITY_TYPES.corporation, ENTITY_TYPES.alliance].includes(typeID) ||
    (typeID >= CHARACTER_TYPES.first && typeID <= CHARACTER_TYPES.last) ||
    isNpcStation(Number(id))
  );
}

// ---------- 自己填编号 ----------

const HASH = '[0-9a-f]{40}';
/** 认出来就返回整理好的编号，形状不对返回 undefined */
const SHAPES = {
  joinChannel: (value: string) => {
    // 游戏给的地址后面可能有 `//None//None`，推断可以省
    const id = value.replace(/\/\/none\/\/none$/, '');
    if (/^[0-9a-f]{32}$/.test(id)) return `player_${id}`;
    return /^(?:player_(?:[0-9a-f]{32}|-?\d+)|-\d+)$/.test(id) ? id : undefined;
  },
  overviewPreset: (value: string) => {
    if (new RegExp(`^${HASH}$`).test(value)) return `${value}//1`;
    return new RegExp(`^${HASH}//\\d+$`).test(value) ? value : undefined;
  },
  sharedSetting: (value: string) =>
    new RegExp(`^${HASH}//\\d+//\\d+$`).test(value) ? value : undefined,
};
export type ManualKind = keyof typeof SHAPES;
export const isManualKind = (kind: string): kind is ManualKind =>
  Object.prototype.hasOwnProperty.call(SHAPES, kind);

const decode = (text: string) =>
  text
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&');

/** 贴了整个标签时取里面的地址，否则就是贴的内容 */
const addressesIn = (input: string): string[] => {
  const text = decode(input);
  const inTags = [...text.matchAll(/<(?:a\s[^<>]*?href|url)\s*=\s*(?:"([^"]*)|'([^']*)|([^"'>]+))/gi)];
  return inTags.length ? inTags.map((m) => m[1] ?? m[2] ?? m[3]!) : [text];
};

/** 读用户填的编号；多贴的标签、前缀、引号和空格去掉。编号本身对不对查不出来 */
export function readManual(kind: ManualKind, input: string): string | undefined {
  for (const raw of addressesIn(input)) {
    const value = raw.replace(/[\s"'<>]+/g, '').toLowerCase();
    const prefix = `${kind.toLowerCase()}:`;
    const id = SHAPES[kind](value.startsWith(prefix) ? value.slice(prefix.length) : value);
    if (id) return `${kind}:${id}`;
  }
  return undefined;
}

// ---------- 击毁报告和战争 ----------

const toId = (digits: string | undefined) => {
  const id = Number(digits);
  return Number.isSafeInteger(id) && id > 0 ? id : undefined;
};

/** 认 zKillboard 网址、ESI 网址、游戏里的链接和编号；后两种网址带着 hash */
export function readKill(input: string): { id: number; hash?: string } | undefined {
  const text = input.trim();
  const full =
    new RegExp(`killReport:(\\d+):(${HASH})`, 'i').exec(text) ??
    new RegExp(`/killmails/(\\d+)/(${HASH})`, 'i').exec(text);
  const id = toId(full?.[1] ?? /zkillboard\.com\/kill\/(\d+)/i.exec(text)?.[1] ?? /^\d+$/.exec(text)?.[0]);
  return id ? { id, hash: full?.[2]?.toLowerCase() } : undefined;
}

export const readWar = (input: string): number | undefined => {
  const text = input.trim();
  return toId(
    /(?:warReport:|zkillboard\.com\/war\/)(\d+)/i.exec(text)?.[1] ?? /^\d+$/.exec(text)?.[0],
  );
};
