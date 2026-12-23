<script setup lang="ts">
/** 储存价格表：逐个填、粘贴一整份，或把当前用到的物品的市场价存进来；只存在这个浏览器里 */
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { findTypeByExactName, type SdeSearchRow } from '@/core/sde';
import TypeLabel from '@/shared/type/TypeLabel.vue';
import TypePicker from '@/shared/type/TypePicker.vue';
import { parsePriceLines } from '@/modules/industry/domain/prices';
import { usePriceStore } from '@/modules/industry/store/PriceStore';

const props = defineProps<{ show: boolean; market: Readonly<Record<number, number>>; nameOf: (typeID: number) => string }>();
const emit = defineEmits<{ 'update:show': [value: boolean] }>();
const i18n = useI18n();
const store = usePriceStore();
const LIMIT = 200;

const pending = ref<number | null>(null);
const price = ref<number | null>(null);
const add = () => {
  if (!pending.value || !price.value) return;
  store.store({ [pending.value]: price.value });
  pending.value = null;
  price.value = null;
};

const text = ref('');
const message = ref('');
const reading = ref(false);
const paste = async () => {
  reading.value = true;
  try {
    const { rows, skipped } = parsePriceLines(text.value);
    const table: Record<number, number> = {};
    const unknown = [...skipped];
    for (const row of rows) {
      const id = typeof row.ref === 'number' ? row.ref : await findTypeByExactName(row.ref).catch(() => undefined);
      if (id === undefined) unknown.push(row.line);
      else table[id] = row.price;
    }
    store.store(table);
    const saved = i18n.t('prices.table.saved', { count: Object.keys(table).length });
    message.value = unknown.length ? `${saved} ${i18n.t('prices.table.unknown', { names: unknown.slice(0, 8).join(', ') })}` : saved;
    text.value = unknown.join('\n');
  } finally {
    reading.value = false;
  }
};
const marketCount = computed(() => Object.keys(props.market).length);
const saveMarket = () => {
  store.store(props.market);
  message.value = i18n.t('prices.table.saved', { count: marketCount.value });
};

const filter = ref('');
const rows = computed(() => {
  const wanted = filter.value.trim().toLowerCase();
  return Object.entries(store.stored)
    .map(([key, value]) => ({ typeID: Number(key), price: value, name: props.nameOf(Number(key)) }))
    .filter((row) => !wanted || row.name.toLowerCase().includes(wanted))
    .sort((a, b) => a.name.localeCompare(b.name));
});
const change = (typeID: number, value: number | null) => {
  if (value && value > 0) store.store({ [typeID]: value });
};
</script>

<template>
  <n-modal :show="show" preset="card" :title="i18n.t('prices.table.title')" style="width: min(640px, 96vw)" @update:show="(value: boolean) => emit('update:show', value)">
    <div class="bp-body stored-prices">
      <p class="bp-note">{{ i18n.t('prices.table.note') }}</p>
      <div class="bp-row">
        <label class="bp-field stored-pick">
          <span>{{ i18n.t('prices.table.item') }}</span>
          <TypePicker :value="pending" @select="(row: SdeSearchRow) => (pending = row[0])" @update:value="(value: number | null) => (pending = value)" />
        </label>
        <label class="bp-field">
          <span>{{ i18n.t('prices.table.price') }}</span>
          <n-input-number v-model:value="price" :min="0" :show-button="false" style="width: 150px" @keyup.enter="add" />
        </label>
        <n-button type="primary" :disabled="!pending || !price" @click="add">{{ i18n.t('prices.table.add') }}</n-button>
      </div>
      <label class="bp-field">
        <span>{{ i18n.t('prices.table.paste') }}</span>
        <n-input v-model:value="text" type="textarea" :rows="3" placeholder="Tritanium 5.2" />
      </label>
      <div class="bp-row">
        <n-button size="small" :disabled="!text.trim()" :loading="reading" @click="paste">{{ i18n.t('prices.table.pasteApply') }}</n-button>
        <n-button size="small" :disabled="!marketCount" @click="saveMarket">{{ i18n.t('prices.table.saveMarket', { count: marketCount }) }}</n-button>
      </div>
      <p v-if="message" class="bp-note" role="status">{{ message }}</p>

      <p v-if="!Object.keys(store.stored).length" class="bp-note">{{ i18n.t('prices.table.empty') }}</p>
      <template v-else>
        <div class="bp-row">
          <n-input v-model:value="filter" size="small" clearable :placeholder="i18n.t('prices.table.filter')" style="max-width: 260px" />
          <n-popconfirm @positive-click="store.clearStored()">
            <template #trigger>
              <n-button size="small">{{ i18n.t('prices.table.clear') }}</n-button>
            </template>
            {{ i18n.t('prices.table.clearConfirm') }}
          </n-popconfirm>
        </div>
        <ul class="stored-list">
          <li v-for="row in rows.slice(0, LIMIT)" :key="row.typeID">
            <TypeLabel :type-id="row.typeID" :name="row.name" />
            <n-input-number
              :value="row.price"
              :min="0"
              :show-button="false"
              size="small"
              :input-props="{ 'aria-label': row.name }"
              :update-value-on-input="false"
              @update:value="(value: number | null) => change(row.typeID, value)"
            />
            <n-button size="small" quaternary :aria-label="i18n.t('prices.table.remove', { name: row.name })" @click="store.removeStored(row.typeID)">✕</n-button>
          </li>
        </ul>
        <p v-if="rows.length > LIMIT" class="bp-note">{{ i18n.t('prices.table.more', { count: rows.length - LIMIT }) }}</p>
      </template>
    </div>
  </n-modal>
</template>

<style scoped>
.stored-pick {
  flex: 1 1 220px;
}
.stored-list {
  display: flex;
  flex-direction: column;
  gap: var(--s1);
  max-height: 320px;
  margin: 0;
  padding: 0;
  overflow-y: auto;
  list-style: none;
}
.stored-list li {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 150px auto;
  align-items: center;
  gap: var(--s2);
}
</style>
