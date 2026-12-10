<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import { useHubOptions } from '@/modules/industry/store/useHubOptions';
import type { CharacterProfile, PriceProfile } from '@/modules/industry/domain/plan/types';

/** 角色（技能）与价格档案：选档案，管理在抽屉里 */
const props = defineProps<{
  characters: CharacterProfile[];
  prices: PriceProfile[];
  characterId: string;
  priceId: string;
  /** 来源说明：ESI 角色 / 全 V（未登录）/ 手选 */
  sourceKind: 'esi' | 'allV' | 'manual' | 'profile';
  hubKeyOf: (profile: PriceProfile, side: 'materials' | 'products') => string | undefined;
}>();
const emit = defineEmits<{ character: [id: string]; price: [id: string]; manage: [] }>();
const i18n = useI18n();
const { options: hubOptions } = useHubOptions();
const hubLabel = (key: string | undefined) => hubOptions.value.find((option) => option.value === key)?.label ?? '—';
const current = () => props.prices.find((entry) => entry.id === props.priceId);
</script>

<template>
  <div class="bp-body">
    <div class="bp-row">
      <label class="bp-field" style="min-width: 240px">
        <span>{{ i18n.t('plan.profiles.character') }}</span>
        <n-select :value="characterId" :options="characters.map((c) => ({ value: c.id, label: c.name }))" size="small" @update:value="(v: string) => emit('character', v)" />
      </label>
      <p class="bp-note">{{ i18n.t(`plan.profiles.source.${sourceKind}`) }}</p>
    </div>
    <div class="bp-row">
      <label class="bp-field" style="min-width: 240px">
        <span>{{ i18n.t('plan.profiles.price') }}</span>
        <n-select :value="priceId" :options="prices.map((c) => ({ value: c.id, label: c.name }))" size="small" @update:value="(v: string) => emit('price', v)" />
      </label>
      <p v-if="current()" class="bp-note">
        {{ i18n.t('plan.profiles.materialsLine', { hub: hubLabel(hubKeyOf(current()!, 'materials')), side: i18n.t(`plan.profiles.side.${current()!.materials.side}`), method: i18n.t(`plan.profiles.method.${current()!.materials.method}`) }) }}
        ·
        {{ i18n.t('plan.profiles.productsLine', { hub: hubLabel(hubKeyOf(current()!, 'products')), side: i18n.t(`plan.profiles.side.${current()!.products.side}`), method: i18n.t(`plan.profiles.method.${current()!.products.method}`) }) }}
      </p>
    </div>
    <div class="bp-row">
      <n-button size="small" @click="emit('manage')">{{ i18n.t('plan.profiles.manage') }}</n-button>
    </div>
  </div>
</template>
