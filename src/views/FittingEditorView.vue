<template>
  <section class="panel">
    <header class="panel-head">
      <span class="panel-kicker">{{ i18n.t('fitting.kicker') }}</span>
      <h1>{{ i18n.t('fitting.editor.title') }}</h1>
      <span class="spacer"></span>
      <RouterLink class="editor-link" :to="{ name: 'fitting' }">
        {{ i18n.t('fitting.editor.viewer') }}
      </RouterLink>
    </header>

    <div class="panel-body editor-body">
      <div v-if="engineStatus === 'loading'" class="editor-engine">
        <n-progress type="line" :percentage="engineProgress" :show-indicator="false" />
        <span>{{ i18n.t(`fitting.engine.${engineStage}`) }} 鈥?{{ engineProgress }}%</span>
      </div>
      <n-alert v-else-if="engineStatus === 'error'" type="warning" :title="i18n.t('fitting.engine.failed')">
        {{ engineError }}
        <n-button text size="small" @click="loadEngine">{{ i18n.t('fitting.retry') }}</n-button>
      </n-alert>

      <div class="editor-row">
        <n-input v-model:value="fitName" size="small" :placeholder="i18n.t('fitting.editor.name')" />
        <n-button size="small" type="primary" @click="saveFit">{{ i18n.t('fitting.editor.save') }}</n-button>
        <n-select
          :value="activeId"
          :options="savedOptions"
          size="small"
          :placeholder="i18n.t('fitting.editor.saved')"
          class="editor-saved"
          @update:value="loadSaved"
        />
        <n-button size="small" :disabled="!activeId" @click="removeSaved">
          {{ i18n.t('fitting.editor.delete') }}
        </n-button>
      </div>

      <label class="editor-ship">
        <span>{{ i18n.t('fitting.editor.ship') }}</span>
        <TypePicker class="editor-picker" :placeholder="i18n.t('fitting.editor.pickShip')" @select="selectShip" />
        <b>{{ shipLabel }}</b>
      </label>

      <div v-for="kind in racks" :key="kind" class="editor-rack">
        <h3>{{ i18n.t(`fitting.slots.${kind}`) }} <span class="editor-count">{{ slots[kind] }}</span></h3>
        <div v-for="index in slots[kind]" :key="`${kind}-${index}`" class="editor-slot">
          <span class="editor-slot-label">{{ index }}</span>
          <TypePicker
            class="editor-picker"
            :placeholder="i18n.t('fitting.editor.pickModule')"
            @select="(row: SdeSearchRow) => setModule(kind, index - 1, row)"
          />
          <span class="editor-name">{{ itemName(kind, index - 1) }}</span>
          <n-select
            v-if="itemAt(kind, index - 1)"
            :value="itemAt(kind, index - 1)?.state"
            :options="stateOptions"
            size="tiny"
            class="editor-state"
            @update:value="(value: string) => setState(kind, index - 1, value)"
          />
          <n-button v-if="itemAt(kind, index - 1)" size="tiny" @click="clearSlot(kind, index - 1)">
            脳
          </n-button>
        </div>
      </div>

      <div class="editor-section">
        <h3>{{ i18n.t('fitting.drones') }} <span class="editor-count">{{ drones.length }}</span></h3>
        <div v-for="drone in drones" :key="drone.key" class="editor-slot">
          <span class="editor-name">{{ typeName(drone.item.type_id) }}</span>
          <n-input-number
            :value="drone.item.quantity ?? 1"
            :min="1"
            :max="50"
            size="tiny"
            class="editor-state"
            @update:value="(value: number | null) => setDroneQuantity(drone.item, value ?? 1)"
          />
          <n-button size="tiny" @click="removeItem(drone.item)">脳</n-button>
        </div>
        <TypePicker class="editor-picker" :placeholder="i18n.t('fitting.editor.addDrone')" @select="addDrone" />
      </div>

      <div class="editor-section">
        <h3>{{ i18n.t('fitting.implants') }}</h3>
        <div v-for="index in 5" :key="`implant-${index}`" class="editor-slot">
          <span class="editor-slot-label">{{ index }}</span>
          <TypePicker class="editor-picker" :placeholder="i18n.t('fitting.editor.pickImplant')" @select="(row: SdeSearchRow) => setImplant(index - 1, row)" />
          <span class="editor-name">{{ itemNameByKind('implant', index - 1) }}</span>
          <n-button v-if="itemByKind('implant', index - 1)" size="tiny" @click="clearKind('implant', index - 1)">脳</n-button>
        </div>
      </div>

      <div class="editor-section">
        <h3>{{ i18n.t('fitting.boosters') }}</h3>
        <div v-for="index in 3" :key="`booster-${index}`" class="editor-slot">
          <span class="editor-slot-label">{{ index }}</span>
          <TypePicker class="editor-picker" :placeholder="i18n.t('fitting.editor.pickBooster')" @select="(row: SdeSearchRow) => setBooster(index - 1, row)" />
          <span class="editor-name">{{ itemNameByKind('booster', index - 1) }}</span>
          <n-button v-if="itemByKind('booster', index - 1)" size="tiny" @click="clearKind('booster', index - 1)">脳</n-button>
        </div>
      </div>

      <div class="editor-section">
        <h3>{{ i18n.t('fitting.cargo') }} <span class="editor-count">{{ cargo.length }}</span></h3>
        <div v-for="entry in cargo" :key="entry.key" class="editor-slot">
          <span class="editor-name">{{ typeName(entry.item.type_id) }}</span>
          <n-input-number
            :value="entry.item.quantity ?? 1"
            :min="1"
            size="tiny"
            class="editor-state"
            @update:value="(value: number | null) => setCargoQuantity(entry.item, value ?? 1)"
          />
          <n-button size="tiny" @click="removeItem(entry.item)">脳</n-button>
        </div>
        <TypePicker class="editor-picker" :placeholder="i18n.t('fitting.editor.addCargo')" @select="addCargo" />
      </div>

      <div v-if="stats" class="editor-resources">
        <span>CPU {{ format(stats.cpuUsed) }} / {{ format(stats.cpuOutput) }}</span>
        <span>PG {{ format(stats.powerUsed) }} / {{ format(stats.powerOutput) }}</span>
        <span>{{ i18n.t('fitting.rows.calibration') }} {{ format(stats.calibrationUsed) }} / {{ format(stats.calibration) }}</span>
      </div>

      <div v-if="violations.length > 0" class="editor-violations">
        <h3>{{ i18n.t('fitting.editor.violations') }}</h3>
        <div v-for="(violation, index) in violations" :key="index" class="editor-violation">
          {{ violationText(violation) }}
        </div>
      </div>

      <div class="editor-row">
        <n-button size="small" @click="copyEft">{{ i18n.t('fitting.editor.export') }}</n-button>
        <span v-if="exported" class="editor-hint">{{ i18n.t('fitting.editor.exported') }}</span>
        <span v-if="error" class="editor-hint editor-error">{{ error }}</span>
      </div>

      <div class="editor-import">
        <div class="editor-row">
          <n-select v-model:value="importFormat" :options="importFormatOptions" size="small" class="editor-format" />
          <n-button size="small" @click="importFit">{{ i18n.t('fitting.editor.import') }}</n-button>
        </div>
        <n-input v-model:value="importText" type="textarea" :rows="4" :placeholder="importPlaceholder" />
      </div>

      <div class="editor-esi">
        <h3>{{ i18n.t('fitting.editor.esi.title') }}</h3>
        <div class="editor-row">
          <n-input v-model:value="esiToken" size="small" type="password" :placeholder="i18n.t('fitting.editor.esi.token')" class="editor-saved" />
          <n-input-number v-model:value="esiCharacterID" size="small" :min="1" :placeholder="i18n.t('fitting.editor.esi.character')" />
          <n-button size="small" :loading="esiLoading" @click="fetchEsiFittings">{{ i18n.t('fitting.editor.esi.fetch') }}</n-button>
        </div>
        <div v-if="esiError" class="editor-hint editor-error">{{ esiError }}</div>
        <div v-if="esiFittings.length > 0" class="editor-esi-list">
          <div v-for="fitting in esiFittings" :key="fitting.fitting_id" class="editor-slot">
            <span class="editor-name">{{ fitting.name }}</span>
            <n-button size="tiny" @click="importEsiFitting(fitting)">{{ i18n.t('fitting.editor.esi.import') }}</n-button>
          </div>
        </div>
      </div>

      <pre v-if="exportedText" class="raw-block editor-export">{{ exportedText }}</pre>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import type { Fit as EsfFit, FitItem, Violation } from '@eveshipfit/dogma-engine';
