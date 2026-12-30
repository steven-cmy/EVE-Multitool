// @vitest-environment jsdom
/** 左上角写正在加载什么 */
import { mount } from '@vue/test-utils';
import { nextTick } from 'vue';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import i18n from '@/core/i18n';
import MapLoading from '../MapLoading.vue';

const make = (props: { bodies: boolean; models?: { done: number; total: number } }) =>
  mount(MapLoading, { props, global: { plugins: [i18n] } });
const wait = async (ms: number) => {
  await nextTick();
  vi.advanceTimersByTime(ms);
  await nextTick();
};

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it('很快就好的不显示；慢的才显示，好了收起', async () => {
  const box = make({ bodies: true });
  await wait(200);
  await box.setProps({ bodies: false });
  await wait(2000);
  expect(box.text()).toBe('');
  await box.setProps({ bodies: true });
  await wait(300);
  const { text } = { text: box.text() };
  expect(text).not.toBe('');
  await box.setProps({ bodies: false });
  expect(box.text()).toBe(text);
  await wait(400);
  expect(box.text()).toBe('');
});

it('先是实体，再是模型几个里的几个，中间不闪；读屏软件不念数字', async () => {
  const box = make({ bodies: true });
  await wait(300);
  const first = box.text();
  await box.setProps({ bodies: false });
  await wait(100);
  await box.setProps({ models: { done: 1, total: 4 } });
  expect(box.text()).not.toBe(first);
  expect(box.text()).toContain('1 / 4');
  await wait(1000);
  expect(box.get('[aria-hidden]').text()).toBe('1 / 4');
  expect(box.attributes('role')).toBe('status');
  await box.setProps({ models: undefined });
  await wait(400);
  expect(box.text()).toBe('');
});
