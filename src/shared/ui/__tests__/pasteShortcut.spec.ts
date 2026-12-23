// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils';
import { defineComponent, h } from 'vue';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { usePasteShortcut, type PasteShortcutOptions } from '../pasteShortcut';

const paste = async (text: string, target: EventTarget = document.body) => {
  const event = Object.assign(new Event('paste', { bubbles: true, cancelable: true }), {
    clipboardData: { getData: () => text },
  });
  target.dispatchEvent(event);
  await flushPromises();
  return event.defaultPrevented;
};
const setup = (options?: PasteShortcutOptions) => {
  const handle = vi.fn(async () => undefined);
  const wrapper = mount(
    defineComponent({
      setup() {
        usePasteShortcut(handle, options);
        return () => h('div');
      },
    }),
  );
  return { handle, wrapper };
};

describe('usePasteShortcut', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('粘贴的文字交给页面；输入框里的不接管', async () => {
    const { handle, wrapper } = setup();
    const input = document.body.appendChild(document.createElement('input'));
    expect(await paste('abc', input)).toBe(false);
    expect(handle).not.toHaveBeenCalled();
    expect(await paste('abc')).toBe(true);
    expect(handle).toHaveBeenLastCalledWith({ text: 'abc' });
    await paste('  ');
    expect(handle).toHaveBeenLastCalledWith({ problem: 'empty' });
    wrapper.unmount();
    await paste('abc');
    expect(handle).toHaveBeenCalledTimes(2);
  });

  it('页面认领的内容在单行输入框里也接管，多行文本框始终不接管', async () => {
    const { handle, wrapper } = setup({ claimFromInput: (text) => text === 'fit' });
    const input = document.body.appendChild(document.createElement('input'));
    const area = document.body.appendChild(document.createElement('textarea'));
    expect(await paste('word', input)).toBe(false);
    expect(await paste('fit', area)).toBe(false);
    expect(await paste('fit', input)).toBe(true);
    expect(handle).toHaveBeenCalledTimes(1);
    wrapper.unmount();
  });

  it('按住不放只算一次', async () => {
    const { handle, wrapper } = setup();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'v', ctrlKey: true }));
    await paste('abc');
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'v', ctrlKey: true, repeat: true }));
    await paste('abc');
    expect(handle).toHaveBeenCalledTimes(1);
    window.dispatchEvent(new KeyboardEvent('keyup', { key: 'v' }));
    await paste('abc');
    expect(handle).toHaveBeenCalledTimes(2);
    wrapper.unmount();
  });
});
