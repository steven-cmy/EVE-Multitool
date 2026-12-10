import '@/assets/theme.css';
import '@/assets/eve-fonts.css';
import '@/assets/game.css';

import { createApp } from 'vue';
import { createPinia } from 'pinia';

import App from '@/App.vue';
import router from '@/router';
import i18n from '@/i18n';
import { evictOldCache } from '@/core/db/db';
import { installIconFallback } from '@/core/images';
import { applyFontSize, loadSettings } from '@/settings/settings';
import { useProfileStore } from '@/stores/ProfileStore';

// 先应用字号再挂载，避免先按标准档渲染一帧再跳变
applyFontSize(loadSettings().fontSize);

const app = createApp(App);

app.use(createPinia());
app.use(router);
app.use(i18n);
app.mount('#app');

installIconFallback();
evictOldCache().catch(console.warn);
// 载入工业共用档案；首次会把旧的 industry-params 迁移成档案
useProfileStore().load().catch(console.warn);