import { getType, getTypeDogma, pickLocale, type SdeSearchRow, type SdeTypeDogma } from '@/api/sde';
import { type FitStats } from '@/tools/fitting/engine/esf';
import { getEngineClient } from '@/tools/fitting/engine/client';
import { parseEft } from '@/tools/fitting/eft';
import { normalizeDna } from '@/tools/fitting/dna';
import { fetchCharacterFittings, type EsiFittingSummary } from '@/api/esi/character';
import TypePicker from '@/components/Type/TypePicker.vue';
import { useFittingStore } from '@/stores/FittingStore';
import { useLanguageStore } from '@/stores/LanguageStore';
import { useSkillStore } from '@/stores/SkillStore';

type RackKind = 'high' | 'mid' | 'low' | 'rig';

const i18n = useI18n();
const langStore = useLanguageStore();
const skillStore = useSkillStore();
const fittingStore = useFittingStore();
const lang = computed(() => langStore.getShortLocale() ?? 'en');

const fitName = ref('New fit');
const activeId = ref<string>();
const fit = ref<EsfFit>({ ship: { type_id: 587 }, items: [] });
const shipDogma = ref<SdeTypeDogma>();
const stats = ref<FitStats>();
const violations = ref<Violation[]>([]);
const error = ref<string>();
const exportedText = ref('');
const exported = ref(false);
const importText = ref('');
const importFormat = ref<'eft' | 'dna' | 'esi'>('eft');
const esiToken = ref('');
const esiCharacterID = ref<number>();
const esiFittings = ref<EsiFittingSummary[]>([]);
const esiLoading = ref(false);
const esiError = ref<string>();

