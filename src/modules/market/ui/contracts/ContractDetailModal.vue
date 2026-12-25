<template>
  <n-modal
    :show="show"
    preset="card"
    :title="title"
    :style="{ width: 'min(760px, 94vw)' }"
    :segmented="{ content: true, footer: true }"
    @update:show="(value: boolean) => emit('update:show', value)"
  >
    <n-spin v-if="state === 'loading'" size="small" />
    <n-empty v-else-if="!detail" size="small" :description="i18n.t('market.contracts.' + state)">
      <template v-if="state === 'unavailable'" #extra>
        <n-button size="small" @click="load">{{ i18n.t('market.chart.retry') }}</n-button>
      </template>
    </n-empty>

    <div v-else class="contract">
      <p v-if="detail.title" class="contract-title">“<LinkedText :text="detail.title" />”</p>

      <dl class="contract-fields">
        <dt>{{ i18n.t('market.contracts.field.issuer') }}</dt>
        <dd>
          <i18n-t
            v-if="detail.forCorporation"
            keypath="market.contracts.forCorporation"
            scope="global"
          >
            <template #name>
              <EntityLink kind="character" v-bind="party(detail.issuerId)" new-tab />
            </template>
            <template #corporation>
              <EntityLink kind="corporation" v-bind="party(detail.issuerCorporationId)" new-tab />
            </template>
          </i18n-t>
          <template v-else>
            <EntityLink kind="character" v-bind="party(detail.issuerId)" new-tab /> ·
            <EntityLink kind="corporation" v-bind="party(detail.issuerCorporationId)" new-tab />
          </template>
        </dd>
        <template v-for="field in fields" :key="field.label">
          <dt>{{ field.label }}</dt>
          <dd>
            <template v-if="field.place">
              <span
                v-if="field.place.security"
                class="contract-sec"
                :style="{ color: field.place.color }"
                >{{ field.place.security }}</span
              >
              <LocationLink
                :name="field.place.label"
                :location-id="field.place.locationId"
                :system-id="field.place.systemId"
                new-tab
              />
            </template>
            <template v-else>{{ field.value }}</template>
          </dd>
        </template>
      </dl>

      <!-- 和游戏里一样，从接受方的角度写：付多少、拿多少 -->
      <div v-for="line in money" :key="line.label" class="contract-money">
        <span>{{ line.label }}</span>
        <strong :class="line.tone">
          <PriceText v-if="line.value > 0" :value="line.value" inline copyable />
          <template v-else>{{ i18n.t('market.contracts.free') }}</template>
        </strong>
      </div>

      <section v-for="list in lists" :key="list.key">
        <h4 class="contract-list-title">
          {{ list.title }}
          <span>{{ i18n.t('market.contracts.itemCount', { count: int(list.items.length) }) }}</span>
          <n-button
            v-if="canAppraise"
            class="contract-appraise"
            size="tiny"
            :disabled="!namesReady"
            :data-test="`appraise-${list.key}`"
            @click="appraise(list.items)"
          >
            {{ i18n.t('market.contracts.appraise') }}
          </n-button>
        </h4>
        <ul class="contract-items">
          <li
            v-for="(item, index) in list.items"
            :key="index"
            :class="{ 'is-current': item.typeId === typeId }"
          >
            <span class="num contract-quantity">{{ int(item.quantity) }} ×</span>
            <TypeLabel :type-id="item.typeId" :name="nameOf(item.typeId)" new-tab />
            <span v-if="itemText(item)" class="contract-item-note">{{ itemText(item) }}</span>
          </li>
        </ul>
      </section>
    </div>

    <template #footer>
      <div class="contract-actions">
        <n-button
          type="primary"
          size="small"
          :loading="openingId !== undefined"
          :disabled="contractId === undefined || state === 'gone'"
          @click="contractId !== undefined && open(contractId)"
        >
          <template #icon><n-icon><ExternalLink /></n-icon></template>
          {{ i18n.t('market.orderList.contract.open') }}
        </n-button>
        <span v-if="detail" class="contract-hint">
          {{
            i18n.t('market.contracts.snapshot', {
              time: new Date(detail.snapshotAt).toLocaleString(uiLang),
            })
          }}
        </span>
      </div>
      <p v-if="message" role="status" class="contract-hint">{{ message }}</p>
      <!-- 只有点了「在游戏里打开」而且缺授权时才请求打开窗口的权限 -->
      <div v-if="needsLogin" class="contract-login">
        <p class="contract-hint">{{ i18n.t('market.orderList.contract.needScope') }}</p>
        <SSOLogin :scope="scope" :character="tokens.activeCharacter?.id" size="small" />
      </div>
    </template>
  </n-modal>
