// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils';
import { defineComponent, h, ref } from 'vue';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useBrPaste, type BrPasteDeps } from '../useBrPaste';

const paste = async (text: string) => {
  Object.defineProperty(navigator, 'clipboard', {
    value: { readText: async () => text },
    configurable: true,
  });
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'v', ctrlKey: true }));
  await flushPromises();
};

describe('useBrPaste', () => {
  afterEach(() => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
  });

  it('击杀链接直接查询，其它内容填进输入框并提示', async () => {
    const run = vi.fn(async () => undefined);
    const deps = {
      i18n: { t: (key: string) => key },
      mode: ref('kill'),
      killText: ref(''),
      extraKills: ref<number[]>([]),
      loading: ref(false),
      error: ref(''),
      result: ref(null),
      onModeChange: vi.fn(),
      run,
    } as unknown as BrPasteDeps;
    const wrapper = mount(
      defineComponent({
        setup() {
          useBrPaste(deps);
          return () => h('div');
        },
      }),
    );
    await paste('https://zkillboard.com/kill/111/\r\n222\n');
    expect(deps.killText.value).toBe('https://zkillboard.com/kill/111/');
    expect(deps.extraKills.value).toEqual([222]);
    expect(run).toHaveBeenCalledTimes(1);
    await paste('hello');
    expect(run).toHaveBeenCalledTimes(1);
    expect(deps.killText.value).toBe('hello');
    expect(deps.error.value).toBe('br.paste.failed');
    wrapper.unmount();
  });
});
