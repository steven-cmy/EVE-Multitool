import type { ObjectDirective } from 'vue';
import { placeTip } from '@/shared/names/tipPlacement';
import './tip.css';

/**
 * 悬停提示 `v-tip="文字"`，代替浏览器自带的 `title`：样式和站内其他弹窗一致，键盘移到时也会显示。
 *
 * 文字写在元素上，由文档级的监听统一显示，全站只有一个提示框。元素自己没有名称时，
 * 提示文字就是读屏读的名称，否则作为补充说明，和 `title` 的规则一样。
 */
type TipElement = HTMLElement | SVGElement;

const DELAY_MS = 300;
const OTHER_POPUPS = '.v-binder-follower-content, .fit-panel, [data-popup]:not(.app-tip)';
const texts = new WeakMap<Element, string>();

let box: HTMLElement | undefined;
let current: TipElement | undefined;
let timer: number | undefined;

const hide = () => {
  window.clearTimeout(timer);
  current = undefined;
  box?.remove();
};

const place = () => {
  if (!current || !box) {
    return;
  }
  const { left, top } = placeTip(
    current.getBoundingClientRect(),
    { width: box.offsetWidth, height: box.offsetHeight },
    { width: window.innerWidth, height: window.innerHeight },
    [...document.querySelectorAll(OTHER_POPUPS)].map((popup) => popup.getBoundingClientRect()),
  );
  box.style.left = `${left}px`;
  box.style.top = `${top}px`;
};

const show = () => {
  const text = current && texts.get(current);
  if (!text || !current?.isConnected) {
    hide();
    return;
  }
  if (!box) {
    box = document.createElement('div');
    box.className = 'app-tip';
    box.dataset.popup = '';
    // 文字已经写在元素的名称或说明里，不再读一遍
    box.setAttribute('aria-hidden', 'true');
  }
  box.textContent = text;
  document.body.append(box);
  place();
};

const enter = (target: EventTarget | null, delay: number) => {
  let element = target instanceof Element ? target : null;
  while (element && !texts.has(element)) {
    element = element.parentElement;
  }
  if (element === (current ?? null)) {
    return;
  }
  // 从一个提示移到相邻的另一个时不用再等
  const wait = box?.isConnected ? 0 : delay;
  hide();
  if (element) {
    current = element as TipElement;
    timer = window.setTimeout(show, wait);
  }
};

let listening = false;
const listen = () => {
  if (listening) {
    return;
  }
  listening = true;
  document.addEventListener('pointerover', (event) => {
    // 触屏没有悬停
    if (event.pointerType !== 'touch') {
      enter(event.target, DELAY_MS);
    }
  });
  document.addEventListener('pointerout', (event) => {
    if (!event.relatedTarget) {
      hide();
    }
  });
  document.addEventListener('focusin', (event) => {
    if (event.target instanceof Element && event.target.matches(':focus-visible')) {
      enter(event.target, 0);
    }
  });
  document.addEventListener('focusout', hide);
  for (const name of ['pointerdown', 'dragstart', 'keydown', 'scroll'] as const) {
    document.addEventListener(name, hide, true);
  }
};

const LABEL = 'tipLabel';

const apply = (element: TipElement, text: string | undefined) => {
  const own = element.dataset[LABEL];
  if (own) {
    element.removeAttribute(own);
    delete element.dataset[LABEL];
  }
  if (!text) {
    texts.delete(element);
    if (current === element) {
      hide();
    }
    return;
  }
  texts.set(element, text);
  const named =
    element.hasAttribute('aria-label') ||
    element.textContent?.trim() ||
    element.querySelector('img[alt]:not([alt=""]), [aria-label]');
  const name = element.getAttribute('aria-label') ?? element.textContent?.trim();
  if (name !== text) {
    const attribute = named ? 'aria-description' : 'aria-label';
    element.setAttribute(attribute, text);
    element.dataset[LABEL] = attribute;
  }
  if (current === element && box?.isConnected) {
    box.textContent = text;
    place();
  }
};

export const vTip: ObjectDirective<TipElement, string | undefined> = {
  mounted(element, { value }) {
    listen();
    apply(element, value);
  },
  updated(element, { value }) {
    apply(element, value);
  },
  beforeUnmount(element) {
    texts.delete(element);
    if (current === element) {
      hide();
    }
  },
};