const engineStatus = ref<'loading' | 'ready' | 'error'>('loading');
const engineStage = ref<'engine' | 'data' | 'init'>('engine');
const engineProgress = ref(0);
const engineError = ref<string>();

const names = ref<Map<number, string>>(new Map());
const englishNames = ref<Map<number, string>>(new Map());

const slots = reactive<Record<RackKind, number>>({ high: 3, mid: 3, low: 4, rig: 0 });

const racks = computed<RackKind[]>(() => ['high', 'mid', 'low', 'rig']);

const stateOptions = computed(() =>
  ['online', 'active', 'offline', 'overload'].map((value) => ({
    value,
    label: i18n.t(`fitting.editor.state.${value}`),
  })),
);

const savedOptions = computed(() =>
  fittingStore.sorted.map((entry) => ({ value: entry.id, label: entry.name })),
);

const shipLabel = computed(() => typeName(fit.value.ship.type_id));

const drones = computed(() =>
  fit.value.items
    .map((item, index) => ({ item, key: `drone-${index}` }))
    .filter((entry) => entry.item.slot.type === 'drone_bay'),
);

const cargo = computed(() =>
  fit.value.items
    .map((item, index) => ({ item, key: `cargo-${index}` }))
    .filter((entry) => entry.item.slot.type === 'cargo'),
);

const typeName = (typeID: number): string =>
  names.value.get(typeID) ?? englishNames.value.get(typeID) ?? String(typeID);

const format = (value: number): string =>
  value.toLocaleString(lang.value, { maximumFractionDigits: 1 });

const ensureName = async (typeID: number) => {
  if (names.value.has(typeID)) {
    return;
  }
  const type = await getType(typeID);
  if (type) {
    names.value = new Map(names.value).set(typeID, pickLocale(type.name, lang.value));
    englishNames.value = new Map(englishNames.value).set(typeID, type.name.en ?? String(typeID));
  }
};

const ensureFitNames = async () => {
  const ids = new Set<number>([fit.value.ship.type_id]);
  for (const item of fit.value.items) {
    ids.add(item.type_id);
    if (item.charge) {
      ids.add(item.charge.type_id);
    }
  }
  await Promise.all([...ids].map((id) => ensureName(id)));
};

const itemAt = (kind: RackKind, index: number): FitItem | undefined =>
  fit.value.items.find(
    (item) => item.slot.type === kind && 'index' in item.slot && item.slot.index === index,
  );

const itemName = (kind: RackKind, index: number): string => {
  const item = itemAt(kind, index);
  return item ? typeName(item.type_id) : '';
};

const itemByKind = (kind: 'implant' | 'booster', index: number): FitItem | undefined =>
  fit.value.items.find(
    (item) => item.slot.type === kind && 'index' in item.slot && item.slot.index === index,
  );

