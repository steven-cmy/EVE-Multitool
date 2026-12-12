import { ref } from 'vue';

/** 鼠标在图上的横向位置（0–1）；离开后为 null。曲线图和时间线图共用 */
export function useHoverFraction() {
  const fraction = ref<number | null>(null);
  const onMove = (event: MouseEvent) => {
    const el = event.currentTarget as Element;
    const rect = el.getBoundingClientRect();
    fraction.value =
      rect.width > 0 ? Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)) : null;
  };
  const onLeave = () => {
    fraction.value = null;
  };
  return { fraction, onMove, onLeave };
}

/** 毫秒时间戳 → UTC 时:分:秒 */
export const clockUtc = (ms: number): string => new Date(ms).toISOString().slice(11, 19);
