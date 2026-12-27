<script setup lang="ts">
/**
 * 生产地点：选一次，所有工业活动共用（反应单独选）。材料从这里的机库和货柜算，
 * 星系、建筑加成和成本指数也跟着它；官方接口不提供的改装件和设施税在小窗里手填，按角色和地点记住。
 */
import { computed, ref, toRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { getSystemRow, searchSystems, systemRowName, type SdeSystemSearchRow } from '@/core/industry';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import AuthHint from '@/shared/auth/AuthHint.vue';
import { useTypeNames } from '@/shared/type/useTypeNames';
import {
  CUSTOM_STRUCTURES,
  DEFAULT_TAX_PERCENT,
  isPlayerSite,
  siteKey,
  type ProductionSite,
  type SiteFamily,
  type StockScope,
} from '@/modules/industry/domain/site';
import { useSiteStore } from '@/modules/industry/store/SiteStore';
import { useSiteOptions } from '@/modules/industry/store/useSiteOptions';
import SiteManualDialog from './SiteManualDialog.vue';
import '@/modules/industry/ui/blueprint/blueprint.css';

const props = defineProps<{ family: SiteFamily }>();
const i18n = useI18n();
const lang = computed(() => useLanguageStore().getNameLang());
const { nameOf } = useTypeNames();
const store = useSiteStore();
const options = useSiteOptions(toRef(props, 'family'));
const { authScopes, needAssets, hidden, failed, reading } = options;

const site = computed(() => store.siteOf(props.family));
const manual = computed(() => store.manualOf(site.value));
const player = computed(() => isPlayerSite(site.value));
const custom = computed(() => site.value.id === undefined);

// ---- 地点列表 ----
const CUSTOM = 'custom';
const labelOf = (entry: ProductionSite) => entry.name ?? String(entry.id);
const known = computed(() => {
  const map = new Map<string, ProductionSite>();
  for (const entry of [...options.mine.value, ...options.found.value]) map.set(siteKey(entry), entry);
  if (!custom.value) map.set(siteKey(site.value), site.value);
  return map;
});
const toOption = (entry: ProductionSite) => ({ value: siteKey(entry), label: labelOf(entry) });
const query = ref('');
const siteOptions = computed(() => {
  const text = query.value.trim().toLowerCase();
  const mine = options.mine.value.filter((entry) => !text || labelOf(entry).toLowerCase().includes(text));
  const mineKeys = new Set(mine.map(siteKey));
  const found = text ? options.found.value.filter((entry) => !mineKeys.has(siteKey(entry))) : [];
  const listed = new Set([...mine, ...found].map(siteKey));
  return [
    { value: CUSTOM, label: i18n.t('industry.site.custom') },
    ...(!custom.value && !text && !listed.has(siteKey(site.value)) ? [toOption(site.value)] : []),
    ...(mine.length ? [{ type: 'group' as const, key: 'mine', label: i18n.t('industry.site.owned'), children: mine.map(toOption) }] : []),
    ...(found.length ? [{ type: 'group' as const, key: 'found', label: i18n.t('industry.site.found'), children: found.map(toOption) }] : []),
  ];
});
let timer: ReturnType<typeof setTimeout> | undefined;
const onSearch = (text: string) => {
  query.value = text;
  clearTimeout(timer);
  timer = setTimeout(() => void options.search(text), 250);
};

const dialog = ref(false);
const choose = (next: ProductionSite) => {
  store.select(props.family, next);
  // 能装改装件的建筑读不到改装件和税：没填过就直接打开小窗
  if (isPlayerSite(next) && store.manualOf(next).rigs === undefined && store.manualOf(next).taxPercent === undefined) dialog.value = true;
};
const onSite = (key: string) => {
  if (key === CUSTOM) {
    if (!custom.value) store.select(props.family, { systemId: site.value.systemId, typeId: player.value ? site.value.typeId : undefined });
    return;
  }
  const next = known.value.get(key);
  if (next) choose(next);
};

// ---- 自己指定星系和建筑 ----
const NPC = 0;
const structureOptions = computed(() => [
  ...(props.family === 'engineering' ? [{ value: NPC, label: i18n.t('industry.facilityNpc') }] : []),
  ...CUSTOM_STRUCTURES[props.family].map((typeId) => ({ value: typeId, label: nameOf(typeId) })),
]);
const systemRows = ref<SdeSystemSearchRow[]>([]);
const currentSystem = ref<SdeSystemSearchRow>();
watch(
  () => site.value.systemId,
  async (id) => {
    const row = await getSystemRow(id).catch(() => undefined);
    if (id === site.value.systemId) currentSystem.value = row;
  },
  { immediate: true },
);
const systemOptions = computed(() =>
  [...(currentSystem.value ? [currentSystem.value] : []), ...systemRows.value.filter((row) => row[0] !== currentSystem.value?.[0])].map((row) => ({
    value: row[0],
    label: `${systemRowName(row, lang.value)} (${row[4].toFixed(2)})`,
  })),
);
let systemTimer: ReturnType<typeof setTimeout> | undefined;
const onSystemSearch = (text: string) => {
  clearTimeout(systemTimer);
  systemTimer = setTimeout(async () => {
    if (text.trim()) systemRows.value = await searchSystems(text.trim()).catch(() => []);
  }, 200);
};
const setCustom = (patch: Partial<ProductionSite>) => choose({ systemId: site.value.systemId, typeId: site.value.typeId, ...patch });

// ---- 说明 ----
const taxText = computed(() => {
  if (!player.value) return i18n.t('industry.site.npcTax', { tax: DEFAULT_TAX_PERCENT });
  return manual.value.taxPercent === undefined
    ? i18n.t('industry.site.taxUnset', { tax: DEFAULT_TAX_PERCENT })
    : i18n.t('industry.site.taxManual', { tax: manual.value.taxPercent });
});
const rigsText = computed(() => {
  const rigs = manual.value.rigs;
  if (rigs === undefined) return i18n.t('industry.site.rigsUnset');
  return i18n.t('industry.site.rigsManual', { rigs: rigs.length ? rigs.map(nameOf).join(' · ') : i18n.t('industry.site.none') });
});
const scopeValue = computed<StockScope>(() => (custom.value ? 'all' : store.owner.stockScope));
</script>

<template>
  <div class="site-card">
    <h3>{{ i18n.t(family === 'reaction' ? 'industry.site.titleReaction' : 'industry.site.title') }}</h3>
    <div class="site-row">
      <n-select
        class="site-select"
        :value="custom ? CUSTOM : siteKey(site)"
        :options="siteOptions"
        :loading="options.loading.value || options.searching.value"
        :placeholder="i18n.t('industry.site.placeholder')"
        :aria-label="i18n.t('industry.site.title')"
        filterable
        remote
        @search="onSearch"
        @update:show="(open: boolean) => !open && (query = '')"
        @update:value="onSite"
      />
      <n-button v-if="player" @click="dialog = true">{{ i18n.t('industry.site.edit') }}</n-button>
    </div>
    <div v-if="custom" class="site-row">
      <n-select
        class="site-half"
        :value="site.systemId"
        :options="systemOptions"
        :placeholder="i18n.t('blueprint.setup.systemPlaceholder')"
        :aria-label="i18n.t('blueprint.setup.system')"
        filterable
        remote
        @search="onSystemSearch"
        @update:value="(systemId: number) => setCustom({ systemId })"
      />
      <n-select
        class="site-half"
        :value="site.typeId ?? NPC"
        :options="structureOptions"
        :aria-label="i18n.t('blueprint.setup.structure')"
        @update:value="(typeId: number) => setCustom({ typeId: typeId || undefined })"
      />
    </div>

    <AuthHint v-if="authScopes" :label="i18n.t('industry.auth.siteLabel')" :scopes="authScopes" :reason="i18n.t('industry.auth.site')" />
    <p v-else-if="needAssets" class="bp-note">
      {{ i18n.t('industry.site.needAssets') }}
      <n-button size="tiny" :loading="reading" @click="options.readAssets()">{{ i18n.t('character.refresh') }}</n-button>
    </p>
    <p v-if="hidden > 0" class="bp-note">{{ i18n.t('industry.site.hidden', { n: hidden }) }}</p>
    <p v-if="failed" class="bp-note bp-warn" role="alert">{{ i18n.t('industry.site.failed') }}</p>
    <p v-if="family === 'reaction'" class="bp-note">{{ i18n.t('industry.site.reactionNote') }}</p>

    <ul class="bp-list">
      <li>{{ i18n.t('blueprint.setup.tax') }}：{{ taxText }}</li>
      <li v-if="player">{{ i18n.t('industry.site.rigs') }}：{{ rigsText }}</li>
    </ul>

    <div class="site-row">
      <span>{{ i18n.t('industry.site.stock') }}</span>
      <n-radio-group :value="scopeValue" size="small" @update:value="(value: StockScope) => store.setStockScope(value)">
        <n-radio-button value="site" :disabled="custom">{{ i18n.t('industry.site.stockSite') }}</n-radio-button>
        <n-radio-button value="all">{{ i18n.t('industry.site.stockAll') }}</n-radio-button>
      </n-radio-group>
    </div>
    <p class="bp-note">{{ i18n.t(custom ? 'industry.site.stockCustom' : 'industry.site.stockNote') }}</p>
    <slot />

    <SiteManualDialog v-model:show="dialog" :site="site" :name="custom ? nameOf(site.typeId ?? 0) : labelOf(site)" />
  </div>
</template>

<style scoped>
.site-card {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
}

.site-card h3 {
  margin: 0;
}

.site-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s2);
}

.site-select {
  flex: 1 1 320px;
  max-width: 560px;
}

.site-half {
  flex: 1 1 200px;
  max-width: 276px;
}
</style>
