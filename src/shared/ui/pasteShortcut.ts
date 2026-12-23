import { onBeforeUnmount, onMounted } from 'vue';

const NON_TEXT_INPUTS = new Set(['button', 'checkbox', 'radio', 'range', 'reset', 'submit']);

/** 焦点在文字输入处时，Ctrl+Z / Ctrl+Y / Ctrl+V 留给浏览器 */
export function isTextEditingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) {
    return false;
  }
  if (target instanceof HTMLInputElement) {
    return !NON_TEXT_INPUTS.has(target.type);
  }
  return (
    target instanceof HTMLTextAreaElement ||
    target.closest('[contenteditable]:not([contenteditable="false"])') !== null
  );
}

export type ClipboardRead = { text: string } | { problem: 'empty' };

/**
 * 页面级 Ctrl+V：焦点不在输入框时，把粘贴的文字交给页面识别；在输入框里始终是普通粘贴。
 * 用浏览器的 paste 事件而不是 navigator.clipboard：不需要剪贴板权限，http 下也能用，
 * 也不受键盘布局和页面上选中文字的影响。
 */
export function usePasteShortcut(handle: (clipboard: ClipboardRead) => Promise<void>): void {
  let busy = false;
  // 按住 Ctrl+V 不放时浏览器会连续触发 paste，只认第一次
  let repeating = false;
  const onKeydown = (event: KeyboardEvent) => {
    repeating = event.repeat;
  };
  const onKeyup = () => {
    repeating = false;
  };
  const onPaste = async (event: ClipboardEvent) => {
    const text = event.clipboardData?.getData('text/plain') ?? '';
    if (event.defaultPrevented || isTextEditingTarget(event.target)) {
      return;
    }
    event.preventDefault();
    if (repeating || busy) {
      return;
    }
    busy = true;
    try {
      await handle(text.trim() === '' ? { problem: 'empty' } : { text });
    } finally {
      busy = false;
    }
  };
  onMounted(() => {
    window.addEventListener('keydown', onKeydown);
    window.addEventListener('keyup', onKeyup);
    window.addEventListener('paste', onPaste);
  });
  onBeforeUnmount(() => {
    window.removeEventListener('keydown', onKeydown);
    window.removeEventListener('keyup', onKeyup);
    window.removeEventListener('paste', onPaste);
  });
}
