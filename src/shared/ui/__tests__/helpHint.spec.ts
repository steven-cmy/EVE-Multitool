// @vitest-environment jsdom
import { mount } from '@vue/test-utils';
import { nextTick } from 'vue';
import { beforeEach, expect, it } from 'vitest';
import HelpHint from '../HelpHint.vue';
import { savedSwitch } from '../savedSwitch';

const shown = () => document.querySelector('[data-test="help-text"]')?.textContent;
beforeEach(() => localStorage.clear());

it('点问号才显示说明；再点、点别处、按 Esc 都收起', async () => {
  const wrapper = mount(HelpHint, {
    props: { label: 'Explanation' },
    slots: { default: 'The reason' },
    attachTo: document.body,
  });
  const button = wrapper.get('button');
  expect(button.attributes('aria-label')).toBe('Explanation');
  expect(shown()).toBeUndefined();
  const open = async () => {
    await button.trigger('click');
    expect(shown()).toBe('The reason');
    expect(button.attributes('aria-expanded')).toBe('true');
  };
  await open();
  await button.trigger('click');
  expect(shown()).toBeUndefined();
  await open();
  document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
  await nextTick();
  expect(shown()).toBeUndefined();
  await open();
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await nextTick();
  expect(shown()).toBeUndefined();
  await open();
  wrapper.unmount();
  expect(shown()).toBeUndefined();
});

it('开关默认关，打开后记住，关掉就不留', async () => {
  const on = savedSwitch('test.switch');
  expect(on.value).toBe(false);
  on.value = true;
  await nextTick();
  expect(savedSwitch('test.switch').value).toBe(true);
  on.value = false;
  await nextTick();
  expect(localStorage.getItem('test.switch')).toBeNull();
});
