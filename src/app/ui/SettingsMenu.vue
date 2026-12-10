<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import { Settings } from '@vicons/tabler';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import { useMarketStore } from '@/shared/market/MarketStore';
import { useSettingsStore } from '@/core/settings/SettingsStore';
import { FONT_SCALE, FONT_SIZES, PRICE_METHODS } from '@/core/settings/settings';
import { optionalManifests } from '@/app/modules';

// 总设置：只放全站通用的设置；各工具自己的设置留在工具页里
const { t, locale } = useI18n();
const langStore = useLanguageStore();
const marketStore = useMarketStore();
const settings = useSettingsStore();

const languages = langStore.availableLocales();

// 可以开关的工具：名字用它在顶栏里的名称
const toggleable = optionalManifests.flatMap((manifest) =>
  manifest.nav?.[0] ? [{ id: manifest.id, title: manifest.nav[0].title }] : [],
);
const reload = () => window.location.reload();
const isEnabled = (id: string) => !settings.disabledModules.includes(id);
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
              <span class="sample" :style="{ fontSize: `${0.8 + FONT_SCALE[size] * 0.6}rem` }"
                >A</span
              >
              <span class="size-name">{{ t(`settings.sizes.${size}`) }}</span>
            </button>
          </div>
        </div>
      </section>

      <section class="group">
        <h3>{{ t('settings.market') }}</h3>
        <div class="field" role="group" :aria-label="t('market.priceMethod.label')">
          <span class="field-label">{{ t('market.priceMethod.label') }}</span>
          <div class="methods">
            <button
              v-for="method in PRICE_METHODS"
              :key="method"
              type="button"
              class="choice"
              :class="{ 'is-on': marketStore.priceMethod === method }"
              :aria-pressed="marketStore.priceMethod === method"
              @click="marketStore.priceMethod = method"
            >
              {{ t(`market.priceMethod.${method}`) }}
            </button>
          </div>
          <p class="note">{{ t('settings.priceMethodNote') }}</p>
        </div>
      </section>

      <section class="group">
        <h3>{{ t('settings.modules.title') }}</h3>
        <div class="field" role="group" :aria-label="t('settings.modules.title')">
          <div class="langs">
            <button
              v-for="tool in toggleable"
              :key="tool.id"
              type="button"
              class="choice"
              :class="{ 'is-on': isEnabled(tool.id) }"
              :aria-pressed="isEnabled(tool.id)"
              @click="settings.setModuleEnabled(tool.id, !isEnabled(tool.id))"
            >
              {{ t(tool.title) }}
            </button>
          </div>
          <p class="note">{{ t('settings.modules.hint') }}</p>
          <button v-if="settings.modulesChanged" type="button" class="choice is-on" @click="reload">
            {{ t('settings.modules.reload') }}
          </button>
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

.methods {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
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

.note {
  margin: 0;
  font-size: var(--t-xs);
  color: var(--muted);
}
</style>
