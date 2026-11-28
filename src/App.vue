<script setup lang="ts">
import { RouterLink, RouterView, useRoute } from 'vue-router';
import { darkTheme, type NDateLocale, type NLocale } from 'naive-ui';
import { computed, ref, watch } from 'vue';
import SSOLogin from '@/components/SSOLogin.vue';
import EVExcel from '@/components/icons/IconEvexcel.vue';
import LanguageSwitch from '@/components/LanguageSwitch.vue';
import { useLanguageStore } from '@/stores/LanguageStore';
import { themeOverrides } from '@/theme/naive';
import { COMPAT_DATE } from '@/api/esi/client';

const langStore = useLanguageStore();
const route = useRoute();
const loc = ref<NLocale | null>(null);
const dLoc = ref<NDateLocale | null>(null);

const isGameRoute = computed(() =>
  ['fitting', 'fitting-editor', 'industry'].includes(String(route.name)),
);

const version = __APP_VERSION__;
const esiCompat = COMPAT_DATE;

const nav = [
  { name: 'home', label: 'home.title' },
  { name: 'categories', label: 'types.category' },
  { name: 'market', label: 'market.title' },
  { name: 'epoch', label: 'epoch.title' },
  { name: 'harvest', label: 'harvest.title' },
  { name: 'reprocess', label: 'reprocess.title' },
  { name: 'appraisal', label: 'appraisal.title' },
  { name: 'industry', label: 'industry.title' },
  { name: 'fitting', label: 'fitting.title' },
  { name: 'rdf', label: 'rdf.title' },
] as const;

watch(
  () => langStore.getLocale(),
  (newLocale) => {
    const uiLocale = langStore.getUILocales()[newLocale];
    if (uiLocale) {
      loc.value = uiLocale.locale as NLocale;
      dLoc.value = uiLocale.dateLocale as NDateLocale;
    } else {
      loc.value = null;
      dLoc.value = null;
    }
  },
  { immediate: true },
);
</script>

<template>
  <n-config-provider
    :theme="darkTheme"
    :theme-overrides="themeOverrides"
    :locale="loc"
    :date-locale="dLoc"
  >
    <div class="shell" :class="{ 'shell-game': isGameRoute }">
      <header v-if="!isGameRoute" class="topbar">
        <RouterLink to="/" class="brand" :aria-label="$t('home.title')">
          <span class="brand-mark" aria-hidden="true"><EVExcel /></span>
          <span class="brand-copy">
            <span class="brand-name">EVE MULTITOOL</span>
            <span class="brand-sub">{{ $t('app.brandSub') }}</span>
          </span>
        </RouterLink>

        <nav class="nav">
          <RouterLink
            v-for="item in nav"
            :key="item.name"
            :to="{ name: item.name }"
            class="nav-item"
          >
            {{ $t(item.label) }}
          </RouterLink>
        </nav>

        <div class="topbar-actions">
          <span class="status-chip">
            <span class="status-dot" aria-hidden="true"></span>
            ESI {{ esiCompat }}
          </span>
          <SSOLogin size="small" />
          <LanguageSwitch />
        </div>
      </header>

      <main class="content">
        <RouterView />
      </main>

      <footer v-if="!isGameRoute" class="footer">
        <span class="footer-meta">EVE MULTITOOL · v{{ version }}</span>
        <span class="footer-meta">{{ $t('app.dataSource') }}</span>
        <span class="footer-spacer"></span>
        <span class="footer-links">
          <RouterLink :to="{ name: 'about' }">{{ $t('about.title') }}</RouterLink>
        </span>
        <span class="footer-disclaimer">{{ $t('app.disclaimer') }}</span>
      </footer>
    </div>
    <n-back-top v-if="!isGameRoute" :bottom="70" />
    <n-global-style />
  </n-config-provider>
</template>
