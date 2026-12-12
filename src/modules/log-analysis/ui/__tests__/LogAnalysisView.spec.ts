// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { describe, expect, it } from 'vitest';
import { createI18n } from 'vue-i18n';
import { createMemoryHistory, createRouter } from 'vue-router';
import en from '../../i18n/en-US.json';
import LogAnalysisView from '../LogAnalysisView.vue';

const Stub = (name: string) => ({ template: `<div class="${name}">${name}</div>` });
const mountAt = async (path: string) => {
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/log-analysis', name: 'log-analysis', component: LogAnalysisView }] });
  await router.push(path);
  const w = mount(LogAnalysisView, {
    global: {
      plugins: [router, createPinia(), createI18n({ legacy: false, locale: 'en-US', messages: { 'en-US': en } })],
      stubs: { OfflinePanel: Stub('offline-panel'), LivePanel: Stub('live-panel'), RoomPanel: Stub('room-panel') },
    },
  });
  await flushPromises();
  return { w, router };
};

describe('LogAnalysisView tabs', () => {
  it('opens on the offline analysis and offers the live and room tabs', async () => {
    const { w } = await mountAt('/log-analysis');
    expect(w.text()).toContain('Offline analysis');
    expect(w.text()).toContain('Live');
    expect(w.text()).toContain('Team room');
    expect(w.find('.offline-panel').exists()).toBe(true);
  });

  it('selects the tab named in the address', async () => {
    const { w } = await mountAt('/log-analysis?tab=live');
    expect(w.find('.live-panel').exists()).toBe(true);
  });
});
