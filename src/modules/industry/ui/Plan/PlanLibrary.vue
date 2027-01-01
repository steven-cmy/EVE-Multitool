<script setup lang="ts">
import HelpHint from '@/shared/ui/HelpHint.vue';
import { isAuthError } from '@/core/esi/authed';
import { filterByName } from '@/shared/names/filterByName';
import { computed, onBeforeUnmount, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { SCOPE_ASSETS, SCOPE_BLUEPRINTS } from '@/core/esi/scopes';
import AuthHint from '@/shared/auth/AuthHint.vue';
import PriceText from '@/shared/price/PriceText.vue';
import TypeLabel from '@/shared/type/TypeLabel.vue';
import TypePicker from '@/shared/type/TypePicker.vue';
import type { SdeSearchRow } from '@/core/sde';
import { copyText } from '@/modules/industry/store/copyText';
import { useBlueprintTable } from '@/modules/industry/store/useBlueprintTable';
import type { usePlanOwned } from '@/modules/industry/store/usePlanOwned';
import { usePlanStore } from '@/modules/industry/store/PlanStore';
import { clampMe, clampTe, type LibraryEntry } from '@/modules/industry/domain/plan/library';
import { keepOnBack } from '@/shared/back/pageMemory';

/**
 * 蓝图库与库存：ESI（多角色、增量授权、手动刷新）+ 手填 / 粘贴 / JSON。
 * 没有授权也能用：把蓝图和库存手填进来，计划同样按真实 ME / TE 和库存计算。
 */
const props = defineProps<{
  owned: ReturnType<typeof usePlanOwned>;
  nameOf: (typeID: number) => string;
  /** 库存抵扣当前计划省下的钱（按材料价）；没有价格时为 undefined */
  stockValue?: number;
  stockItems: number;
}>();
const i18n = useI18n();
const store = usePlanStore();
const { map: blueprintMap } = useBlueprintTable();
const REDIRECT = '/industry/plan';

const now = ref(Date.now());
const timer = setInterval(() => (now.value = Date.now()), 30_000);
onBeforeUnmount(() => clearInterval(timer));
const waitSeconds = (kind: 'blueprints' | 'assets') => {
  void now.value;
  return Math.ceil(props.owned.waitMs(kind) / 1000);
};
const updated = (kind: 'blueprints' | 'assets') => {
  const at = props.owned.updatedAt(kind);
  return at ? new Date(at).toLocaleString(i18n.locale.value) : undefined;
};

// ---- 角色 ----
const characterOptions = computed(() => props.owned.accounts.value.map((entry) => ({ value: entry.id, label: entry.name })));
const selected = computed(() => props.owned.selectedIds.value);
const needsLogin = computed(() => props.owned.accounts.value.length === 0);

// ---- 手填一张蓝图 ----
const pending = ref<number | null>(null);
const form = ref({ me: 10, te: 20, original: true, runs: 1 });
const pickable = (row: SdeSearchRow) => !!blueprintMap.value.get(row[0])?.activities.manufacturing;
const addOne = () => {
  if (!pending.value) return;
  store.upsertBlueprints([
    {
      blueprintTypeID: pending.value,
      me: clampMe(form.value.me),
      te: clampTe(form.value.te),
      original: form.value.original,
      runs: Math.max(1, Math.round(form.value.runs) || 1),
    },
  ]);
  pending.value = null;
};

// ---- 粘贴 / JSON ----
const importText = ref('');
const importMessage = ref<{ ok: string; skipped: number; unknown: string[] }>();
const importBusy = ref(false);
const run = async (task: () => Promise<{ added: number; skipped: number; unknown: string[] | number }>) => {
  importBusy.value = true;
  try {
    const result = await task();
    importMessage.value = {
      ok: i18n.t('plan.lib.imported', { n: result.added }),
      skipped: result.skipped,
      unknown: Array.isArray(result.unknown) ? result.unknown : Array.from({ length: result.unknown }, () => '?'),
    };
  } catch {
    importMessage.value = { ok: i18n.t('plan.lib.importFailed'), skipped: 0, unknown: [] };
  } finally {
    importBusy.value = false;
  }
};
const importPaste = () => run(() => props.owned.importBlueprintPaste(importText.value));
const importJson = () => run(() => props.owned.importLibraryJson(importText.value));
const exportJson = async () => {
  await copyText(props.owned.exportLibraryJson());
};

// ---- 蓝图表 ----
const filter = ref('');
keepOnBack('plan.libraryFilter', filter);
const LIMIT = 200;
const entries = computed(() => {
  const text = filter.value.trim().toLowerCase();
  return [...props.owned.library.value.values()]
    .filter((entry) => !text || props.nameOf(entry.blueprintTypeID).toLowerCase().includes(text))
    .sort((a, b) => props.nameOf(a.blueprintTypeID).localeCompare(props.nameOf(b.blueprintTypeID)));
});
const ICONS = { esi: '◉', manual: '✎' } as const;
const runsText = (entry: LibraryEntry) => (entry.original ? '∞' : entry.ownedRuns.toLocaleString(i18n.locale.value));

// ---- 库存 ----
const stockText = ref('');
const stockMessage = ref<{ ok: string; skipped: number; unknown: string[] }>();
const importStock = async (add: boolean) => {
  importBusy.value = true;
  try {
    const result = await props.owned.importStockPaste(stockText.value, add);
    stockMessage.value = { ok: i18n.t('plan.lib.stockImported', { n: result.added }), skipped: result.skipped, unknown: result.unknown };
    stockText.value = '';
  } finally {
    importBusy.value = false;
  }
};
const pastedRows = computed(() =>
  Object.entries(store.state.stock.pasted)
    .map(([id, quantity]) => ({ typeID: Number(id), quantity }))
    .sort((a, b) => props.nameOf(a.typeID).localeCompare(props.nameOf(b.typeID))),
);
const locationOptions = computed(() =>
  props.owned.locationOptions.value.map((option) => ({
    value: option.id,
    label: `${option.name ?? i18n.t(option.structure ? 'plan.lib.structure' : 'plan.lib.station', { id: option.id })} · ${option.count}`,
  })),
);

const errorText = (kind: 'blueprints' | 'assets') => {
  const error = props.owned.errorOf(kind);
  // 登录失效和缺权限由授权提示说明
  if (!error || isAuthError(error.kind)) return undefined;
  return error.kind === 'rateLimited'
    ? i18n.t('character.errors.rateLimited', { seconds: error.seconds ?? 60 })
    : i18n.t(`character.errors.${error.kind}`);
};
</script>

<template>
  <div class="bp-body plan-lib">
    <!-- 角色 -->
    <section class="bp-card">
      <h3>{{ i18n.t('plan.lib.charactersTitle') }}</h3>
      <AuthHint v-if="needsLogin" :label="i18n.t('industry.auth.libraryLabel')" :scopes="[SCOPE_BLUEPRINTS, SCOPE_ASSETS]" :reason="i18n.t('industry.auth.library')" :redirect="REDIRECT" />
      <template v-else>
        <n-select
          :value="selected"
          :options="characterOptions"
          multiple
          size="small"
          style="max-width: 420px"
          :placeholder="i18n.t('plan.lib.charactersPlaceholder')"
          @update:value="(v: number[]) => store.setOwnedCharacters(v)"
        />
        <p class="bp-note">{{ i18n.t('plan.lib.charactersNote') }}</p>
      </template>
    </section>

    <!-- 蓝图库 -->
    <section class="bp-card">
      <h3>{{ i18n.t('plan.lib.title') }}<HelpHint :label="$t('help.about')">{{ i18n.t('plan.lib.note') }}</HelpHint></h3>

      <div v-if="!needsLogin" class="bp-row plan-lib-esi">
        <n-switch :value="store.state.library.useEsi" size="small" @update:value="(v: boolean) => store.setLibraryEsi(v)" />
        <span>{{ i18n.t('plan.lib.useEsi') }}</span>
        <template v-if="store.state.library.useEsi">
          <template v-if="owned.scopedIds('blueprints').length">
            <n-button size="small" type="primary" :loading="owned.busy.value.blueprints" :disabled="waitSeconds('blueprints') > 0" @click="owned.refresh('blueprints')">
              {{ waitSeconds('blueprints') > 0 ? i18n.t('pi.colonies.wait', { seconds: waitSeconds('blueprints') }) : i18n.t('plan.lib.refresh') }}
            </n-button>
            <span class="bp-note">{{ updated('blueprints') ? i18n.t('character.updated', { time: updated('blueprints') }) : i18n.t('character.never') }}</span>
          </template>
          <AuthHint
            v-for="row in owned.authNeeds('blueprints')"
            :key="row.characterId"
            v-bind="row"
            :reason="i18n.t('industry.auth.library')"
            :redirect="REDIRECT"
          />
        </template>
      </div>
      <p v-if="errorText('blueprints')" class="bp-note bp-warn" role="alert">{{ errorText('blueprints') }}</p>

      <div class="bp-row">
        <label class="bp-field plan-lib-picker">
          <span>{{ i18n.t('plan.lib.blueprint') }}</span>
          <TypePicker :value="pending" :placeholder="i18n.t('plan.lib.pick')" :filter="pickable" :limit="400" @select="(row: SdeSearchRow) => (pending = row[0])" />
        </label>
        <label class="bp-field">
          <span>ME</span>
          <n-input-number v-model:value="form.me" :min="0" :max="10" :precision="0" size="small" style="width: 84px" />
        </label>
        <label class="bp-field">
          <span>TE</span>
          <n-input-number v-model:value="form.te" :min="0" :max="20" :step="2" :precision="0" size="small" style="width: 84px" />
        </label>
        <label class="bp-field">
          <span>{{ i18n.t('blueprint.owned.kind') }}</span>
          <n-select
            :value="form.original ? 'bpo' : 'bpc'"
            :options="[{ value: 'bpo', label: i18n.t('blueprint.owned.bpo') }, { value: 'bpc', label: i18n.t('blueprint.owned.bpc') }]"
            size="small"
            style="width: 90px"
            @update:value="(v: string) => (form.original = v === 'bpo')"
          />
        </label>
        <label v-if="!form.original" class="bp-field">
          <span>{{ i18n.t('blueprint.owned.runs') }}</span>
          <n-input-number v-model:value="form.runs" :min="1" :precision="0" size="small" style="width: 100px" />
        </label>
        <n-button size="small" type="primary" :disabled="!pending" @click="addOne">{{ i18n.t('plan.lib.add') }}</n-button>
      </div>

      <details class="plan-lib-import">
        <summary>{{ i18n.t('plan.lib.importTitle') }}</summary>
        <n-input v-model:value="importText" type="textarea" :rows="4" :placeholder="i18n.t('plan.lib.importHint')" />
        <div class="bp-row">
          <n-button size="small" :loading="importBusy" :disabled="!importText.trim()" @click="importPaste">{{ i18n.t('plan.lib.importPaste') }}</n-button>
          <n-button size="small" :loading="importBusy" :disabled="!importText.trim()" @click="importJson">{{ i18n.t('plan.lib.importJson') }}</n-button>
          <n-button size="small" quaternary :disabled="!store.state.library.manual.length" @click="exportJson">{{ i18n.t('plan.lib.export') }}</n-button>
          <n-button size="small" quaternary :disabled="!store.state.library.manual.length" @click="store.clearBlueprints()">{{ i18n.t('plan.lib.clearManual') }}</n-button>
        </div>
        <p v-if="importMessage" class="bp-note" role="status">
          {{ importMessage.ok }}
          <template v-if="importMessage.skipped"> · {{ i18n.t('plan.lib.skipped', { n: importMessage.skipped }) }}</template>
          <template v-if="importMessage.unknown.length"> · {{ i18n.t('plan.lib.unknown', { names: importMessage.unknown.slice(0, 5).join(', ') }) }}</template>
        </p>
      </details>

      <div class="bp-row">
        <n-input v-model:value="filter" size="small" clearable :placeholder="i18n.t('blueprint.owned.filter')" style="max-width: 240px" />
        <span class="bp-note">{{ i18n.t('plan.lib.count', { n: entries.length }) }}</span>
      </div>
      <p v-if="entries.length === 0" class="bp-note">{{ i18n.t('plan.lib.empty') }}</p>
      <div v-else class="bp-table-wrap">
        <table class="bp-table">
          <thead>
            <tr>
              <th>{{ i18n.t('plan.lib.blueprint') }}</th>
              <th>{{ i18n.t('blueprint.owned.kind') }}</th>
              <th class="num">ME</th>
              <th class="num">TE</th>
              <th class="num">{{ i18n.t('blueprint.owned.runs') }}</th>
              <th>{{ i18n.t('plan.lib.source') }}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            <tr v-for="entry in entries.slice(0, LIMIT)" :key="entry.blueprintTypeID">
              <td><TypeLabel :type-id="entry.blueprintTypeID" :name="nameOf(entry.blueprintTypeID)" :variation="entry.original ? 'bp' : 'bpc'" /></td>
              <td>{{ entry.original ? i18n.t('blueprint.owned.bpo') : i18n.t('blueprint.owned.bpc') }}</td>
              <td class="num">{{ entry.me }}</td>
              <td class="num">{{ entry.te }}</td>
              <td class="num">{{ runsText(entry) }}</td>
              <td>
                <span :title="i18n.t(`plan.lib.sourceTip.${entry.source}`)">{{ ICONS[entry.source] }} {{ i18n.t(`plan.tree.src.${entry.source}`) }}</span>
              </td>
              <td>
                <n-button v-if="entry.source === 'manual'" size="tiny" quaternary :aria-label="i18n.t('plan.add.remove')" @click="store.removeBlueprint(entry.blueprintTypeID)">✕</n-button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p v-if="entries.length > LIMIT" class="bp-note">{{ i18n.t('blueprint.owned.more', { count: entries.length - LIMIT }) }}</p>
    </section>

    <!-- 库存 -->
    <section class="bp-card">
      <h3>{{ i18n.t('plan.lib.stockTitle') }}<HelpHint :label="$t('help.about')">{{ i18n.t('plan.lib.stockNote') }}</HelpHint></h3>
      <div class="bp-row">
        <n-switch :value="store.state.stock.enabled" size="small" @update:value="(v: boolean) => store.setStockEnabled(v)" />
        <span>{{ i18n.t('plan.lib.stockEnable') }}</span>
        <span v-if="store.state.stock.enabled" class="bp-note">
          {{ i18n.t('plan.lib.stockEffect', { n: stockItems }) }}
          <template v-if="stockValue !== undefined"> · <PriceText inline :value="stockValue" /></template>
        </span>
      </div>

      <template v-if="store.state.stock.enabled">
        <div v-if="!needsLogin" class="bp-row plan-lib-esi">
          <n-switch :value="store.state.stock.useEsi" size="small" @update:value="(v: boolean) => store.setStockEsi(v)" />
          <span>{{ i18n.t('plan.lib.stockEsi') }}</span>
          <template v-if="store.state.stock.useEsi">
            <template v-if="owned.scopedIds('assets').length">
              <n-button size="small" type="primary" :loading="owned.busy.value.assets" :disabled="waitSeconds('assets') > 0" @click="owned.refresh('assets')">
                {{ waitSeconds('assets') > 0 ? i18n.t('pi.colonies.wait', { seconds: waitSeconds('assets') }) : i18n.t('plan.lib.refresh') }}
              </n-button>
              <span class="bp-note">{{ updated('assets') ? i18n.t('character.updated', { time: updated('assets') }) : i18n.t('character.never') }}</span>
            </template>
            <AuthHint
              v-for="row in owned.authNeeds('assets')"
              :key="row.characterId"
              v-bind="row"
              :reason="i18n.t('industry.auth.library')"
              :redirect="REDIRECT"
            />
          </template>
        </div>
        <p v-if="errorText('assets')" class="bp-note bp-warn" role="alert">{{ errorText('assets') }}</p>
        <label v-if="store.state.stock.useEsi && locationOptions.length" class="bp-field" style="max-width: 560px">
          <span>{{ i18n.t('plan.lib.locations') }}</span>
          <n-select
            :value="store.state.stock.locationIds"
            :options="locationOptions"
            multiple
            clearable
            filterable
            :filter="filterByName"
            max-tag-count="responsive"
            size="small"
            :placeholder="i18n.t('plan.lib.locationsAll')"
            @update:value="(v: number[]) => store.setStockLocations(v)"
          />
        </label>

        <details class="plan-lib-import" open>
          <summary>{{ i18n.t('plan.lib.stockPasteTitle') }}</summary>
          <n-input v-model:value="stockText" type="textarea" :rows="4" :placeholder="i18n.t('plan.lib.stockPasteHint')" />
          <div class="bp-row">
            <n-button size="small" :loading="importBusy" :disabled="!stockText.trim()" @click="importStock(true)">{{ i18n.t('plan.lib.stockAdd') }}</n-button>
            <n-button size="small" :loading="importBusy" :disabled="!stockText.trim()" @click="importStock(false)">{{ i18n.t('plan.lib.stockReplace') }}</n-button>
            <n-button size="small" quaternary :disabled="!pastedRows.length" @click="store.setPastedStock({})">{{ i18n.t('plan.lib.stockClear') }}</n-button>
          </div>
          <p v-if="stockMessage" class="bp-note" role="status">
            {{ stockMessage.ok }}
            <template v-if="stockMessage.skipped"> · {{ i18n.t('plan.lib.skipped', { n: stockMessage.skipped }) }}</template>
            <template v-if="stockMessage.unknown.length"> · {{ i18n.t('plan.lib.unknown', { names: stockMessage.unknown.slice(0, 5).join(', ') }) }}</template>
          </p>
        </details>
        <ul v-if="pastedRows.length" class="plan-lib-stock">
          <li v-for="row in pastedRows.slice(0, LIMIT)" :key="row.typeID">
            <TypeLabel :type-id="row.typeID" :name="nameOf(row.typeID)" :icon="false" />
            <n-input-number :value="row.quantity" :min="0" :precision="0" size="tiny" style="width: 120px" @update:value="(v: number | null) => store.setPastedStockItem(row.typeID, v ?? 0)" />
          </li>
        </ul>
      </template>
    </section>
  </div>
</template>

<style scoped>
.plan-lib {
  max-width: 980px;
}
.plan-lib-picker {
  flex: 1 1 260px;
  max-width: 380px;
}
.plan-lib-esi {
  align-items: center;
}
.plan-lib-import summary {
  cursor: pointer;
  font-size: var(--t-sm);
  color: var(--muted);
  margin-bottom: var(--s2);
}
.plan-lib-import {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
}
.plan-lib-stock {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
  gap: var(--s1) var(--s4);
  margin: 0;
  padding: 0;
  list-style: none;
}
.plan-lib-stock li {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--s2);
}
</style>
