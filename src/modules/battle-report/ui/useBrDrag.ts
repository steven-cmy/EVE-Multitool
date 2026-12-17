import { onBeforeUnmount, ref } from 'vue';
import type { PartyKey } from '@/modules/battle-report/domain/sides';

/** 鼠标移动这么远才算开始拖，之内是点击 */
const MOUSE_SLOP = 4;
/** 触屏按住这么久开始拖 */
const HOLD_MS = 300;
/** 按住期间移动超过这么远就是在滚动页面 */
const TOUCH_SLOP = 8;
/** 离边缘这么近时自动滚动 */
const EDGE = 60;
const SCROLL_STEP = 14;
/** 松手后这么久内的 click 仍算拖拽带出来的 */
const CLICK_GRACE_MS = 400;

export interface DragState {
  party: PartyKey;
  from: string;
}

interface Pending extends DragState {
  pointerId: number;
  touch: boolean;
  source: HTMLElement;
  x: number;
  y: number;
  timer?: ReturnType<typeof setTimeout>;
}

/**
 * 把联盟/军团拖到别的团队。落点是带 `data-drop-side` 的元素；
 * 只有真的开始拖了才吞掉随后的 click，单击、轻点照旧打开链接。
 */
export function useBrDrag(move: (party: PartyKey, target: string) => void) {
  const dragging = ref<DragState | null>(null);
  const over = ref<string | null>(null);
  let pending: Pending | undefined;
  let ghost: HTMLElement | undefined;
  let grab = { x: 0, y: 0 };
  let point = { x: 0, y: 0 };
  let frame: number | undefined;
  let swallow = false;
  let swallowTimer: ReturnType<typeof setTimeout> | undefined;

  const targetAt = (x: number, y: number): string | null =>
    document.elementFromPoint?.(x, y)?.closest<HTMLElement>('[data-drop-side]')?.dataset.dropSide ??
    null;

  const place = () => {
    if (ghost) ghost.style.transform = `translate(${point.x - grab.x}px, ${point.y - grab.y}px)`;
    over.value = targetAt(point.x, point.y);
  };

  const makeGhost = (source: HTMLElement) => {
    const rect = source.getBoundingClientRect();
    // 连同外层列表一起复制，列表上的样式才对得上
    const list = (source.parentElement?.cloneNode(false) ??
      document.createElement('ul')) as HTMLElement;
    list.appendChild(source.cloneNode(true));
    list.classList.add('br-ghost');
    Object.assign(list.style, {
      position: 'fixed',
      left: '0',
      top: '0',
      width: `${rect.width}px`,
      margin: '0',
      padding: '4px 8px',
      opacity: '0.85',
      pointerEvents: 'none',
      zIndex: '3000',
      background: 'var(--panel)',
      border: '1px solid var(--line)',
      borderRadius: 'var(--radius)',
    });
    document.body.appendChild(list);
    grab = { x: point.x - rect.left, y: point.y - rect.top };
    return list;
  };

  /** 竖着滚得动的最近祖先；没有就滚整个窗口 */
  const scrollerOf = (el: HTMLElement): HTMLElement | null => {
    for (let node = el.parentElement; node && node !== document.body; node = node.parentElement) {
      const { overflowY } = getComputedStyle(node);
      if ((overflowY === 'auto' || overflowY === 'scroll') && node.scrollHeight > node.clientHeight)
        return node;
    }
    return null;
  };

  const autoScroll = (scroller: HTMLElement | null) => {
    const { x, y } = point;
    const step = y < EDGE ? -SCROLL_STEP : y > window.innerHeight - EDGE ? SCROLL_STEP : 0;
    let moved = false;
    if (step) {
      (scroller ?? window).scrollBy?.(0, step);
      moved = true;
    }
    const teams = document.querySelector<HTMLElement>('[data-drag-teams]');
    const rect = teams?.getBoundingClientRect();
    if (teams && rect && y >= rect.top && y <= rect.bottom) {
      const left = Math.max(rect.left, 0);
      const right = Math.min(rect.right, window.innerWidth);
      const across = x < left + EDGE ? -SCROLL_STEP : x > right - EDGE ? SCROLL_STEP : 0;
      if (across) {
        teams.scrollLeft += across;
        moved = true;
      }
    }
    if (moved) place();
    frame = requestAnimationFrame(() => autoScroll(scroller));
  };

  const begin = () => {
    if (!pending) return;
    clearTimeout(pending.timer);
    swallow = true;
    clearTimeout(swallowTimer);
    ghost = makeGhost(pending.source);
    dragging.value = { party: pending.party, from: pending.from };
    document.body.style.userSelect = 'none';
    if (pending.touch) {
      document.body.style.touchAction = 'none';
      navigator.vibrate?.(10);
    }
    place();
    frame = requestAnimationFrame(() => autoScroll(scrollerOf(pending?.source ?? document.body)));
  };

  const end = () => {
    if (pending) clearTimeout(pending.timer);
    pending = undefined;
    ghost?.remove();
    ghost = undefined;
    if (frame !== undefined) cancelAnimationFrame(frame);
    frame = undefined;
    dragging.value = null;
    over.value = null;
    document.body.style.userSelect = '';
    document.body.style.touchAction = '';
  };

  const onMove = (event: PointerEvent) => {
    if (!pending || event.pointerId !== pending.pointerId) return;
    point = { x: event.clientX, y: event.clientY };
    if (dragging.value) {
      place();
      return;
    }
    const distance = Math.hypot(point.x - pending.x, point.y - pending.y);
    if (pending.touch) {
      if (distance > TOUCH_SLOP) end();
    } else if (distance >= MOUSE_SLOP) begin();
  };

  const releaseClick = () => {
    if (!swallow) return;
    clearTimeout(swallowTimer);
    swallowTimer = setTimeout(() => (swallow = false), CLICK_GRACE_MS);
  };

  const onUp = (event: PointerEvent) => {
    releaseClick();
    if (!pending || event.pointerId !== pending.pointerId) return;
    const drag = dragging.value;
    if (drag) {
      const target = targetAt(event.clientX, event.clientY);
      if (target && target !== drag.from) move(drag.party, target);
    }
    end();
  };

  const onCancel = (event: PointerEvent) => {
    releaseClick();
    if (pending && event.pointerId === pending.pointerId) end();
  };

  /** 新的一次按下：上一次拖拽不再影响它的 click */
  const onNewPointer = () => {
    clearTimeout(swallowTimer);
    swallow = false;
  };
  const onClick = (event: MouseEvent) => {
    if (!swallow) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  const onKey = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && pending) end();
  };
  const onTouchMove = (event: TouchEvent) => {
    if (dragging.value) event.preventDefault();
  };
  const onContextMenu = (event: Event) => {
    if (dragging.value || pending?.touch) event.preventDefault();
  };

  const listeners = [
    ['pointerdown', onNewPointer, true],
    ['pointermove', onMove, false],
    ['pointerup', onUp, false],
    ['pointercancel', onCancel, false],
    ['click', onClick, true],
    ['keydown', onKey, false],
    // 要能 preventDefault，长按之后手指移动才不会滚动页面
    ['touchmove', onTouchMove, { passive: false }],
    ['contextmenu', onContextMenu, true],
  ] as const;
  for (const [type, listener, options] of listeners)
    window.addEventListener(type, listener as EventListener, options);
  onBeforeUnmount(() => {
    end();
    clearTimeout(swallowTimer);
    for (const [type, listener, options] of listeners)
      window.removeEventListener(type, listener as EventListener, options === true);
  });

  const onPointerDown = (event: PointerEvent, party: PartyKey, from: string) => {
    if (pending || event.button > 0 || event.isPrimary === false) return;
    const target = event.target as Element;
    if (target.closest('select, button')) return;
    const source = event.currentTarget as HTMLElement;
    const touch = event.pointerType === 'touch';
    point = { x: event.clientX, y: event.clientY };
    pending = { party, from, pointerId: event.pointerId, touch, source, ...point };
    // 触屏默认把指针锁在按下的元素上，放开后才能按位置找落点
    if (touch && target.hasPointerCapture?.(event.pointerId))
      target.releasePointerCapture(event.pointerId);
    if (touch) pending.timer = setTimeout(begin, HOLD_MS);
  };

  return { dragging, over, onPointerDown };
}
