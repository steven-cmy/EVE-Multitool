// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils';
import { defineComponent, h } from 'vue';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { usePasteShortcut } from '../pasteShortcut';

const paste = async (text: string, target: EventTarget = document.body) => {
  const event = Object.assign(new Event('paste', { bubbles: true, cancelable: true }), {
    clipboardData: { getData: () => text },
  });
  target.dispatchEvent(event);
  await flushPromises();
  return event.defaultPrevented;
};
const setup = () => {
  const handle = vi.fn(async () => undefined);
  const wrapper = mount(
    defineComponent({
      setup() {
        usePasteShortcut(handle);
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
    for (const tag of ['input', 'textarea']) {
      const field = document.body.appendChild(document.createElement(tag));
      expect(await paste('abc', field)).toBe(false);
    }
    expect(handle).not.toHaveBeenCalled();
    expect(await paste('abc')).toBe(true);
    expect(handle).toHaveBeenLastCalledWith({ text: 'abc' });
    await paste('  ');
    expect(handle).toHaveBeenLastCalledWith({ problem: 'empty' });
    wrapper.unmount();
    await paste('abc');
    expect(handle).toHaveBeenCalledTimes(2);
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
