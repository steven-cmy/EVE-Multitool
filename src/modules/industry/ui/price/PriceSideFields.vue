<script setup lang="ts">
/** 一侧（材料或产物）的取价口径：来源、地点、买单还是卖单、取价方式 */
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import type { PriceSide } from '@/modules/industry/domain/plan/types';
import { placeKey, placeLocation } from '@/modules/industry/domain/prices';
import { usePlaceOptions } from '@/modules/industry/store/usePlaceOptions';

const props = defineProps<{ title: string; value: PriceSide }>();
const emit = defineEmits<{ change: [value: PriceSide] }>();
const i18n = useI18n();
const { options, search, selected } = usePlaceOptions(
  () => props.value.location,
  (name) => i18n.t('prices.region', { name }),
);
const sources = computed(() =>
  (['market', 'stored'] as const).map((value) => ({ value, label: i18n.t(`prices.source.${value}`) })),
);
const set = (patch: Partial<PriceSide>) => emit('change', { ...props.value, ...patch });
const setPlace = (key: string) => {
  const location = placeLocation(key);
  if (location) set({ location });
};
</script>

<template>
  <div class="price-side" role="group" :aria-label="title">
    <strong class="price-side-title">{{ title }}</strong>
    <label class="bp-field">
      <span>{{ i18n.t('prices.source.label') }}</span>
      <n-select
        :value="value.source ?? 'market'"
        :options="sources"
        size="small"
        style="width: 132px"
        @update:value="(source: 'market' | 'stored') => set({ source })"
      />
    </label>
    <label class="bp-field">
      <span>{{ i18n.t('prices.place') }}</span>
      <n-select
        :value="placeKey(value.location)"
        :options="options"
        :placeholder="i18n.t('prices.placeSearch')"
        :fallback-option="() => selected"
        filterable
        remote
        size="small"
        style="width: 190px"
        @search="search"
        @update:show="(show: boolean) => !show && search('')"
        @update:value="setPlace"
      />
    </label>
    <div class="bp-field">
      <span>{{ i18n.t('plan.profiles.sideLabel') }}</span>
      <n-radio-group :value="value.side" size="small" @update:value="(side: 'sell' | 'buy') => set({ side })">
        <n-radio-button value="sell">{{ i18n.t('plan.profiles.side.sell') }}</n-radio-button>
        <n-radio-button value="buy">{{ i18n.t('plan.profiles.side.buy') }}</n-radio-button>
      </n-radio-group>
    </div>
    <div class="bp-field">
      <span>{{ i18n.t('plan.profiles.methodLabel') }}</span>
      <n-radio-group :value="value.method" size="small" @update:value="(method: 'best' | 'fivePercent') => set({ method })">
        <n-radio-button value="best">{{ i18n.t('plan.profiles.method.best') }}</n-radio-button>
        <n-radio-button value="fivePercent">{{ i18n.t('plan.profiles.method.fivePercent') }}</n-radio-button>
      </n-radio-group>
    </div>
    <p v-if="value.source === 'stored'" class="bp-note price-side-note">{{ i18n.t('prices.storedFallback') }}</p>
  </div>
</template>

<style scoped>
.price-side {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: var(--s2) var(--s4);
}
.price-side-title {
  min-width: 4.5em;
  padding-bottom: 5px;
}
.price-side-note {
  flex-basis: 100%;
}
</style>
