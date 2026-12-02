import '@/assets/theme.css';
import '@/assets/eve-fonts.css';
import '@/assets/game.css';

import { createApp } from 'vue';
import { createPinia } from 'pinia';

import App from '@/App.vue';
import router from '@/router';
import i18n from '@/i18n';
import { evictOldCache } from '@/api/db';
import { installIconFallback } from '@/api/eis';
import { useProfileStore } from '@/stores/ProfileStore';

const app = createApp(App);

app.use(createPinia());
app.use(router);
app.use(i18n);
app.mount('#app');

installIconFallback();
evictOldCache().catch(console.warn);
// 载入工业共用档案；首次会把旧的 industry-params 迁移成档案
useProfileStore().load().catch(console.warn);
