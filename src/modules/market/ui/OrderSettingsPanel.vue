<template>
  <div class="order-settings">
    <label class="order-settings-row">
      <span>{{ i18n.t('market.orderList.settings.rows') }}</span>
      <n-input-number
        :value="prefs.rows"
        :min="MIN_ROWS"
        :max="MAX_ROWS"
        :step="5"
        size="small"
        class="order-settings-number"
        @update:value="(value: number | null) => (prefs.rows = clampRows(value))"
      />
    </label>
    <p class="order-settings-note">{{ i18n.t('market.orderList.settings.rowsNote') }}</p>

    <div class="order-settings-row">
      <span>
        {{ i18n.t('market.orderList.settings.mark') }}
        <HelpHint :label="$t('help.about')">{{ i18n.t('market.orderList.settings.markNote') }}</HelpHint>
      </span>
      <n-switch v-model:value="prefs.mark" />
    </div>
    <p class="order-settings-note">{{ i18n.t('market.orderList.settings.markShort') }}</p>

    <div class="order-settings-row">
      <span>
        {{ i18n.t('market.orderList.settings.contracts') }}
        <HelpHint :label="$t('help.about')">{{ i18n.t('market.orderList.settings.contractsNote') }}</HelpHint>
      </span>
      <n-switch v-model:value="prefs.showContracts" />
    </div>

    <div class="order-settings-row">
      <span>
        {{ i18n.t('market.orderList.settings.contractsInStats') }}
        <HelpHint :label="$t('help.about')">{{ i18n.t('market.orderList.settings.contractsInStatsNote') }}</HelpHint>
      </span>
      <n-switch v-model:value="prefs.contractsInStats" />
    </div>

    <div>
      <n-button size="small" tertiary type="warning" @click="store.reset()">
        {{ i18n.t('market.orderList.settings.reset') }}
      </n-button>
    </div>
  </div>
</template>

<script setup lang="ts">
import HelpHint from '@/shared/ui/HelpHint.vue';
import { storeToRefs } from 'pinia';
import { useI18n } from 'vue-i18n';
import { useOrderPrefsStore } from '@/modules/market/store/OrderPrefsStore';
import { MAX_ROWS, MIN_ROWS, clampRows } from '@/modules/market/domain/orderPrefs';

const i18n = useI18n();
const store = useOrderPrefsStore();
const { prefs } = storeToRefs(store);
</script>

<style scoped>
.order-settings {
  display: flex;
  flex-direction: column;
  gap: var(--s4);
}

.order-settings-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--s5);
}

.order-settings-number {
  width: 120px;
}

.order-settings-note {
  margin: calc(var(--s2) * -1) 0 0;
  font-size: var(--t-xs);
  color: var(--muted);
}
</style>
