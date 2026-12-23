<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import type { CharacterProfile, PriceProfile } from '@/modules/industry/domain/plan/types';

/** 角色（技能）与价格档案：选档案，管理在抽屉里 */
defineProps<{
  characters: CharacterProfile[];
  prices: PriceProfile[];
  characterId: string;
  priceId: string;
  /** 来源说明：ESI 角色 / 全 V（未登录）/ 手选 */
  sourceKind: 'esi' | 'allV' | 'manual' | 'profile';
}>();
const emit = defineEmits<{ character: [id: string]; price: [id: string]; manage: [] }>();
const i18n = useI18n();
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
    </div>
    <div class="bp-row">
      <n-button size="small" @click="emit('manage')">{{ i18n.t('plan.profiles.manage') }}</n-button>
    </div>
  </div>
</template>
