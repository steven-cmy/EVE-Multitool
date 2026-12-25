// @vitest-environment jsdom
import { createPinia } from 'pinia';
import { mount } from '@vue/test-utils';
import { beforeEach, expect, it } from 'vitest';
import { defineComponent, h } from 'vue';
import i18n from '@/core/i18n';
import { useLanguageStore } from '../LanguageStore';
import { loadSettings } from '../settings';

beforeEach(() => localStorage.clear());

const open = () => {
  let store!: ReturnType<typeof useLanguageStore>;
  const Host = defineComponent(() => {
    store = useLanguageStore();
    return () => h('i');
  });
  mount(Host, { global: { plugins: [createPinia(), i18n] } });
  return store;
};

it('“重要名称”设为英文后，名称用英文，界面语言不变，并记住选择', async () => {
  const store = open();
  await store.setLocale('zh-CN');
  expect(store.getNameLang()).toBe('zh');

  store.setEnglishNames(true);
  expect(store.getNameLang()).toBe('en');
  expect(store.getShortLocale()).toBe('zh');
  expect(loadSettings().englishNames).toBe(true);
  expect(open().getNameLang()).toBe('en');
  await store.setLocale('en-US');
});
