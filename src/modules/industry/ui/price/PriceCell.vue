<script setup lang="ts">
/**
 * 一个物品的单价和来源；点开可以手填、恢复，或存进储存价格表。
 * sale：成品在某一份计划里的售价，自定义的只交给那份计划（custom 事件），不动共用的价格，旁边仍列出原来的价格
 */
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import PriceText from '@/shared/price/PriceText.vue';
import type { PricedItem } from '@/modules/industry/domain/prices';
import { usePriceStore } from '@/modules/industry/store/PriceStore';

const props = defineProps<{ typeId: number; name: string; item?: PricedItem; loading?: boolean; sale?: boolean; custom?: number }>();
const emit = defineEmits<{ custom: [price: number | undefined] }>();
const i18n = useI18n();
const store = usePriceStore();
const show = ref(false);
const draft = ref<number | null>(null);

const shown = computed(() => props.custom ?? props.item?.price);
const own = computed(() => props.custom !== undefined || (!props.sale && props.item?.origin === 'manual'));
const onShow = (value: boolean) => {
  show.value = value;
  if (value) draft.value = shown.value ?? null;
};
const usable = () => draft.value !== null && draft.value > 0;
const apply = () => {
  if (!usable()) return;
  if (props.sale) emit('custom', draft.value!);
  else void store.setManual(props.typeId, draft.value!);
  show.value = false;
};
const restore = () => {
  if (props.sale) emit('custom', undefined);
  else void store.setManual(props.typeId, undefined);
  show.value = false;
};
const save = () => {
  if (!usable()) return;
  store.store({ [props.typeId]: draft.value! });
  show.value = false;
};
</script>

<template>
  <n-popover trigger="click" :show="show" placement="bottom-end" @update:show="onShow">
    <template #trigger>
      <button
        type="button"
        class="price-cell"
        :class="{ 'is-none': shown === undefined && !loading }"
        :title="i18n.t('prices.edit')"
        :aria-label="i18n.t('prices.editOf', { name })"
      >
        <template v-if="custom !== undefined">
          <PriceText inline :value="custom" />
          <small class="price-origin is-manual">{{ i18n.t('plan.sale.custom') }}</small>
        </template>
        <template v-else-if="item">
          <PriceText inline :value="item.price" />
          <small class="price-origin" :class="`is-${item.origin}`">{{ i18n.t(`prices.origin.${item.origin}`) }}</small>
        </template>
        <span v-else-if="loading">…</span>
        <span v-else>{{ i18n.t(sale ? 'plan.sale.none' : 'prices.none') }}</span>
      </button>
    </template>
    <form class="price-edit" @submit.prevent="apply">
      <strong>{{ name }}</strong>
      <small v-if="sale" class="price-origin">{{ i18n.t('plan.sale.note') }}</small>
      <small v-if="sale && item" class="price-origin">{{ i18n.t(`prices.origin.${item.origin}`) }} <PriceText inline :value="item.price" /></small>
      <n-input-number
        v-model:value="draft"
        :min="0"
        :show-button="false"
        size="small"
        :placeholder="i18n.t('prices.manual')"
        :input-props="{ 'aria-label': i18n.t('prices.manual') }"
      >
        <template #suffix>ISK</template>
      </n-input-number>
      <div class="price-edit-actions">
        <n-button size="small" type="primary" attr-type="submit" :disabled="!usable()">{{ i18n.t('prices.apply') }}</n-button>
        <n-button v-if="!sale" size="small" :disabled="!usable()" @click="save">{{ i18n.t('prices.toStored') }}</n-button>
        <n-button v-if="own" size="small" quaternary @click="restore">{{ i18n.t('prices.restore') }}</n-button>
      </div>
    </form>
  </n-popover>
</template>

<style scoped>
.price-cell {
  display: inline-flex;
  align-items: baseline;
  gap: var(--s2);
  padding: 2px 4px;
  border: 0;
  border-bottom: 1px dashed var(--line);
  background: none;
  color: inherit;
  font: inherit;
  cursor: pointer;
}
.price-cell:hover,
.price-cell:focus-visible {
  border-bottom-color: currentColor;
}
.price-cell.is-none {
  color: var(--danger, #d76a6a);
}
.price-origin {
  color: var(--muted);
}
.price-origin.is-manual,
.price-origin.is-stored {
  color: var(--accent, var(--text));
}
.price-edit {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
  min-width: 220px;
}
.price-edit-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s2);
}
</style>
