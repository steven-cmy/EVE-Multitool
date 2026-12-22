import { computed, onBeforeUnmount, onMounted, ref, shallowRef, type Ref } from 'vue';
import type { SampleObject } from '@/modules/overview/domain/samples';
import {
  placeInSpace,
  projector,
  START_ANGLE,
  turn,
  type ScreenPoint,
} from '@/modules/overview/domain/view';

/** 移动超过这么多像素算拖动，和星图一样 */
const DRAG_THRESHOLD = 6;

/** 太空画面按住左键（或手指横向）拖动来转动视角；没超过几个像素仍然算点击 */
export function useSpaceView(
  root: Readonly<Ref<HTMLElement | null>>,
  objects: Readonly<Ref<readonly SampleObject[]>>,
) {
  const angle = shallowRef(START_ANGLE);
  const size = shallowRef({ width: 720, height: 600 });
  const places = computed(
    () => new Map(objects.value.map((item) => [item.id, placeInSpace(item, size.value)])),
  );
  /** 每个对象现在的画面位置；在镜头后面的没有 */
  const points = computed(() => {
    const project = projector(angle.value, size.value);
    const result = new Map<string, ScreenPoint>();
    for (const [id, place] of places.value) {
      const point = project(place);
      if (point) result.set(id, point);
    }
    return result;
  });

  let press: { id: number; x: number; y: number } | undefined;
  let moved = false;
  const dragging = ref(false);

  function down(event: PointerEvent) {
    if (!event.isPrimary) return;
    moved = false;
    // 目标栏和装备按钮上按住不转
    const onHud = event.target instanceof Element && event.target.closest('.hud button');
    if (event.button === 0 && !onHud)
      press = { id: event.pointerId, x: event.clientX, y: event.clientY };
  }
  function move(event: PointerEvent) {
    if (press?.id !== event.pointerId) return;
    // 在画面外松开时收不到 pointerup
    if (!(event.buttons & 1)) return stop();
    const [dx, dy] = [event.clientX - press.x, event.clientY - press.y];
    if (!moved) {
      if (Math.hypot(dx, dy) <= DRAG_THRESHOLD) return;
      // 手指竖着划是在滚动页面
      if (event.pointerType === 'touch' && Math.abs(dy) > Math.abs(dx)) return stop();
      moved = true;
      dragging.value = true;
      root.value?.setPointerCapture(event.pointerId);
    }
    press = { id: press.id, x: event.clientX, y: event.clientY };
    angle.value = turn(angle.value, dx, dy);
  }
  function stop() {
    press = undefined;
    dragging.value = false;
  }
  /** 拖动后松开也会产生点击，不能当成选中或锁定 */
  function guard(event: MouseEvent) {
    if (!moved) return;
    moved = false;
    event.stopPropagation();
  }
  const reset = () => (angle.value = START_ANGLE);

  let observer: ResizeObserver | undefined;
  onMounted(() => {
    if (!root.value || typeof ResizeObserver === 'undefined') return;
    observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry!.contentRect;
      if (width && height) size.value = { width, height };
    });
    observer.observe(root.value);
  });
  onBeforeUnmount(() => observer?.disconnect());

  return {
    points,
    dragging,
    turned: computed(() => angle.value !== START_ANGLE),
    reset,
    down,
    move,
    stop,
    guard,
  };
}
