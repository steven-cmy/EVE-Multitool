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

export type ClipboardRead = { text: string } | { problem: 'denied' | 'empty' };

export async function readClipboard(): Promise<ClipboardRead> {
  let text: string;
  try {
    // 非安全上下文（http）下没有 navigator.clipboard，同样按读不到处理
    text = await navigator.clipboard.readText();
  } catch {
    return { problem: 'denied' };
  }
  return text.trim() === '' ? { problem: 'empty' } : { text };
}

/** 页面级 Ctrl+V：焦点不在输入框、也没选中文字时，读剪贴板交给页面识别 */
export function usePasteShortcut(handle: (clipboard: ClipboardRead) => Promise<void>): void {
  let busy = false;
  const onKeydown = async (event: KeyboardEvent) => {
    if (
      !(event.ctrlKey || event.metaKey) ||
      event.altKey ||
      event.shiftKey ||
      event.key.toLowerCase() !== 'v' ||
      isTextEditingTarget(event.target) ||
      (window.getSelection()?.toString() ?? '') !== ''
    ) {
      return;
    }
    event.preventDefault();
    if (event.repeat || busy) {
      return;
    }
    busy = true;
    try {
      await handle(await readClipboard());
    } finally {
      busy = false;
    }
  };
  onMounted(() => window.addEventListener('keydown', onKeydown));
  onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown));
}
