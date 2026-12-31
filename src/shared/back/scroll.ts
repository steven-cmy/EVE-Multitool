/**
 * 记下和放回滚动位置：整页，以及页面里自己滚动的面板。
 * 自己负责位置的列表（虚拟列表按行恢复）加 `data-own-scroll`，这里跳过。
 */
export interface ScrollMark {
  /** 空的是整页 */
  selector: string;
  /** 同样选择器的第几个 */
  index: number;
  top: number;
  left: number;
  /** 虚拟列表顶上那一行和它露出的位置：行高不一，重新打开后同样的高度对不上同一行 */
  row?: { id: string; offset: number };
}

/** 内容是陆续加载的：等它长到够高，最多等这么久 */
const GIVE_UP_MS = 10_000;
/** 用户自己动了就不再放回 */
/** 虚拟列表量完行高会再挪动，顶上那行连着对上这么多帧才算好 */
const STEADY_FRAMES = 6;
/** 顶上那行不在画出来的几行里：依次到上下几屏找，每处等几帧画完；都没有就回到原来的高度 */
const LOOK_AT = [0, -0.6, 0.6, -1.2, 1.2, -1.8, 1.8, 0];
const LOOK_FRAMES = 4;
/** 列表一直在变时也不会没完没了 */
const ROW_TRIES = 90;
const TAKE_OVER = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;

const scrolled = new Set<Element>();

export function watchScroll(): void {
  document.addEventListener(
    'scroll',
    ({ target }) => {
      if (target instanceof Element && target.closest('main')) scrolled.add(target);
    },
    { capture: true, passive: true },
  );
}

const selectorOf = (element: Element): string => {
  // 第一个类名是组件自己的，后面的可能是状态
  const [name] = element.classList;
  return element.tagName.toLowerCase() + (name ? `.${CSS.escape(name)}` : '');
};

const rowsOf = (list: Element): Element[] => {
  const rows = [...list.querySelectorAll('.v-vl-visible-items tbody > tr')];
  return rows.length > 0 ? rows : [...list.querySelectorAll('.v-vl-visible-items > *')];
};

const rowId = (row: Element): string =>
  `${row.querySelector('a[href]')?.getAttribute('href') ?? ''}|${(row.textContent ?? '').trim().slice(0, 40)}`;

const topRow = (list: Element): ScrollMark['row'] => {
  if (!list.classList.contains('v-vl')) return undefined;
  const { top } = list.getBoundingClientRect();
  const row = rowsOf(list).find((item) => item.getBoundingClientRect().bottom > top + 1);
  return row && { id: rowId(row), offset: row.getBoundingClientRect().top - top };
};

/** 把那一行挪回原来的位置；返回差多少，没找到是 undefined */
const alignRow = (list: Element, { id, offset }: NonNullable<ScrollMark['row']>) => {
  const row = rowsOf(list).find((item) => rowId(item) === id);
  if (!row) return undefined;
  const delta = row.getBoundingClientRect().top - list.getBoundingClientRect().top - offset;
  if (Math.abs(delta) > 1) list.scrollBy({ top: delta, behavior: 'instant' });
  return Math.abs(delta);
};

export function captureScroll(): ScrollMark[] {
  // 整页的总是记：回到没滚动过的页面时要回到顶上
  const marks: ScrollMark[] = [
    { selector: '', index: 0, top: window.scrollY, left: window.scrollX },
  ];
  for (const element of scrolled) {
    if (!element.isConnected) {
      scrolled.delete(element);
      continue;
    }
    const { scrollTop: top, scrollLeft: left } = element;
    if ((top <= 0 && left <= 0) || element.closest('[data-own-scroll]')) continue;
    const selector = selectorOf(element);
    const index = [...document.querySelectorAll(`main ${selector}`)].indexOf(element);
    if (index >= 0) marks.push({ selector, index, top, left, row: topRow(element) });
  }
  return marks;
}

const find = ({ selector, index }: ScrollMark): Element | null | undefined =>
  selector ? document.querySelectorAll(`main ${selector}`)[index] : document.scrollingElement;

/** 放回去；返回停止的函数 */
export function restoreScroll(marks: ScrollMark[]): () => void {
  let left = marks;
  let frame = 0;
  const until = performance.now() + GIVE_UP_MS;
  const aligning = new Map<ScrollMark, { steady: number; tries: number; missed: number }>();
  const stop = (): void => {
    cancelAnimationFrame(frame);
    for (const type of TAKE_OVER) window.removeEventListener(type, stop, true);
  };
  const step = (): void => {
    left = left.filter((mark) => {
      const element = find(mark);
      if (!element) return true;
      const state = aligning.get(mark);
      if (state && mark.row) {
        const delta = alignRow(element, mark.row);
        state.tries += 1;
        state.steady = delta !== undefined && delta <= 1 ? state.steady + 1 : 0;
        if (delta === undefined) {
          state.missed += 1;
          if (state.missed % LOOK_FRAMES === 0) {
            const screens = LOOK_AT[state.missed / LOOK_FRAMES];
            if (screens === undefined) return false;
            element.scrollTo({
              top: mark.top + screens * element.clientHeight,
              behavior: 'instant',
            });
          }
        }
        return state.steady < STEADY_FRAMES && state.tries < ROW_TRIES;
      }
      element.scrollTo({ top: mark.top, left: mark.left, behavior: 'instant' });
      const away =
        Math.abs(element.scrollTop - mark.top) > 1 || Math.abs(element.scrollLeft - mark.left) > 1;
      if (!away && mark.row) aligning.set(mark, { steady: 0, tries: 0, missed: 0 });
      return away || mark.row !== undefined;
    });
    if (left.length === 0 || performance.now() > until) stop();
    else frame = requestAnimationFrame(step);
  };
  if (marks.length > 0) {
    for (const type of TAKE_OVER)
      window.addEventListener(type, stop, { capture: true, passive: true });
    frame = requestAnimationFrame(step);
  }
  return stop;
}
