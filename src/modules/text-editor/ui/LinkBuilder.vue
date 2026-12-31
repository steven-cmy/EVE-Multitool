<template>
  <form class="builder" @submit.prevent="insert">
    <label class="field"
      >{{ $t('textEditor.links.type')
      }}<n-select :value="kind" size="small" :options="kindOptions" @update:value="setKind"
    /></label>

    <TypePicker
      v-if="kind === 'item'"
      :value="typeID"
      :placeholder="$t('textEditor.links.search')"
      @update:value="(id) => ((typeID = id), id === null && (target = undefined))"
      @select="pickType"
    />
    <n-select
      v-else-if="kind === 'system' || kind === 'station'"
      :key="kind"
      :value="placeID"
      :options="places"
      :loading="busy"
      :placeholder="$t('textEditor.links.search')"
      filterable
      remote
      clearable
      @search="searchPlaces"
      @update:value="pickPlace"
    />
    <template v-else-if="kind === 'entity' || kind === 'killReport'">
      <div class="ask">
        <n-input
          v-model:value="input"
          size="small"
          :placeholder="$t(`textEditor.links.input.${kind}`)"
          :input-props="{ 'aria-label': $t(`textEditor.links.input.${kind}`) }"
          @keydown.enter.prevent="look"
        />
        <n-button size="small" :loading="busy" :disabled="!input.trim()" @click="look">{{
          $t('textEditor.links.look')
        }}</n-button>
      </div>
      <div v-if="entities.length > 1" class="ask" role="group">
        <n-button
          v-for="item in entities"
          :key="item.href"
          size="small"
          :type="target?.href === item.href ? 'primary' : undefined"
          @click="target = item"
          >{{ $t(`textEditor.links.entity.${item.kind}`, { name: item.text }) }}</n-button
        >
      </div>
    </template>
    <template v-else-if="kind === 'fitting'">
      <n-select
        v-if="fits.length"
        :value="fitID"
        size="small"
        filterable
        :options="fitOptions"
        :placeholder="$t('textEditor.links.fitSaved')"
        @update:value="pickFit"
      />
      <n-input
        v-model:value="input"
        type="textarea"
        size="small"
        :rows="4"
        :placeholder="$t('textEditor.links.input.fitting')"
        :input-props="{ 'aria-label': $t('textEditor.links.input.fitting') }"
      />
      <n-button
        size="small"
        class="start"
        :loading="busy"
        :disabled="!input.trim()"
        @click="readFit"
        >{{ $t('textEditor.links.read') }}</n-button
      >
      <p class="fine">{{ $t('textEditor.links.fitNote') }}</p>
    </template>
    <template v-else>
      <n-input
        v-model:value="input"
        size="small"
        :placeholder="$t(`textEditor.links.input.${kind}`)"
        :input-props="{ 'aria-label': $t(`textEditor.links.input.${kind}`) }"
        :status="input.trim() && !target ? 'error' : undefined"
        @update:value="readNumber"
      />
      <template v-if="isManualKind(kind)">
        <p class="fine">{{ $t(`textEditor.links.shape.${kind}`) }}</p>
        <p class="fine">{{ $t('textEditor.links.checkInGame') }}</p>
      </template>
    </template>
    <p v-if="problem" class="problem" role="alert">{{ problem }}</p>

    <template v-if="target">
      <p v-if="selected.includes('\n')" class="fine">{{ $t('textEditor.links.onLines') }}</p>
      <label v-else class="field"
        >{{ $t('eveText.linkText') }}<n-input v-model:value="text" size="small"
      /></label>
      <code>{{ target.href }}</code>
    </template>
    <n-button
      class="start"
      size="small"
      type="primary"
      attr-type="submit"
      :disabled="!target || !text.trim()"
      >{{ $t('textEditor.links.insert') }}</n-button
    >
  </form>
</template>

