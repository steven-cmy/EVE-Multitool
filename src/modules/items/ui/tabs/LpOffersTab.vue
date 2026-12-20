<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import TabError from './TabError.vue';
import { getLpOffers } from '@/core/backend/loyalty';
import { resolveEntityNames } from '@/core/esi/entityNames';
import { getImageUrl } from '@/core/images';
import type { SdeType } from '@/core/sde';
import { formatQuantity } from '@/shared/price/format';
import TypeLabel from '@/shared/type/TypeLabel.vue';
import { useTypeNames } from '@/shared/type/useTypeNames';
import { mergeLpOffers, type LpRow } from '@/modules/items/domain/lpOffers';

/** LP 兑换：能在哪些 NPC 军团的忠诚点商店换到本物品 */
const props = defineProps<{ type: SdeType }>();

/** 一行最多直接列出几个军团，多的收进“+N” */
const SHOWN_CORPORATIONS = 3;

const { locale } = useI18n();
const { nameOf } = useTypeNames();

const rows = ref<LpRow[]>([]);
const pulledAt = ref(0);
const names = ref(new Map<number, string>());
const loading = ref(true);
const error = ref<string>();

const load = async () => {
  const typeID = props.type.typeID;
  loading.value = true;
  error.value = undefined;
  rows.value = [];
  try {
    const response = await getLpOffers(typeID);
    if (props.type.typeID !== typeID) return;
    rows.value = mergeLpOffers(response.offers);
    pulledAt.value = response.pulledAt;
    // 军团名晚一点到没关系，先显示 ID
    void resolveEntityNames(response.offers.map((offer) => offer.corporationId)).then((resolved) => {
      names.value = new Map([...names.value, ...resolved]);
    });
  } catch (err) {
    if (props.type.typeID === typeID) error.value = err instanceof Error ? err.message : String(err);
  } finally {
    if (props.type.typeID === typeID) loading.value = false;
  }
};

watch(() => props.type.typeID, load, { immediate: true });

const showAk = computed(() => rows.value.some((row) => row.akCost > 0));
const date = computed(() => (pulledAt.value ? new Date(pulledAt.value).toLocaleDateString(locale.value) : ''));
const number = (value: number) => formatQuantity(value, locale.value);

const corporationName = (id: number) => names.value.get(id) ?? String(id);
const corporationsOf = (row: LpRow) =>
  [...row.corporationIds].sort((a, b) => corporationName(a).localeCompare(corporationName(b)));
const logo = (id: number) => getImageUrl({ category: 'corporations', id, size: 64 });
</script>

<template>
  <n-spin v-if="loading" size="small" />
  <TabError v-else-if="error" :message="error" @retry="load" />
  <n-empty v-else-if="rows.length === 0" :description="$t('types.lp.empty')" />
  <div v-else class="lp">
    <p class="lp-date">{{ $t('types.lp.updated', { date }) }}</p>
    <div class="lp-scroll">
      <n-table size="small" :single-line="false">
        <thead>
          <tr>
            <th>{{ $t('types.lp.corporation') }}</th>
            <th class="lp-number">{{ $t('types.lp.quantity') }}</th>
            <th class="lp-number">LP</th>
            <th class="lp-number">ISK</th>
            <th v-if="showAk" class="lp-number">AK</th>
            <th>{{ $t('types.lp.requiredItems') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in rows" :key="row.key">
            <td>
              <ul class="lp-list">
                <li v-for="id in corporationsOf(row).slice(0, SHOWN_CORPORATIONS)" :key="id" class="lp-corporation">
                  <img :src="logo(id)" width="24" height="24" alt="" loading="lazy" />
                  <span>{{ corporationName(id) }}</span>
                </li>
                <li v-if="row.corporationIds.length > SHOWN_CORPORATIONS">
                  <n-popover trigger="click" scrollable style="max-height: 20rem">
                    <template #trigger>
                      <n-button text size="small" class="lp-more">
                        +{{ row.corporationIds.length - SHOWN_CORPORATIONS }}
                      </n-button>
                    </template>
                    <ul class="lp-list">
                      <li v-for="id in corporationsOf(row)" :key="id" class="lp-corporation">
                        <img :src="logo(id)" width="24" height="24" alt="" loading="lazy" />
                        <span>{{ corporationName(id) }}</span>
                      </li>
                    </ul>
                  </n-popover>
                </li>
              </ul>
            </td>
            <td class="lp-number num">{{ number(row.quantity) }}</td>
            <td class="lp-number num">{{ number(row.lpCost) }}</td>
            <td class="lp-number num">{{ number(row.iskCost) }}</td>
            <td v-if="showAk" class="lp-number num">{{ number(row.akCost) }}</td>
            <td>
              <ul class="lp-list">
                <li v-for="item in row.requiredItems" :key="item.typeId" class="lp-item">
                  <TypeLabel :type-id="item.typeId" :name="nameOf(item.typeId)" />
                  <span class="lp-count num">×{{ number(item.quantity) }}</span>
                </li>
              </ul>
            </td>
          </tr>
        </tbody>
      </n-table>
    </div>
  </div>
</template>

<style scoped>
.lp-date {
  margin: 0 0 var(--s3);
  font-size: var(--t-xs);
  color: var(--muted);
}

.lp-scroll {
  overflow-x: auto;
}

.lp-number {
  text-align: right;
  white-space: nowrap;
}

.lp-list {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
  margin: 0;
  padding: 0;
  list-style: none;
}

.lp-corporation,
.lp-item {
  display: flex;
  align-items: center;
  gap: var(--s3);
}

.lp-count {
  color: var(--muted);
  font-size: var(--t-xs);
}
</style>
