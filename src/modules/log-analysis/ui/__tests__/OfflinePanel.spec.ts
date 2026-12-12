// @vitest-environment jsdom
import { mount } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { describe, expect, it } from 'vitest';
import { createI18n } from 'vue-i18n';
import en from '../../i18n/en-US.json';
import LogAnalysisView from '../OfflinePanel.vue';

const W = '<color=0x77ffffff><font size=10>';
// jsdom 的 File 没有 stream()，补上一个（浏览器里是原生的）
const file = (name: string, lines: string[]) => {
  const text = lines.join('\r\n');
  return Object.assign(new File([text], name, { type: 'text/plain' }), { stream: () => new ReadableStream<Uint8Array>({ start: (c) => { c.enqueue(new TextEncoder().encode(text)); c.close(); } }) });
};
const header = (who: string) => ['------', '  Gamelog', `  Listener: ${who}`, '  Session Started: 2026.01.01 12:00:00', '------'];
const dmg = (t: string, n: number, dir: 'to' | 'from') =>
  `[ 2026.01.01 ${t} ] (combat) <color=0x${dir === 'to' ? 'ff00ffff' : 'ffcc0000'}><b>${n}</b> ${W}${dir}</font> <b><color=0xffffffff>Rat</b><font size=10>${W} - Hits`;

const mountView = () =>
  mount(LogAnalysisView, {
    global: {
      plugins: [createPinia(), createI18n({ legacy: false, locale: 'en-US', messages: { 'en-US': en } })],
      stubs: { RouterLink: true, 'n-input-number': true, 'n-button': { template: '<button><slot /></button>' } },
    },
  });

describe('OfflinePanel', () => {
  it('shows the drop zone with the privacy note and no results before any file', () => {
    const w = mountView();
    expect(w.text()).toContain('never uploaded');
    expect(w.find('table').exists()).toBe(false);
  });

  it('parses dropped files and summarises per player', async () => {
    const w = mountView();
    const input = w.find('input[type=file]');
    const files = [file('20260101_120000_1.txt', [...header('Alpha'), dmg('12:00:01', 100, 'to'), dmg('12:00:02', 300, 'to'), dmg('12:00:03', 50, 'from')])];
    Object.defineProperty(input.element, 'files', { value: files, configurable: true });
    await input.trigger('change');
    await new Promise((r) => setTimeout(r, 50));
    await w.vm.$nextTick();
    expect(w.text()).toContain('Alpha');
    expect(w.text()).toContain('400');
    expect(w.text()).toContain('Focus fire');
    expect(w.text()).toContain('100.0%');
    expect(w.text()).toContain('Damage by target');
  });
});
