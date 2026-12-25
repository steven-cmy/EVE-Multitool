// @vitest-environment jsdom
import { createPinia, setActivePinia } from 'pinia';
import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import i18n from '@/core/i18n';
import { noteOfficialName, resetOfficialNames } from '@/core/sde/officialNames';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import OriginalNameTip from '../OriginalNameTip.vue';

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  resetOfficialNames();
  noteOfficialName({ en: 'Rifter', zh: '裂谷级' });
  document.body.innerHTML = '<img alt="Rifter">';
  document.elementFromPoint = () => document.querySelector('img');
});
afterEach(() => {
  vi.useRealTimers();
  i18n.global.locale.value = 'en-US' as never;
});

const point = async () => {
  document.dispatchEvent(new MouseEvent('pointermove', { clientX: 1, clientY: 1 }));
  await vi.advanceTimersByTimeAsync(200);
  await flushPromises();
};
const shown = () => document.querySelector('.original-name')?.textContent;

it('只在“重要名称”设为英文、界面不是英文时显示原文', async () => {
  const pinia = createPinia();
  setActivePinia(pinia);
  i18n.global.locale.value = 'zh-CN' as never;
  const wrapper = mount(OriginalNameTip, { global: { plugins: [pinia, i18n] } });
  const store = useLanguageStore();

  await point();
  expect(shown()).toBeUndefined();

  store.setEnglishNames(true);
  await flushPromises();
  await point();
  expect(shown()).toBe('裂谷级');

  // 移开后收起
  document.elementFromPoint = () => document.body;
  await vi.advanceTimersByTimeAsync(200);
  await flushPromises();
  expect(shown()).toBeUndefined();

  document.elementFromPoint = () => document.querySelector('img');
  i18n.global.locale.value = 'en-US' as never;
  await flushPromises();
  await point();
  expect(shown()).toBeUndefined();
  wrapper.unmount();
});
