/**
 * 3D 画面（星图、星系内地图、模型预览）共用的点按识别：单击、双击、右键单击（触屏是长按）。旋转、平移、缩放由各画面自己处理。
 * 按下后移动超过几个像素、或者有第二根手指，就算拖动，松开时不触发任何一种。
 */
/** 点按时按着的键；Mac 的 ⌘ 算 Ctrl */
export interface ClickKeys {
  ctrl: boolean;
  shift: boolean;
}
export interface MapPointerEvents {
  /** 任意按键或手指按下 */
  press?: () => void;
  /** 坐标相对画布左上角，单位像素 */
  click: (x: number, y: number, keys: ClickKeys) => void;
  /** 第二次点按时触发；第一次已经触发过 `click` */
  doubleClick: (x: number, y: number, keys: ClickKeys) => void;
  menu: (x: number, y: number, page: { x: number; y: number }) => void;
}

/** 移动超过这么多像素算拖动 */
export const DRAG_THRESHOLD = 6;
const DOUBLE_MS = 350;
const DOUBLE_RADIUS = 10;
const LONG_PRESS_MS = 500;
const RIGHT_BUTTON = 2;

/** 返回解除监听的函数 */
export function attachMapPointer(canvas: HTMLElement, events: MapPointerEvents): () => void {
  const active = new Set<number>();
  let start: { x: number; y: number; button: number } | undefined;
  let last: { x: number; y: number; time: number } | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let held = false;

  const local = (event: MouseEvent) => {
    const box = canvas.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  };
  const drop = () => {
    clearTimeout(timer);
    start = undefined;
  };
  const menu = (event: MouseEvent) => {
    const { x, y } = local(event);
    last = undefined;
    events.menu(x, y, { x: event.clientX, y: event.clientY });
  };

  const down = (event: PointerEvent) => {
    events.press?.();
    drop();
    held = false;
    active.add(event.pointerId);
    if (active.size > 1) return;
    start = { x: event.clientX, y: event.clientY, button: event.button };
    if (event.pointerType === 'touch') {
      timer = setTimeout(() => {
        drop();
        held = true;
        menu(event);
      }, LONG_PRESS_MS);
    }
  };
  const move = (event: PointerEvent) => {
    if (!start || !active.has(event.pointerId)) return;
    if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > DRAG_THRESHOLD) drop();
  };
  const up = (event: PointerEvent) => {
    active.delete(event.pointerId);
    const from = start;
    drop();
    if (!from || Math.hypot(event.clientX - from.x, event.clientY - from.y) > DRAG_THRESHOLD) {
      return;
    }
    if (from.button === RIGHT_BUTTON) return menu(event);
    if (from.button !== 0) return;
    const { x, y } = local(event);
    const keys = { ctrl: event.ctrlKey || event.metaKey, shift: event.shiftKey };
    const now = performance.now();
    if (last && now - last.time < DOUBLE_MS && Math.hypot(x - last.x, y - last.y) < DOUBLE_RADIUS) {
      last = undefined;
      events.doubleClick(x, y, keys);
    } else {
      last = { x, y, time: now };
      events.click(x, y, keys);
    }
  };
  const cancel = (event: PointerEvent) => {
    active.delete(event.pointerId);
    drop();
  };
  // 长按后松手，浏览器会再补一次鼠标点击，刚打开的菜单会被它关掉
  const release = (event: Event) => {
    if (held && event.cancelable) event.preventDefault();
  };
  const block = (event: Event) => event.preventDefault();

  canvas.addEventListener('pointerdown', down);
  canvas.addEventListener('pointermove', move);
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', cancel);
  canvas.addEventListener('touchend', release);
  canvas.addEventListener('contextmenu', block);
  return () => {
    drop();
    canvas.removeEventListener('pointerdown', down);
    canvas.removeEventListener('pointermove', move);
    canvas.removeEventListener('pointerup', up);
    canvas.removeEventListener('pointercancel', cancel);
    canvas.removeEventListener('touchend', release);
    canvas.removeEventListener('contextmenu', block);
  };
}