</template>

<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { ExternalLink } from '@vicons/tabler';
import {
  getContractDetail,
  type ContractDetail,
  type ContractItem,
} from '@/core/backend/contracts';
import { emit as emitEvent, hasListeners } from '@/core/events/bus';
import { fetchEntityNames } from '@/core/esi/names';
import { useTokenStore } from '@/core/sso/TokenStore';
import EntityLink from '@/shared/entity/EntityLink.vue';
import LinkedText from '@/shared/link/LinkedText.vue';
import LocationLink from '@/shared/location/LocationLink.vue';
import PriceText from '@/shared/price/PriceText.vue';
import TypeLabel from '@/shared/type/TypeLabel.vue';
import { useTypeNames } from '@/shared/type/useTypeNames';
import SSOLogin from '@/shared/ui/SSOLogin.vue';
import { useMarketFormat } from '../analysis/format';
import { formatLeft } from '../orderFormat';
import { useOpenContract } from '../useOpenContract';
import { useContractItemText } from './useContractItemText';
import { useContractPlaces, type ContractPlace } from './useContractPlaces';

/** 一份公开合同的详情，内容和顺序仿游戏里的合同窗口 */
const props = defineProps<{
  show: boolean;
  contractId?: number;
  /** 从哪个物品点进来的：清单里标出它 */
  typeId?: number;
}>();
const emit = defineEmits<{ 'update:show': [value: boolean] }>();

const i18n = useI18n();
const tokens = useTokenStore();
const { int, uiLang } = useMarketFormat();
const { nameOf, ready: namesReady } = useTypeNames();
const { itemText } = useContractItemText();
const { load: loadPlaces, placeOf } = useContractPlaces();
const { openingId, message, needsLogin, scope, open, reset } = useOpenContract();

const state = ref<'loading' | 'ready' | 'gone' | 'unavailable'>('loading');
const detail = shallowRef<ContractDetail>();
const names = shallowRef<Map<number, string>>(new Map());

const title = computed(() => {
  if (!detail.value) return i18n.t('market.contracts.detail');
  const kind = i18n.t(`market.contracts.kind.${detail.value.kind}`);
  return detail.value.kind === 'auction'
    ? kind
    : `${i18n.t('market.contracts.exchange')} · ${kind}`;
});

const time = (text: string) => new Date(text).toLocaleString(uiLang.value);

const party = (id: number) => ({ id, name: names.value.get(id) });

/** 估价模块被关掉时没有人处理这个事件，按钮就不显示 */
const canAppraise = computed(() => hasListeners('items:appraise'));
/** 把一侧的物品送去估价页；蓝图副本带上流程数和效率，不按原版估 */
const appraise = (items: ContractItem[]) => {
  emitEvent('items:appraise', {
    items: items.map((item) => {
      const research = typeof item.me === 'number' || typeof item.te === 'number';
      return {
        typeID: item.typeId,
        name: nameOf(item.typeId),
        quantity: item.quantity,
        ...(item.isCopy
          ? {
              copy: {
                runs: item.runs ?? undefined,
                me: item.me ?? undefined,
                te: item.te ?? undefined,
              },
            }
          : research
            ? { original: true }
            : {}),
      };
    }),
  });
};

const fields = computed(() => {
  const contract = detail.value;
  if (!contract) return [];
  const place = placeOf(contract);
  const row = (key: string, value: string) => ({
    label: i18n.t(`market.contracts.field.${key}`),
    value,
    place: undefined as ContractPlace | undefined,
  });
  return [
    row('availability', i18n.t('market.contracts.public')),
    { ...row('location', place.label), place },
    row('issued', time(contract.issued)),
    row(
      'expires',
      `${time(contract.expires)} · ${formatLeft(new Date(contract.expires).getTime() - Date.now())}`,
    ),
    // 收购合同的体积在数据里是 0
    ...(contract.volume > 0
      ? [
          row(
            'volume',
            `${contract.volume.toLocaleString(uiLang.value, { maximumFractionDigits: 2 })} m³`,
          ),
        ]
      : []),
    row('id', String(contract.contractId)),
  ];
});

