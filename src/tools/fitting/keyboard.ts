const NON_TEXT_INPUTS = new Set(['button', 'checkbox', 'radio', 'range', 'reset', 'submit']);

/** 焦点在文字输入处时，Ctrl+Z / Ctrl+Y 留给浏览器做文字撤销 */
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
