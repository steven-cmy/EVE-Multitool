import type { EveText, Line, Run } from '@/shared/eve-text/format';
import { isUseId, type MotdDefault, type UseId } from '@/shared/eve-text/uses';

/**
 * 草稿存在本机，一份一个键：两个标签页写不同的草稿互不影响；写同一份时靠 `rev` 发现，
 * 后写的那边另存一份，谁也不盖掉谁。
 */
export interface Draft {
  id: string;
  /** 用户起的名字；空着时界面用开头的文字代替 */
  name: string;
  use: UseId;
  motdDefault: MotdDefault;
  /** 复制出去的原文压缩 */
  short: boolean;
  text: EveText;
  updated: number;
  /** 每存一次换一个，用来发现别的标签页改过 */
  rev: string;
}

const PREFIX = 'text-editor.draft.';
const CURRENT = 'text-editor.current';

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;
const isColor = (value: unknown) => typeof value === 'string' && /^#[0-9a-f]{8}$/.test(value);
const isSize = (value: unknown) => Number.isInteger(value) && (value as number) > 0;
const isFont = (value: unknown) =>
  isObject(value) &&
  (value.size === undefined || isSize(value.size)) &&
  (value.color === undefined || isColor(value.color));
const isRun = (value: unknown): value is Run =>
  isFont(value) &&
  typeof (value as unknown as Run).text === 'string' &&
  ['undefined', 'string'].includes(typeof (value as unknown as Run).href);
const isLine = (value: unknown): value is Line =>
  isObject(value) &&
  Array.isArray(value.runs) &&
  value.runs.every(isRun) &&
  (value.end === undefined || isFont(value.end));
const isText = (value: unknown): value is EveText =>
  isObject(value) &&
  Array.isArray(value.lines) &&
  value.lines.length > 0 &&
  value.lines.every(isLine) &&
  isFont(value.base) &&
  isSize((value.base as Record<string, unknown>).size) &&
  isColor((value.base as Record<string, unknown>).color);

export function readDraft(id: string): Draft | undefined {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(PREFIX + id) ?? 'null');
    if (!isObject(value) || !isUseId(value.use) || !isText(value.text)) return undefined;
    return {
      id,
      name: typeof value.name === 'string' ? value.name : '',
      use: value.use,
      motdDefault: value.motdDefault === 'pink' ? 'pink' : 'white',
      short: value.short === true,
      text: value.text,
      updated: Number(value.updated) || 0,
      rev: String(value.rev),
    };
  } catch {
    return undefined;
  }
}

/** 全部草稿，最近改的在前 */
export function listDrafts(): Draft[] {
  const drafts: Draft[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)!;
      const draft = key.startsWith(PREFIX) ? readDraft(key.slice(PREFIX.length)) : undefined;
      if (draft) drafts.push(draft);
    }
  } catch {
    // 浏览器禁用了本地存储
  }
  return drafts.sort((a, b) => b.updated - a.updated);
}

const unique = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

export const newDraft = (use: UseId, text: EveText): Draft => ({
  id: unique(),
  name: '',
  use,
  motdDefault: 'white',
  short: false,
  text,
  updated: 0,
  rev: '',
});

export type SaveResult =
  | { kind: 'saved' | 'copied'; draft: Draft }
  /** 存不下，或浏览器禁用了本地存储 */
  | { kind: 'failed' };

/** 存草稿。存着的那份被别的标签页改过或删掉了，就另存成新的一份（`copied`） */
export function saveDraft(draft: Draft): SaveResult {
  const next = { ...draft, updated: Date.now(), rev: unique() };
  try {
    const stored = localStorage.getItem(PREFIX + draft.id);
    const same = stored === null ? !draft.rev : readDraft(draft.id)?.rev === draft.rev;
    if (!same) next.id = unique();
    const { id, ...value } = next;
    localStorage.setItem(PREFIX + id, JSON.stringify(value));
    return { kind: same ? 'saved' : 'copied', draft: next };
  } catch {
    return { kind: 'failed' };
  }
}

export function deleteDraft(id: string): void {
  try {
    localStorage.removeItem(PREFIX + id);
  } catch {
    // 没有本地存储，也就没有草稿
  }
}

/** 这个标签页正在写哪一份：刷新后接着写 */
export const rememberCurrent = (id: string): void => {
  try {
    sessionStorage.setItem(CURRENT, id);
  } catch {
    // 存不下时刷新后打开最近改过的那份
  }
};

/** 打开页面时用哪一份：这个标签页上次写的，否则最近改过的 */
export function startingDraft(): Draft | undefined {
  let id: string | null = null;
  try {
    id = sessionStorage.getItem(CURRENT);
  } catch {
    // 同上
  }
  return (id && readDraft(id)) || listDrafts()[0];
}