<script lang="ts">
export const BUILD_KINDS = [
  'item',
  'system',
  'station',
  'entity',
  'fitting',
  'killReport',
  'warReport',
  'joinChannel',
  'overviewPreset',
  'sharedSetting',
] as const;
export type BuildKind = (typeof BUILD_KINDS)[number];
</script>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef } from 'vue';
import { useI18n } from 'vue-i18n';
import { searchRowName, type SdeSearchRow } from '@/core/sde';
import { searchSystems, systemRowName } from '@/core/sde/industry';
import { searchStations, stationName } from '@/core/sde/npcNames';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import { loadFitLink, type FitForLink, type SavedFit } from '@/modules/fitting';
import type { EveLink } from '@/shared/eve-text/links';
import TypePicker from '@/shared/type/TypePicker.vue';
import {
  fittingAddress,
  isManualKind,
  readManual,
  readWar,
  systemAddress,
  typeAddress,
  warAddress,
} from '../domain/addresses';
import {
  findEntities,
  killLink,
  shipName,
  stationLink,
  type FoundEntity,
} from '../domain/findTarget';

/** 选好或填好目标，生成一条链接 */
const props = defineProps<{ kind: BuildKind; selected: string }>();
const emit = defineEmits<{ 'update:kind': [kind: BuildKind]; insert: [link: EveLink] }>();

const { t } = useI18n();
const language = useLanguageStore();
const lang = computed(() => language.getNameLang());
const kindOptions = computed(() =>
  BUILD_KINDS.map((value) => ({ value, label: t(`textEditor.links.kind.${value}`) })),
);

/** 要链接到什么，`text` 是官方名称 */
const target = shallowRef<EveLink>();
/** 用户改过的名字；没改过时用选中的字，没有选中就用官方名称 */
const typed = ref<string>();
const text = computed({
  get: () => typed.value ?? (props.selected || target.value?.text || ''),
  set: (value) => (typed.value = value),
});
const input = ref('');
const problem = ref('');
const busy = ref(false);

function insert() {
  if (target.value && text.value.trim()) emit('insert', { href: target.value.href, text: text.value });
}

/** 只认最后一次查询的结果；换了类型也作废 */
let turn = 0;
async function run(work: (isCurrent: () => boolean) => Promise<void>) {
  const mine = ++turn;
  const isCurrent = () => mine === turn;
  problem.value = '';
  busy.value = true;
  try {
    await work(isCurrent);
  } catch (error) {
    console.warn('Link lookup failed:', (error as Error)?.message);
    if (isCurrent()) problem.value = t('textEditor.links.failed');
  } finally {
    if (isCurrent()) busy.value = false;
  }
}
function setKind(next: BuildKind) {
  turn++;
  clearTimeout(timer);
  busy.value = false;
  target.value = undefined;
  typed.value = undefined;
  input.value = '';
  problem.value = '';
  typeID.value = null;
  placeID.value = null;
  places.value = [];
  entities.value = [];
  fitID.value = null;
  emit('update:kind', next);
  if (next === 'fitting') void loadFits();
}

// ---------- 物品、星系、空间站 ----------

const typeID = ref<number | null>(null);
function pickType(row: SdeSearchRow) {
  target.value = { href: typeAddress(row[0]), text: searchRowName(row, lang.value) };
}

const placeID = ref<number | null>(null);
const places = shallowRef<{ value: number; label: string }[]>([]);
let timer: ReturnType<typeof setTimeout> | undefined;
onBeforeUnmount(() => clearTimeout(timer));
function searchPlaces(query: string) {
  clearTimeout(timer);
  if (!query.trim()) return;
  timer = setTimeout(
    () =>
      void run(async (isCurrent) => {
        const found =
          props.kind === 'system'
            ? (await searchSystems(query)).map((row) => ({
                value: row[0],
                label: systemRowName(row, lang.value),
              }))
            : (await searchStations(query)).map((id) => ({
                value: id,
                label: stationName(id, lang.value) ?? String(id),
              }));
        if (isCurrent()) places.value = found;
      }),
    200,
  );
}
function pickPlace(id: number | null) {
  placeID.value = id;
  target.value = undefined;
  const place = places.value.find(({ value }) => value === id);
  if (!place) return;
  if (props.kind === 'system') {
    target.value = { href: systemAddress(place.value), text: place.label };
    return;
  }
  void run(async (isCurrent) => {
    const link = await stationLink(place.value, place.label);
    if (!isCurrent()) return;
    target.value = link;
    if (!link) problem.value = t('textEditor.links.failed');
  });
}

