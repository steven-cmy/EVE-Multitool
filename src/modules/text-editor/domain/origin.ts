import type { WayBack } from '@/shared/eve-text/handoff';
import type { UseId } from '@/shared/eve-text/uses';

/** 从别的页面带来、改完还要带回去的草稿。这个标签页里刷新后仍然记得 */
export interface Origin {
  draftId: string;
  /** 带来时的原文；没有改过就原样带回 */
  markup: string;
  use: UseId;
  back: WayBack;
}

const KEY = 'text-editor.origin';

export function readOrigin(): Origin | undefined {
  try {
    const value = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as Origin | null;
    return typeof value?.draftId === 'string' && typeof value.back?.path === 'string'
      ? value
      : undefined;
  } catch {
    return undefined;
  }
}
export function saveOrigin(origin: Origin): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(origin));
  } catch {
    // 存不下时，刷新前仍然能带回
  }
}
export function forgetOrigin(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // 同上
  }
}
