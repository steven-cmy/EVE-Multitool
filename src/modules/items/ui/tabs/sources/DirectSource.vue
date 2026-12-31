<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import type { SdeType } from '@/core/sde';
import { DIRECT_MARKUP, directPrice } from '@/modules/items/domain/directSkills';
import { loadNpcSells } from '@/modules/items/domain/sources';
import PriceText from '@/shared/price/PriceText.vue';
import FinePrint from '@/shared/ui/FinePrint.vue';

/** 远程购买：在游戏的技能窗口直接买，买后自动吸收。价格由 NPC 最低卖价算出，规则见 directSkills.ts */
const props = defineProps<{ type: SdeType; blueprint: boolean }>();

const { locale } = useI18n();
const percent = computed(() => DIRECT_MARKUP.toLocaleString(locale.value, { style: 'percent' }));
const lowest = ref<number>();
watch(
  () => props.type.typeID,
  async (typeID) => {
    lowest.value = undefined;
    // 取不到时不写价格；错误和重试在「NPC 出售」里
    const orders = (await loadNpcSells(typeID).catch(() => undefined))?.orders ?? [];
    if (props.type.typeID !== typeID || orders.length === 0) return;
    lowest.value = orders.reduce((low, { price }) => Math.min(low, price), Infinity);
  },
  { immediate: true },
);
</script>

<template>
  <p>{{ $t('types.sources.directHow') }}</p>
  <p v-if="lowest !== undefined" class="remote" data-test="direct-price">
    <span>{{ $t('types.sources.directPrice') }}</span>
    <PriceText :value="directPrice(lowest)" inline />
    <small>
      {{ $t('types.sources.directNpc') }} <PriceText :value="lowest" inline /> ·
      {{ $t('types.sources.directMarkup', { percent }) }}
    </small>
  </p>
  <FinePrint>
    <i18n-t keypath="types.sources.directNote" scope="global">
      <template #wiki
        ><a
          href="https://wiki.eveuniversity.org/Skillbook_Program_Seeded_Price"
          target="_blank"
          rel="noopener"
          >EVE University Wiki</a
        ></template
      >
      <template #percent>{{ percent }}</template>
    </i18n-t>
  </FinePrint>
</template>

<style scoped>
p {
  margin: 0;
}
.remote {
  display: flex;
  flex-wrap: wrap;
  gap: 0 var(--s3);
  align-items: baseline;
  margin-top: var(--s2);
}
small {
  color: var(--muted);
}
</style>