const itemNameByKind = (kind: 'implant' | 'booster', index: number): string => {
  const item = itemByKind(kind, index);
  return item ? typeName(item.type_id) : '';
};

const loadEngine = async () => {
  engineStatus.value = 'loading';
  engineProgress.value = 0;
  try {
    await getEngineClient().init((stage) => {
      engineStage.value = stage;
      engineProgress.value = stage === 'engine' ? 33 : stage === 'data' ? 66 : 100;
    });
    engineProgress.value = 100;
    engineStatus.value = 'ready';
    void recalculate();
  } catch (err) {
    engineStatus.value = 'error';
    engineError.value = err instanceof Error ? err.message : String(err);
  }
};

const recalculate = async () => {
  if (engineStatus.value !== 'ready') {
    return;
  }
  try {
    const skills = { ...skillStore.skills };
    const result = await getEngineClient().calculate({
      fit: fit.value,
      skills,
      validate: true,
    });
    stats.value = result.stats;
    violations.value = (result.violations ?? []) as Violation[];
    error.value = undefined;
  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err);
  }
};

const updateFit = (mutate: (draft: EsfFit) => void) => {
  const draft: EsfFit = {
    ...fit.value,
    items: fit.value.items.map((item) => ({ ...item })),
  };
  mutate(draft);
  fit.value = draft;
  fittingStore.markDirty();
  void recalculate();
};

const selectShip = async (row: SdeSearchRow) => {
  fit.value = { ...fit.value, ship: { type_id: row[0] }, items: [] };
  void ensureName(row[0]);
  shipDogma.value = await getTypeDogma(row[0]);
  const attr = (id: number) => {
    const entry = shipDogma.value?.dogmaAttributes.find((item) => item.attributeID === id);
    return entry?.value ?? 0;
  };
  slots.high = Math.min(8, attr(14));
  slots.mid = Math.min(8, attr(13));
  slots.low = Math.min(8, attr(12));
  slots.rig = Math.min(3, attr(1137));
  fittingStore.markDirty();
  void recalculate();
};

const setModule = (kind: RackKind, index: number, row: SdeSearchRow) => {
  updateFit((draft) => {
    draft.items = draft.items.filter(
      (item) => !(item.slot.type === kind && 'index' in item.slot && item.slot.index === index),
    );
    draft.items.push({
      type_id: row[0],
      slot: { type: kind, index } as FitItem['slot'],
      state: 'online',
    });
  });
  void ensureName(row[0]);
};

const clearSlot = (kind: RackKind, index: number) => {
  updateFit((draft) => {
    draft.items = draft.items.filter(
      (item) => !(item.slot.type === kind && 'index' in item.slot && item.slot.index === index),
    );
  });
};

const setState = (kind: RackKind, index: number, state: string) => {
  updateFit((draft) => {
    draft.items = draft.items.map((item) =>
      item.slot.type === kind && 'index' in item.slot && item.slot.index === index
        ? { ...item, state: state as FitItem['state'] }
        : item,
    );
  });
};

const setImplant = (index: number, row: SdeSearchRow) => {
  updateFit((draft) => {
    draft.items = draft.items.filter(
      (item) => !(item.slot.type === 'implant' && 'index' in item.slot && item.slot.index === index),
    );
    draft.items.push({ type_id: row[0], slot: { type: 'implant', index: index + 1 }, state: 'online' });
  });
  void ensureName(row[0]);
};

const setBooster = (index: number, row: SdeSearchRow) => {
  updateFit((draft) => {
    draft.items = draft.items.filter(
      (item) => !(item.slot.type === 'booster' && 'index' in item.slot && item.slot.index === index),
    );
    draft.items.push({ type_id: row[0], slot: { type: 'booster', index: index + 1 }, state: 'online' });
  });
  void ensureName(row[0]);
};

const clearKind = (kind: 'implant' | 'booster', index: number) => {
  updateFit((draft) => {
    draft.items = draft.items.filter(
      (item) => !(item.slot.type === kind && 'index' in item.slot && item.slot.index === index),
    );
  });
};

const addDrone = (row: SdeSearchRow) => {
  updateFit((draft) => {
    draft.items.push({ type_id: row[0], slot: { type: 'drone_bay' }, quantity: 1, state: 'online' });
  });
  void ensureName(row[0]);
};

const setDroneQuantity = (item: FitItem, quantity: number) => {
  updateFit((draft) => {
    draft.items = draft.items.map((entry) => (entry === item ? { ...entry, quantity } : entry));
  });
};

