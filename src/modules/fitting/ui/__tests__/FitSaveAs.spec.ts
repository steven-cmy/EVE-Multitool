// @vitest-environment jsdom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils';
import { NConfigProvider } from 'naive-ui';
import { createPinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { h } from 'vue';
import { createI18n } from 'vue-i18n';
import core from '@/core/i18n/zh-CN.json';
import own from '../../i18n/zh-CN.json';
import type { EsiFitLink } from '../useFitBase';
import FitDescription from '../FitDescription.vue';
import FitSaveAs from '../FitSaveAs.vue';

const section = (id: number, canWrite = true) => ({
  id,
  name: `角色${id}`,
  scopes: [],
  needsLogin: false,
  canRead: true,
  canWrite,
  loading: false,
});
/** 和游戏写法不同，重写一遍就会变 */
const RAW = '<font size=12>旧描述</font>';
const link: EsiFitLink = { characterId: 7, fittingId: 1, name: '旧名', description: RAW };

const button = (label: string) =>
  [...document.querySelectorAll('button')].find((el) => el.textContent?.trim().startsWith(label))!;
const open = async (props: object) => {
  const onSave = vi.fn();
  const onOpenEditor = vi.fn();
  const i18n = createI18n({
    legacy: false,
    locale: 'zh-CN',
    messages: { 'zh-CN': { ...core, ...own } },
  });
  const wrapper = mount(
    {
      render: () =>
        h(NConfigProvider, null, () =>
          h(FitSaveAs, {
            show: true,
            name: '新名',
            sections: [section(7), section(8)],
            mutated: 0,
            busy: false,
            onSave,
            onOpenEditor,
            ...props,
          }),
        ),
    },
    { attachTo: document.body, global: { plugins: [i18n, createPinia()] } },
  );
  await flushPromises();
  return { wrapper, onSave, onOpenEditor };
};
const save = async () => {
  button('保存').click();
  await flushPromises();
};

enableAutoUnmount(afterEach);
beforeEach(() => {
  document.body.innerHTML = '';
});

describe('另存为里的描述', () => {
  it('默认收起，没有改过就原样带着，另存一份', async () => {
    const { wrapper, onSave } = await open({ link });
    expect(wrapper.findComponent(FitDescription).exists()).toBe(false);
    await save();
    expect(onSave).toHaveBeenCalledWith({
      target: 7,
      name: '新名',
      description: RAW,
      overwrite: false,
    });
  });

  it('500 个字符能存，501 个不能存', async () => {
    const form = { target: 7, name: '新名', overwrite: false };
    await open({ form: { ...form, description: 'x'.repeat(500) } });
    expect(button('保存').disabled).toBe(false);
    document.body.innerHTML = '';
    await open({ form: { ...form, description: 'x'.repeat(501) } });
    expect(button('保存').disabled).toBe(true);
    expect(document.body.textContent).toContain('描述超过 500 个字符');
  });

  it('存在本地时没有描述，也不受它的上限影响', async () => {
    const { onSave } = await open({
      sections: [],
      form: { target: 'local', name: '新名', description: 'x'.repeat(501), overwrite: false },
    });
    expect(button('描述')).toBeUndefined();
    await save();
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it('只有存回原来的角色时能选覆盖', async () => {
    const { onSave } = await open({
      link,
      form: { target: 7, name: '新名', description: '', overwrite: true },
    });
    await save();
    expect(onSave.mock.calls[0]![0]).toMatchObject({ overwrite: true });

    document.body.innerHTML = '';
    const other = await open({
      link,
      form: { target: 8, name: '新名', description: '', overwrite: true },
    });
    expect(document.body.textContent).not.toContain('覆盖游戏里原来的');
    await save();
    expect(other.onSave.mock.calls[0]![0]).toMatchObject({ target: 8, overwrite: false });
  });
});
