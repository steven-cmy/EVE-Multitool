// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/core/i18n';
import { useQuickbarStore } from '@/modules/items/store/QuickbarStore';
import QuickbarImport from '../QuickbarImport.vue';

const parse = vi.hoisted(() => vi.fn());
vi.mock('../quickbarExport', () => ({ parseImport: parse }));

const run = async (folderId?: string) => {
  const wrapper = mount(QuickbarImport, {
    props: { show: true, folderId },
    global: {
      plugins: [i18n],
      // naive-ui 组件自己的名字不带 N 前缀
      stubs: {
        Modal: { template: '<div><slot /><slot name="footer" /></div>' },
        Input: {
          props: ['value'],
          emits: ['update:value'],
          template: '<textarea :value="value" @input="$emit(\'update:value\', $event.target.value)" />',
        },
        Button: { template: '<button><slot /></button>' },
      },
    },
  });
  await wrapper.find('textarea').setValue('Tritanium 5');
  await wrapper.find('button').trigger('click');
  await flushPromises();
};

describe('快捷栏导入', () => {
  beforeEach(() => {
    localStorage.clear();
    setActivePinia(createPinia());
    i18n.global.locale.value = 'en-US';
    parse.mockResolvedValue({ entries: [{ typeId: 34, qty: 5 }], unrecognized: [] });
  });

  it('自动新建文件夹放入，不动已有的物品；再导入一次另建一个不重名的', async () => {
    const store = useQuickbarStore();
    store.add(34, 1);
    await run();
    await run();
    expect(store.state.items).toEqual([{ typeId: 34, qty: 1 }]);
    expect(store.state.folders.map((folder) => folder.items)).toEqual([
      [{ typeId: 34, qty: 5 }],
      [{ typeId: 34, qty: 5 }],
    ]);
    const names = store.state.folders.map((folder) => folder.name);
    expect(names[0]).toMatch(/^Import \d/);
    expect(new Set(names).size).toBe(2);
  });

  it('选了「导入到此文件夹」就放进那个文件夹', async () => {
    const store = useQuickbarStore();
    const id = store.createFolder('Mine');
    await run(id);
    expect(store.state.folders).toHaveLength(1);
    expect(store.state.folders[0]!.items).toEqual([{ typeId: 34, qty: 5 }]);
  });

  it('什么都没认出来时不建空文件夹', async () => {
    parse.mockResolvedValue({ entries: [], unrecognized: ['???'] });
    await run();
    expect(useQuickbarStore().state.folders).toEqual([]);
  });
});
