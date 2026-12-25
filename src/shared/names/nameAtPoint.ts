import { findOfficialNames } from '@/core/sde/officialNames';
import type { Box } from '@/shared/ui/popoverPlacement';

export interface HoveredName {
  originals: string[];
  /** 名称所在那一行文字的位置 */
  box: Box;
}

/** 画在 canvas 上的，或不接收指针的文字：由画它的地方说出指针对应的是哪段文字、在屏幕的什么位置 */
export type DrawnText = (x: number, y: number) => { text: string; box: Box } | undefined;
const drawn = new WeakMap<Element, DrawnText>();
/** 指针和文字都算进来的范围：文字在指针旁边时，提示两边都不压 */
export const aroundPointer = (box: Box, x: number, y: number): Box => ({
  left: Math.min(box.left, x),
  top: Math.min(box.top, y),
  right: Math.max(box.right, x),
  bottom: Math.max(box.bottom, y),
});
export const setDrawnText = (element: Element, find: DrawnText): void => void drawn.set(element, find);

/** 名称可能被高亮等标签拆开，往上看几层 */
const MAX_LEVELS = 3;
/** 再长就是整段内容了，不往上找 */
const MAX_TEXT = 600;

const textNodes = (root: Element): Text[] => {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  while (walker.nextNode()) nodes.push(walker.currentNode as Text);
  return nodes;
};

/** 只有图标的地方，名称写在图片的 `alt` 或外面某层的 `title`（SVG 里是 title 标签）里 */
function* captionsOf(target: Element): Generator<{ text: string; element: Element }> {
  if (target instanceof HTMLImageElement) yield { text: target.alt, element: target };
  for (let element: Element | null = target; element; element = element.parentElement) {
    const text =
      element.getAttribute('title') || element.querySelector(':scope > title')?.textContent;
    if (text) {
      yield { text, element };
      return;
    }
  }
}

const allNames = (text: string, lang: string, box: Box): HoveredName | undefined => {
  if (text.length > MAX_TEXT) return undefined;
  const originals = [...new Set(findOfficialNames(text, lang).flatMap((match) => match.originals))];
  return originals.length ? { originals, box } : undefined;
};

/** 指针下面的英文官方名称和它的原文；没有时为空 */
export function nameAtPoint(target: Element, x: number, y: number, lang: string): HoveredName | undefined {
  // 它的弹窗里已经写了原文，不再另外提示
  if (target.closest('[data-own-names]')) return undefined;
  const label = drawn.get(target)?.(x, y);
  if (label) return allNames(label.text, lang, label.box);
  const written = nameInText(target, x, y, lang);
  if (written) return written;
  for (const { text, element } of captionsOf(target)) {
    const found = allNames(text, lang, element.getBoundingClientRect());
    if (found) return found;
  }
  return undefined;
}

function nameInText(target: Element, x: number, y: number, lang: string): HoveredName | undefined {
  const inside = (box: DOMRect) =>
    x >= box.left - 1 && x <= box.right + 1 && y >= box.top - 1 && y <= box.bottom + 1;

  if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
    // 输入框里的文字量不到位置，只认整个内容就是一个名称的
    const text = target.value.trim();
    const [match] = text.length <= MAX_TEXT ? findOfficialNames(text, lang) : [];
    return match && match.start === 0 && match.end === text.length
      ? { originals: match.originals, box: target.getBoundingClientRect() }
      : undefined;
  }

  let element: Element | null = target;
  for (let level = 0; element && level < MAX_LEVELS; level++, element = element.parentElement) {
    const text = element.textContent ?? '';
    // 第一层是指针正下方的元素，长说明里也可能有名称
    if (text.length > (level ? MAX_TEXT : MAX_TEXT * 5)) return undefined;
    const matches = findOfficialNames(text, lang);
    if (!matches.length) continue;
    const nodes = textNodes(element);
    const at = (offset: number, end: boolean): [Text, number] | undefined => {
      let passed = 0;
      for (const node of nodes) {
        const length = node.data.length;
        if (offset < passed + length || (end && offset === passed + length)) return [node, offset - passed];
        passed += length;
      }
      return undefined;
    };
    for (const { start, end, originals } of matches) {
      const from = at(start, false);
      const to = at(end, true);
      if (!from || !to) continue;
      const range = document.createRange();
      range.setStart(...from);
      range.setEnd(...to);
      const box = [...range.getClientRects()].find(inside);
      if (box) return { originals, box };
    }
  }
  return undefined;
}
