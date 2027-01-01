import type { DOMWrapper, VueWrapper } from '@vue/test-utils';

/** 点开问号，读出里面的说明，再收起 */
export async function helpOf(box: VueWrapper | Omit<DOMWrapper<Element>, 'exists'>) {
  const button = box.get('[data-test="help"]');
  await button.trigger('click');
  const text = document.querySelector('[data-test="help-text"]')?.textContent ?? '';
  await button.trigger('click');
  return text;
}
