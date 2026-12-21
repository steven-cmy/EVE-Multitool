// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils';
import { defineComponent, h } from 'vue';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { usePasteShortcut } from '../pasteShortcut';

const press = (target: EventTarget = document.body) =>
  target.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'v', ctrlKey: true, bubbles: true, cancelable: true }),
  );
const setClipboard = (readText?: () => Promise<string>) =>
  Object.defineProperty(navigator, 'clipboard', {
    value: readText && { readText },
    configurable: true,
  });

describe('usePasteShortcut', () => {
  afterEach(() => setClipboard(undefined));

  it('读剪贴板交给页面；输入框里的 Ctrl+V 不接管', async () => {
    const handle = vi.fn(async () => undefined);
    const wrapper = mount(
      defineComponent({
        setup() {
          usePasteShortcut(handle);
          return () => h('div');
        },
      }),
    );
    setClipboard(async () => 'abc');
    const input = document.createElement('input');
    document.body.appendChild(input);
    press(input);
    await flushPromises();
    expect(handle).not.toHaveBeenCalled();
    press();
    await flushPromises();
    expect(handle).toHaveBeenLastCalledWith({ text: 'abc' });
    setClipboard(async () => '  ');
    press();
    await flushPromises();
    expect(handle).toHaveBeenLastCalledWith({ problem: 'empty' });
    setClipboard(undefined);
    press();
    await flushPromises();
    expect(handle).toHaveBeenLastCalledWith({ problem: 'denied' });
    input.remove();
    wrapper.unmount();
  });
});