const addCargo = (row: SdeSearchRow) => {
  updateFit((draft) => {
    draft.items.push({ type_id: row[0], slot: { type: 'cargo' }, quantity: 1, state: 'offline' });
  });
  void ensureName(row[0]);
};

const setCargoQuantity = (item: FitItem, quantity: number) => {
  updateFit((draft) => {
    draft.items = draft.items.map((entry) => (entry === item ? { ...entry, quantity } : entry));
  });
};

const removeItem = (item: FitItem) => {
  updateFit((draft) => {
    draft.items = draft.items.filter((entry) => entry !== item);
  });
};

const violationText = (violation: Violation): string => {
  const rule = violation.rule;
  const key = `fitting.editor.rules.${rule.type}`;
  const label = i18n.te(key) ? i18n.t(key) : rule.type;
  return `${label} ${JSON.stringify(rule)}`;
};

const saveFit = () => {
  const record = fittingStore.save(fitName.value, fit.value);
  activeId.value = record.id;
};

const loadSaved = async (id: string) => {
  const loaded = fittingStore.load(id);
  if (!loaded) {
    return;
  }
  fit.value = loaded;
  activeId.value = id;
  fitName.value = fittingStore.saved.find((entry) => entry.id === id)?.name ?? fitName.value;
  await ensureFitNames();
  void recalculate();
};

const removeSaved = () => {
  if (activeId.value) {
    fittingStore.remove(activeId.value);
    activeId.value = undefined;
  }
};

const exportEft = async (): Promise<string> => {
  await ensureFitNames();
  const shipName = englishNames.value.get(fit.value.ship.type_id) ?? typeName(fit.value.ship.type_id);
  const lines: string[] = [`[${shipName}, ${fitName.value}]`, ''];
  const rackLines = (kind: RackKind): string[] =>
    fit.value.items
      .filter((item) => item.slot.type === kind)
      .sort((a, b) => ('index' in a.slot ? a.slot.index : 0) - ('index' in b.slot ? b.slot.index : 0))
      .map((item) => {
        const name = englishNames.value.get(item.type_id) ?? String(item.type_id);
        const charge = item.charge
          ? `, ${englishNames.value.get(item.charge.type_id) ?? item.charge.type_id}`
          : '';
        const offline = item.state === 'offline' ? ' /offline' : '';
        return `${name}${charge}${offline}`;
      });

  for (const kind of ['low', 'mid', 'high', 'rig'] as RackKind[]) {
    const block = rackLines(kind);
    if (block.length > 0) {
      lines.push(...block, '');
    }
  }

  const droneLines = new Map<number, number>();
  for (const item of fit.value.items.filter((entry) => entry.slot.type === 'drone_bay')) {
    droneLines.set(item.type_id, (droneLines.get(item.type_id) ?? 0) + (item.quantity ?? 1));
  }
  lines.push('', ...[...droneLines].map(([typeID, count]) => `${englishNames.value.get(typeID) ?? typeID} x${count}`), '');

  const implantBooster = fit.value.items
    .filter((item) => item.slot.type === 'implant' || item.slot.type === 'booster')
    .map((item) => englishNames.value.get(item.type_id) ?? String(item.type_id));
  lines.push('', ...implantBooster, '');

  const cargoLines = fit.value.items
    .filter((item) => item.slot.type === 'cargo')
    .map((item) => `${englishNames.value.get(item.type_id) ?? item.type_id} x${item.quantity ?? 1}`);
  lines.push('', ...cargoLines);

  return `${lines.join('\n').replace(/\n{4,}/g, '\n\n\n')}\n`;
};

const copyEft = async () => {
  try {
    exportedText.value = await exportEft();
    await navigator.clipboard.writeText(exportedText.value);
    exported.value = true;
    setTimeout(() => (exported.value = false), 2000);
  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err);
  }
};

const importFit = async () => {
  let payload: string | object = importText.value;
  if (importFormat.value === 'dna') {
    payload = normalizeDna(importText.value);
  } else if (importFormat.value === 'esi') {
    payload = JSON.parse(importText.value) as object;
  }

  const parsed = importFormat.value === 'eft' ? parseEft(importText.value) : undefined;
  if (parsed?.fitName) {
    fitName.value = parsed.fitName;
  }

  fit.value = await getEngineClient().importEft(
    importFormat.value,
    payload as string,
    { ...skillStore.skills },
  );

  await ensureFitNames();
  void recalculate();
  error.value = undefined;
};

