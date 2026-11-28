import '@/assets/theme.css';
import '@/assets/eve-fonts.css';
import '@/assets/game.css';

import { createApp } from 'vue';
import { createPinia } from 'pinia';

import App from '@/App.vue';
import router from '@/router';
import i18n from '@/i18n';
import { evictOldCache } from '@/api/db';

const app = createApp(App);

app.use(createPinia());
app.use(router);
app.use(i18n);
app.mount('#app');

evictOldCache().catch(console.warn);
