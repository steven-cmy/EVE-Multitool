import { createApp } from 'vue';
import { createI18n, type LocaleMessages, type VueMessageType } from 'vue-i18n';
import CapturePage from './CapturePage.vue';

const files = import.meta.glob<{ default: LocaleMessages<VueMessageType> }>('../i18n/*.json', { eager: true });
const messages: Record<string, LocaleMessages<VueMessageType>> = {};
for (const [path, mod] of Object.entries(files)) messages[/([^/]+)\.json$/.exec(path)![1]] = mod.default;

const wanted = (navigator.language || 'en-US').toLowerCase();
const locale = Object.keys(messages).find((l) => l.toLowerCase() === wanted) ?? Object.keys(messages).find((l) => l.slice(0, 2).toLowerCase() === wanted.slice(0, 2)) ?? 'en-US';

createApp(CapturePage)
  .use(createI18n({ legacy: false, locale, fallbackLocale: 'en-US', messages }))
  .mount('#app');
