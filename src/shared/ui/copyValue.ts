import { onBeforeUnmount, ref } from 'vue';
import { copyText } from '@/shared/copyText';

/**
 * 点击复制数值时复制的文本：实际数值，不带千分位、币种和单位。
 * 先取 12 位有效数字去掉浮点误差（`0.1 * 3` 得到 `0.3` 而不是 `0.30000000000000004`），再写成不带指数的十进制。
 */
export function rawNumberText(value: number): string {
  if (!Number.isFinite(value)) return '';
  const clean = Number(value.toPrecision(12));
  const text = String(clean);
  if (!/e/i.test(text)) return text;
  // 极大或极小的数：展开成十进制，去掉末尾多余的 0
  if (Math.abs(clean) >= 1e21) return BigInt(clean).toString();
  return clean.toFixed(20).replace(/\.?0+$/, '');
}

/** 复制成功后的高亮持续多久（毫秒） */
export const COPY_FLASH_MS = 900;

/** 点击复制：复制 `rawNumberText(value)`，并让 `flashed` 亮一小段时间做反馈 */
export function useCopyFlash() {
  const flashed = ref(false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  onBeforeUnmount(() => clearTimeout(timer));
  const copy = async (value: number | null | undefined): Promise<boolean> => {
    if (typeof value !== 'number' || !Number.isFinite(value)) return false;
    const ok = await copyText(rawNumberText(value));
    if (ok) {
      flashed.value = true;
      clearTimeout(timer);
      timer = setTimeout(() => (flashed.value = false), COPY_FLASH_MS);
    }
    return ok;
  };
  return { flashed, copy };
}
