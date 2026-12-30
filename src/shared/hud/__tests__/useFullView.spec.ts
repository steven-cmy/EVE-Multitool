// @vitest-environment jsdom
import { mount } from '@vue/test-utils';
import { afterEach, expect, it } from 'vitest';
import { defineComponent, type Ref } from 'vue';
import { useFullView } from '@/shared/hud/useFullView';

let full: Ref<boolean>;
let menuOpen = false;
const Host = defineComponent({
  setup() {
    full = useFullView(() => {
      const was = menuOpen;
      menuOpen = false;
      return was;
    });
    return () => null;
  },
});
const esc = () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

afterEach(() => {
  document.body.innerHTML = '';
});

it('Esc 先关菜单，再按才退出全屏', () => {
  const host = mount(Host);
  full.value = true;
  menuOpen = true;
  esc();
  expect(full.value).toBe(true);
  esc();
  expect(full.value).toBe(false);
  host.unmount();
});

it('下拉列表开着时不退出全屏，离开页面后不再响应', () => {
  const host = mount(Host);
  full.value = true;
  document.body.innerHTML = '<div class="n-base-select-menu"></div>';
  esc();
  expect(full.value).toBe(true);
  document.body.innerHTML = '';
  host.unmount();
  esc();
  expect(full.value).toBe(true);
});