// ---------- 角色、军团、联盟和击毁报告 ----------

const entities = shallowRef<FoundEntity[]>([]);
function look() {
  if (!input.value.trim()) return;
  target.value = undefined;
  entities.value = [];
  void run(async (isCurrent) => {
    if (props.kind === 'killReport') {
      const link = await killLink(input.value, lang.value);
      if (!isCurrent()) return;
      target.value = link;
      if (!link) problem.value = t('textEditor.links.killNone');
      return;
    }
    const found = await findEntities(input.value, lang.value);
    if (!isCurrent()) return;
    entities.value = found;
    target.value = found[0];
    if (!found.length) problem.value = t('textEditor.links.entityNone');
  });
}

// ---------- 装配 ----------

const fits = shallowRef<SavedFit[]>([]);
const fitID = ref<string | null>(null);
const fitOptions = computed(() => fits.value.map(({ id, name }) => ({ value: id, label: name })));
async function loadFits() {
  await run(async () => {
    fits.value = (await loadFitLink()).savedFits();
  });
}
if (props.kind === 'fitting') void loadFits();

async function takeFit(found: Pick<FitForLink, 'dna' | 'ship' | 'name'>): Promise<EveLink> {
  const name = found.name ?? (await shipName(found.ship, lang.value).catch(() => ''));
  return { href: fittingAddress(found.dna), text: name || String(found.ship) };
}
function pickFit(id: string) {
  fitID.value = id;
  target.value = undefined;
  const saved = fits.value.find((fit) => fit.id === id);
  if (!saved) return;
  void run(async (isCurrent) => {
    const { linkFit } = await loadFitLink();
    const link = await takeFit({ ...(await linkFit(saved.fit)), name: saved.name });
    if (isCurrent()) target.value = link;
  });
}
function readFit() {
  fitID.value = null;
  target.value = undefined;
  void run(async (isCurrent) => {
    const { readFitText } = await loadFitLink();
    const found = await readFitText(input.value).catch((error: unknown) => {
      console.warn('Fitting text not readable:', (error as Error)?.message);
      return undefined;
    });
    const link = found && (await takeFit(found));
    if (!isCurrent()) return;
    target.value = link;
    if (!found) problem.value = t('textEditor.links.fitBad');
    else if (found.skipped.length) {
      problem.value = t('textEditor.links.fitSkipped', {
        names: found.skipped.join(t('textEditor.separator')),
      });
    }
  });
}

// ---------- 战争和自己填的编号 ----------

function readNumber(value: string) {
  const { kind } = props;
  if (isManualKind(kind)) {
    const href = readManual(kind, value);
    target.value = href ? { href, text: t(`textEditor.links.kind.${kind}`) } : undefined;
  } else {
    const id = readWar(value);
    target.value = id ? { href: warAddress(id), text: t('textEditor.links.warName', { id }) } : undefined;
  }
  problem.value = value.trim() && !target.value ? t('textEditor.links.badId') : '';
}
</script>

<style scoped>
.builder {
  display: grid;
  gap: var(--s4);
  min-width: 0;
  padding-top: var(--s4);
}
.field {
  display: grid;
  gap: var(--s2);
  color: var(--muted);
  font-size: var(--t-sm);
}
.ask {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s4);
}
.ask .n-input {
  flex: 1;
  min-width: 160px;
}
.start {
  justify-self: start;
}
.fine,
.problem {
  margin: 0;
  color: var(--muted);
  font-size: var(--t-sm);
}
.problem {
  color: var(--danger);
}
code {
  overflow-wrap: anywhere;
}
</style>
