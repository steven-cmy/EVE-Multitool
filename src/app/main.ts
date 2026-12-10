import '@/app/assets/theme.css';
import '@/app/assets/eve-fonts.css';
import '@/app/assets/game.css';

import { createApp } from 'vue';
import { createPinia } from 'pinia';

import App from '@/app/App.vue';
import router from '@/app/router';
import i18n, { prepareI18n } from '@/core/i18n';
import { evictOldCache } from '@/core/db/db';
import { installIconFallback } from '@/core/images';
import { applyFontSize, loadSettings } from '@/core/settings/settings';
import { startModules } from '@/app/modules';
import { startBackendProbe } from '@/core/backend';
import { installBackendPrices } from '@/core/backend/pricesProvider';

// 先应用字号再挂载，避免先按标准档渲染一帧再跳变
applyFontSize(loadSettings().fontSize);

// 先把当前语言的文案载入再挂载，避免界面先闪一下 key
await prepareI18n();

const app = createApp(App);

app.use(createPinia());
app.use(router);
app.use(i18n);
app.mount('#app');

installIconFallback();
evictOldCache().catch(console.warn);
startModules(router);
installBackendPrices();
startBackendProbe();
