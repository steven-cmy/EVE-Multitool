<script setup lang="ts">
import { RouterLink, RouterView } from 'vue-router';
import { darkTheme, type NDateLocale, type NLocale } from 'naive-ui';
import { computed, ref, watch } from 'vue';
import NavBar from '@/app/ui/NavBar.vue';
import AccountMenu from '@/app/ui/AccountMenu.vue';
import EVExcel from '@/shared/ui/icons/IconEvexcel.vue';
import OriginalNameTip from '@/shared/names/OriginalNameTip.vue';
import SettingsMenu from '@/app/ui/SettingsMenu.vue';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import { scaleThemeOverrides } from '@/app/theme/naive';
import { useSettingsStore } from '@/core/settings/SettingsStore';
import { UI_THEME } from '@/core/settings/theme';
import { BASE_ROOT_PX } from '@/core/settings/settings';
import { authPrompt } from '@/core/sso/authPrompt';
import { COMPAT_DATE } from '@/core/esi/constants';
import LocationMenu from '@/shared/location/LocationMenu.vue';
import OutboundDialog from '@/shared/link/OutboundDialog.vue';
import { statusUrl as readStatusUrl } from '@/core/runtimeConfig';

const langStore = useLanguageStore();
const settings = useSettingsStore();
const themeOverrides = computed(() => scaleThemeOverrides(settings.rootFontPx / BASE_ROOT_PX));
const loc = ref<NLocale | null>(null);
const dLoc = ref<NDateLocale | null>(null);

const version = __APP_VERSION__;
const esiCompat = COMPAT_DATE;
const statusUrl = readStatusUrl();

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
    :theme="UI_THEME === 'dark' ? darkTheme : null"
    :theme-overrides="themeOverrides"
    :locale="loc"
    :date-locale="dLoc"
  >
    <div class="shell">
      <header class="topbar" :class="{ 'is-asking': authPrompt }">
        <RouterLink to="/" class="brand" :aria-label="$t('home.title')">
          <span class="brand-mark" aria-hidden="true"><EVExcel /></span>
          <span class="brand-copy">
            <span class="brand-name">EVE MULTITOOL</span>
            <span class="brand-sub">{{ $t('app.brandSub') }}</span>
          </span>
        </RouterLink>

        <NavBar />

        <div class="topbar-actions">
          <span class="status-chip">
            <span class="status-dot" aria-hidden="true"></span>
            ESI {{ esiCompat }}
          </span>
          <AccountMenu />
          <SettingsMenu />
        </div>
      </header>

      <main class="content">
        <RouterView />
      </main>

      <footer class="footer">
        <span class="footer-meta">EVE MULTITOOL · v{{ version }}</span>
        <span class="footer-meta">{{ $t('app.dataSource') }}</span>
        <span class="footer-spacer"></span>
        <span class="footer-links">
          <a v-if="statusUrl" :href="statusUrl" target="_blank" rel="noopener noreferrer">{{ $t('app.statusPage') }}</a>
          <RouterLink :to="{ name: 'about' }">{{ $t('about.title') }}</RouterLink>
        </span>
        <span class="footer-disclaimer">{{ $t('app.disclaimer') }} {{ $t('app.iconCredit') }}</span>
      </footer>
    </div>
    <LocationMenu />
    <OutboundDialog />
    <n-back-top :bottom="70" />
    <n-global-style />
    <OriginalNameTip />
  </n-config-provider>
</template>
