import type { Router } from 'vue-router';
import type { UseId } from './uses';

/**
 * 别的页面带着文字打开文本编辑器，改完再带回去。只在换页的一瞬间交接，取走就清空；
 * 编辑器收下后存成草稿，刷新不丢。
 */
export interface WayBack {
  /** 带回哪个页面 */
  path: string;
  /** 回去时原样交还，要能存成 JSON */
  context: unknown;
}
export interface TextForEditor {
  /** 游戏里的原文 */
  markup: string;
  use: UseId;
  /** 草稿名称 */
  name: string;
  back?: WayBack;
}

let outgoing: TextForEditor | undefined;
let returned: (WayBack & { markup: string }) | undefined;

export function openTextEditor(router: Router, text: TextForEditor) {
  outgoing = text;
  return router.push({ name: 'text-editor' });
}
export function takeTextForEditor(): TextForEditor | undefined {
  const text = outgoing;
  outgoing = undefined;
  return text;
}

export function returnText(router: Router, back: WayBack, markup: string) {
  returned = { ...back, markup };
  return router.push(back.path);
}
export function takeReturnedText(path: string) {
  const text = returned?.path === path ? returned : undefined;
  returned = undefined;
  return text;
}