const money = computed(() => {
  const contract = detail.value;
  if (!contract) return [];
  const line = (key: string, value: number, tone: string) => ({
    label: i18n.t(`market.contracts.money.${key}`, { count: int(contract.bids) }),
    value,
    tone,
  });
  if (contract.kind === 'auction') {
    return [
      line('start', contract.price, 'is-pay'),
      ...(typeof contract.bid === 'number' ? [line('bid', contract.bid, 'is-pay')] : []),
      ...(contract.buyout > 0 ? [line('buyout', contract.buyout, 'is-pay')] : []),
    ];
  }
  return [
    // 出售合同总写价格（0 = 免费）；其余只写有 ISK 的一边
    ...(contract.kind === 'sell' || contract.price > 0
      ? [line('pay', contract.price, 'is-pay')]
      : []),
    ...(contract.reward > 0 ? [line('get', contract.reward, 'is-get')] : []),
  ];
});

const lists = computed(() => {
  const items = detail.value?.items ?? [];
  return [
    { key: 'get', items: items.filter((item) => item.included) },
    { key: 'give', items: items.filter((item) => !item.included) },
  ]
    .filter((list) => list.items.length > 0)
    .map((list) => ({ ...list, title: i18n.t(`market.contracts.items.${list.key}`) }));
});

/** 只认最后一次打开的合同 */
let latest = 0;
const load = async () => {
  const id = props.contractId;
  if (id === undefined) return;
  const request = ++latest;
  reset();
  detail.value = undefined;
  names.value = new Map();
  state.value = 'loading';
  const result = await getContractDetail(id);
  if (request !== latest) return;
  if (typeof result === 'string') {
    state.value = result;
    return;
  }
  detail.value = result;
  state.value = 'ready';
  await Promise.all([
    loadPlaces([result], result.structureNames, true),
    // 查不到名字就显示编号
    fetchEntityNames([...new Set([result.issuerId, result.issuerCorporationId])].filter(Boolean))
      .then((rows) => {
        if (request === latest) names.value = new Map(rows.map((row) => [row.id, row.name]));
      })
      .catch(() => undefined),
  ]);
};

watch(
  () => (props.show ? props.contractId : undefined),
  () => {
    if (props.show) void load();
  },
  { immediate: true },
);
</script>

<style scoped>
.contract {
  display: flex;
  flex-direction: column;
  gap: var(--s5);
}

.contract-title {
  margin: 0;
  color: var(--text);
  overflow-wrap: anywhere;
}

.contract-fields {
  display: grid;
  grid-template-columns: max-content minmax(0, 1fr);
  gap: var(--s2) var(--s6);
  margin: 0;
  font-size: var(--t-sm);
}

.contract-fields dt {
  color: var(--muted);
}

.contract-fields dd {
  margin: 0;
  overflow-wrap: anywhere;
}

.contract-money {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--s5);
  padding: var(--s3) var(--s4);
  border: 1px solid var(--line-soft);
  background: var(--panel-inset);
}

.contract-money strong {
  font-size: var(--t-md);
}

.is-pay {
  color: var(--danger, #e86b63);
}

.is-get {
  color: var(--ok, #69b38a);
}

.contract-list-title {
  margin: 0 0 var(--s3);
  font-size: var(--t-md);
}

.contract-list-title span {
  margin-left: var(--s3);
  color: var(--muted);
  font-size: var(--t-sm);
  font-weight: 400;
}

.contract-appraise {
  margin-left: var(--s4);
}

.contract-items {
  max-height: 40vh;
  margin: 0;
  padding: 0;
  overflow: auto;
  border: 1px solid var(--line-soft);
  list-style: none;
  font-size: var(--t-sm);
}

.contract-items li {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s2) var(--s4);
  padding: var(--s2) var(--s4);
  border-bottom: 1px solid var(--line-soft);
}

.contract-items li.is-current {
  background: var(--row-hover);
  box-shadow: inset 2px 0 0 var(--accent);
}

.contract-quantity {
  min-width: 5em;
  text-align: right;
  font-variant-numeric: tabular-nums;
}

.contract-item-note,
.contract-hint {
  color: var(--muted);
  font-size: var(--t-xs);
}

.contract-hint {
  margin: 0;
}

.contract-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s3) var(--s5);
}

.contract-login {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
  margin-top: var(--s3);
}

.contract-sec {
  margin-right: var(--s2);
}
</style>
