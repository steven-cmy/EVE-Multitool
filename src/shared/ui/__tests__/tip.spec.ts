// @vitest-environment jsdom
import { mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent } from 'vue';
import { vTip } from '../tip';

const Sample = defineComponent({
  directives: { tip: vTip },
  props: { text: String },
  template: `<div><button class="icon" v-tip="text">
  </button><button class="named" v-tip="text">保存</button></div>`,
});

const over = (element: Element) =>
  element.dispatchEvent(new MouseEvent('pointerover', { bubbles: true }));
const tip = () => document.querySelector('.app-tip')?.textContent;

describe('v-tip', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('没有名称的元素用提示做名称，有名称的做说明；没有浏览器自带的 title', async () => {
    const wrapper = mount(Sample, { props: { text: '撤销' } });
    expect(wrapper.find('.icon').attributes('aria-label')).toBe('撤销');
    expect(wrapper.find('.named').attributes('aria-description')).toBe('撤销');
    expect(wrapper.html()).not.toContain('title');
    await wrapper.setProps({ text: undefined });
    expect(wrapper.html()).not.toContain('aria-');
  });

  it('悬停后显示，文字跟着变，移开、按下或元素消失时收起', async () => {
    const wrapper = mount(Sample, { props: { text: '一' }, attachTo: document.body });
    const icon = wrapper.find('.icon').element;
    over(icon);
    expect(tip()).toBeUndefined();
    vi.advanceTimersByTime(300);
    expect(tip()).toBe('一');
    await wrapper.setProps({ text: '二' });
    expect(tip()).toBe('二');
    over(document.body);
    expect(tip()).toBeUndefined();
    over(icon);
    vi.advanceTimersByTime(300);
    icon.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    expect(tip()).toBeUndefined();
    over(icon);
    over(document.body);
    over(icon);
    vi.advanceTimersByTime(300);
    wrapper.unmount();
    expect(tip()).toBeUndefined();
  });
});