const importFormatOptions = computed(() => [
  { value: 'eft', label: i18n.t('fitting.editor.importFormat.eft') },
  { value: 'dna', label: i18n.t('fitting.editor.importFormat.dna') },
  { value: 'esi', label: i18n.t('fitting.editor.importFormat.esi') },
]);

const importPlaceholder = computed(() =>
  importFormat.value === 'eft'
    ? i18n.t('fitting.placeholder')
    : importFormat.value === 'dna'
      ? '[Rifter, DNA] 鈥?paste DNA or a fitting:鈥?link'
      : '{"name":"鈥?,"ship_type_id":587,"items":[鈥}',
);

const fetchEsiFittings = async () => {
  if (!esiToken.value.trim() || !esiCharacterID.value) {
    esiError.value = i18n.t('fitting.editor.esi.needInput');
    return;
  }
  esiLoading.value = true;
  esiError.value = undefined;
  try {
    esiFittings.value = await fetchCharacterFittings(
      esiCharacterID.value,
      esiToken.value,
    );
  } catch (err) {
    esiError.value = err instanceof Error ? err.message : String(err);
  } finally {
    esiLoading.value = false;
  }
};

const importEsiFitting = async (fitting: EsiFittingSummary) => {
  try {
    fit.value = await getEngineClient().importEft('esi', fitting, { ...skillStore.skills });
    fitName.value = fitting.name;
    await ensureFitNames();
    void recalculate();
  } catch (err) {
    esiError.value = err instanceof Error ? err.message : String(err);
  }
};

onMounted(async () => {
  await skillStore.ensureSkillIDs().catch(() => undefined);
  await loadEngine();
  await selectShip([587, 'Rifter', '裂谷级', 25, 0.9]);
});
</script>

<style scoped>
.spacer {
  flex: 1;
}

.editor-link {
  color: var(--accent);
  font-size: var(--t-sm);
  text-decoration: none;
}

.editor-body {
  display: flex;
  flex-direction: column;
  gap: var(--s4);
}

.editor-engine {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
  font-size: var(--t-sm);
  color: var(--muted);
}

.editor-row {
  display: flex;
  align-items: center;
  gap: var(--s3);
  flex-wrap: wrap;
}

.editor-saved {
  min-width: 220px;
}

.editor-ship {
  display: flex;
  align-items: center;
  gap: var(--s3);
  font-size: var(--t-sm);
  color: var(--muted);
}

.editor-rack h3,
.editor-section h3 {
  margin: 0 0 var(--s2);
  font-size: var(--t-md);
}

.editor-count {
  color: var(--muted);
  font-size: var(--t-sm);
}

.editor-slot {
  display: flex;
  align-items: center;
  gap: var(--s3);
  padding: var(--s1) 0;
  border-top: 1px solid var(--line-soft);
  min-width: 0;
}

.editor-slot-label {
  width: 18px;
  color: var(--muted);
  font-size: var(--t-sm);
}

.editor-picker {
  min-width: 200px;
  max-width: 260px;
}

.editor-name {
  color: var(--text-soft);
  font-size: var(--t-sm);
  min-width: 120px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.editor-state {
  width: 120px;
}

.editor-resources {
  display: flex;
  gap: var(--s4);
  flex-wrap: wrap;
  font-size: var(--t-sm);
  color: var(--text-soft);
}

.editor-violations {
  color: var(--warn);
  font-size: var(--t-sm);
}

.editor-violation {
  padding: var(--s1) 0;
}

.editor-hint {
  font-size: var(--t-sm);
  color: var(--muted);
}

.editor-error {
  color: var(--danger, #d76a6a);
}

.editor-import {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
}

.editor-format {
  width: 160px;
}

.editor-esi {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
}

.editor-esi h3 {
  margin: 0;
  font-size: var(--t-md);
}

.editor-esi-list {
  display: flex;
  flex-direction: column;
  max-height: 220px;
  overflow-y: auto;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  padding: var(--s1) var(--s3);
}

.editor-export {
  max-height: 220px;
  overflow: auto;
}

@media (max-width: 600px) {
  .editor-picker,
  .editor-name,
  .editor-state {
    width: 100%;
    max-width: none;
  }

  .editor-slot {
    flex-wrap: wrap;
  }
}
</style>

