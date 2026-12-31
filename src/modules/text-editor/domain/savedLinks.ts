import type { EveLink } from '@/shared/eve-text/links';

/** 「我的链接」：从游戏里拿来的链接，只存在本机。地址原样保留，同一个地址只存一条 */
export interface SavedLink extends EveLink {
  /** 列表里显示的名字；插入时用 `text` */
  name: string;
}

export const LINKS_KEY = 'text-editor.links';

const isLink = (value: unknown): value is SavedLink => {
  const link = value as Partial<SavedLink> | null;
  return (
    typeof link?.href === 'string' &&
    !!link.href &&
    typeof link.text === 'string' &&
    typeof link.name === 'string'
  );
};

export function listLinks(): SavedLink[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(LINKS_KEY) ?? '[]');
    return Array.isArray(value) ? value.filter(isLink) : [];
  } catch {
    return [];
  }
}

/** 每次都从存着的那份改起，不盖掉别的标签页刚存的；存不下返回 false */
const update = (change: (links: SavedLink[]) => SavedLink[]): boolean => {
  try {
    localStorage.setItem(LINKS_KEY, JSON.stringify(change(listLinks())));
    return true;
  } catch {
    return false;
  }
};

/** 新的放在前面；已经存着的不动 */
export const addLinks = (added: SavedLink[]): boolean =>
  update((links) => {
    const known = new Set(links.map(({ href }) => href));
    return [...added.filter(({ href }) => !known.has(href)), ...links];
  });

export const renameLink = (href: string, name: string): boolean =>
  update((links) => links.map((link) => (link.href === href ? { ...link, name } : link)));

export const removeLink = (href: string): boolean =>
  update((links) => links.filter((link) => link.href !== href));
