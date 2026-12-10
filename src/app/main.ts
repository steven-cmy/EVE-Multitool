import '@/app/assets/theme.css';
import '@/app/assets/eve-fonts.css';
import '@/app/assets/game.css';

import { createApp } from 'vue';
import { createPinia } from 'pinia';

import App from '@/app/App.vue';
import router from '@/app/router';
import i18n from '@/core/i18n';
import { evictOldCache } from '@/core/db/db';
import { installIconFallback } from '@/core/images';
import { applyFontSize, loadSettings } from '@/core/settings/settings';
import { useProfileStore } from '@/modules/industry/store/ProfileStore';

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
