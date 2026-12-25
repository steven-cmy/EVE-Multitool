<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import { Settings, X } from '@vicons/tabler';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import { useSettingsStore } from '@/core/settings/SettingsStore';
import { trustedHosts, untrustHost } from '@/shared/link/trustedHosts';
import { BASE_ROOT_PX, FONT_BASE_PX, FONT_SIZES } from '@/core/settings/settings';

// 总设置：只放全站通用的设置；各工具自己的设置留在工具页里
const { t, locale } = useI18n();
const langStore = useLanguageStore();
const settings = useSettingsStore();

const languages = langStore.availableLocales();
</script>

<template>
  <n-popover trigger="click" placement="bottom-end" :width="300" :show-arrow="false">
    <template #trigger>
      <button type="button" class="settings-button" :aria-label="t('settings.title')">
        <n-icon :component="Settings" size="18" />
      </button>
    </template>
    <div class="panel">
      <strong class="title">{{ t('settings.title') }}</strong>

      <section class="group">
        <h3>{{ t('settings.interface') }}</h3>

        <div class="field" role="group" :aria-label="t('settings.language')">
          <span class="field-label">{{ t('settings.language') }}</span>
          <div class="langs">
            <button
              v-for="lang in languages"
              :key="lang.value"
              type="button"
              class="choice"
              :class="{ 'is-on': locale === lang.value }"
              :aria-pressed="locale === lang.value"
              @click="langStore.setLocale(lang.value)"
            >
              {{ lang.label }}
            </button>
          </div>
        </div>

        <div v-if="!locale.startsWith('en')" class="field">
          <div class="switch-row">
            <span class="field-label">{{ t('settings.importantNames') }}</span>
            <n-switch
              :value="langStore.englishNames"
              size="small"
              :aria-label="t('settings.importantNames')"
              @update:value="langStore.setEnglishNames"
            />
          </div>
          <p class="note">{{ t('settings.importantNamesNote') }}</p>
        </div>

        <div class="field" role="group" :aria-label="t('settings.fontSize')">
          <span class="field-label">{{ t('settings.fontSize') }}</span>
          <div class="sizes">
            <button
              v-for="size in FONT_SIZES"
              :key="size"
              type="button"
              class="choice size"
              :class="{ 'is-on': settings.fontSize === size }"
              :aria-pressed="settings.fontSize === size"
              @click="settings.setFontSize(size)"
            >
              <span class="sample" :style="{ fontSize: `${0.8 + (FONT_BASE_PX[size] / BASE_ROOT_PX) * 0.6}rem` }"
                >A</span
              >
              <span class="size-name">{{ t(`settings.sizes.${size}`) }}</span>
            </button>
          </div>
        </div>

        <div v-if="trustedHosts.length" class="field" role="group" :aria-label="t('settings.trustedHosts')">
          <span class="field-label">{{ t('settings.trustedHosts') }}</span>
          <ul class="hosts">
            <li v-for="host in trustedHosts" :key="host">
              <span class="host">{{ host }}</span>
              <button
                type="button"
                class="remove"
                :title="t('settings.removeHost', { host })"
                :aria-label="t('settings.removeHost', { host })"
                @click="untrustHost(host)"
              >
                <n-icon :component="X" size="14" />
              </button>
            </li>
          </ul>
          <p class="note">{{ t('settings.trustedHostsNote') }}</p>
        </div>
      </section>
    </div>
  </n-popover>
</template>

<style scoped>
.settings-button {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  padding: 0;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius);
  background: var(--button-bg);
  color: var(--text);
  cursor: pointer;
}

.settings-button:hover {
  border-color: var(--accent-dim);
}

.panel {
  display: flex;
  flex-direction: column;
  gap: var(--s6);
  max-width: calc(100vw - 32px);
  font-size: var(--t-md);
}

.title {
  font-size: var(--t-base);
}

.group {
  display: flex;
  flex-direction: column;
  gap: var(--s5);
  padding-top: var(--s5);
  border-top: 1px solid var(--line);
}

.group h3 {
  margin: 0;
  font-size: var(--t-xs);
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--muted);
}

.field {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
}

.field-label {
  font-size: var(--t-md);
  color: var(--muted);
}

.switch-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--s4);
}

.langs {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--s2);
}

.sizes {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: var(--s2);
}

.choice {
  padding: var(--s3) var(--s4);
  border: 1px solid var(--line-strong);
  border-radius: var(--radius);
  background: var(--button-bg);
  color: var(--text);
  font: inherit;
  font-size: var(--t-md);
  line-height: 1.3;
  cursor: pointer;
  overflow-wrap: anywhere;
}

.choice:hover {
  border-color: var(--accent-dim);
}

.choice.is-on {
  border-color: var(--accent-dim);
  background: var(--button-bg-primary);
  color: #dff6ff;
}

.size {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--s1);
  padding-inline: var(--s1);
}

.sample {
  line-height: 1.1;
}

.size-name {
  font-size: var(--t-xs);
  text-align: center;
}

.hosts {
  max-height: 9rem;
  margin: 0;
  padding: 0;
  overflow-y: auto;
  border: 1px solid var(--line);
  list-style: none;
}

.hosts li {
  display: flex;
  align-items: center;
  gap: var(--s3);
  padding: var(--s2) var(--s3);
}

.host {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}

.remove {
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  padding: 0;
  border: 0;
  background: none;
  color: var(--muted);
  cursor: pointer;
}

.remove:hover {
  color: var(--text);
}

.note {
  margin: 0;
  font-size: var(--t-xs);
  color: var(--muted);
}
</style>
