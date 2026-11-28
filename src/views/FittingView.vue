<template>
  <section class="panel">
    <header class="panel-head">
      <span class="panel-kicker">{{ i18n.t('fitting.kicker') }}</span>
      <h1>{{ i18n.t('fitting.title') }}</h1>
    </header>

    <div class="panel-body fitting-body">
      <p class="panel-sub">{{ i18n.t('fitting.subtitle') }}</p>

      <n-input
        v-model:value="text"
        type="textarea"
        :rows="10"
        :placeholder="i18n.t('fitting.placeholder')"
        :disabled="loading"
      />

      <div class="fitting-actions">
        <n-button type="primary" size="small" :loading="loading" @click="parse">
          {{ i18n.t('fitting.parse') }}
        </n-button>
        <span v-if="loading" class="fitting-status">{{ i18n.t('fitting.loading') }}</span>
      </div>

      <n-alert v-if="error" type="error" :title="i18n.t('fitting.parseFailed')">
        {{ error }}
        <n-button text size="small" @click="parse">{{ i18n.t('fitting.retry') }}</n-button>
      </n-alert>

      <template v-if="fit">
        <div class="fitting-ship">
          <TypeImage v-if="shipTypeID" :typeid="shipTypeID" />
          <div>
            <h2>{{ fit.shipName }}<span v-if="fit.fitName"> — {{ fit.fitName }}</span></h2>
            <span class="fitting-meta">{{ i18n.t('fitting.baseOnly') }}</span>
          </div>
        </div>

        <div class="fitting-stats">
          <div v-for="stat in baseStats" :key="stat.key" class="fitting-stat">
            <span>{{ stat.label }}</span>
            <b class="num">{{ stat.value }}</b>
          </div>
        </div>

        <div v-for="group in slotGroups" :key="group.key" class="fitting-group">
          <h3>{{ group.title }} <span class="fitting-count">{{ group.items.length }}</span></h3>
          <div v-if="group.items.length === 0" class="fitting-empty">{{ i18n.t('fitting.emptySlot') }}</div>
          <div v-for="item in group.items" :key="item.key" class="fitting-item">
            <TypeImage v-if="item.typeID" :typeid="item.typeID" />
            <span class="fitting-item-name">{{ item.name }}</span>
            <span v-if="item.charge" class="fitting-item-charge">+ {{ item.charge }}</span>
            <span v-if="item.mutation" class="fitting-item-mutation">
              {{ i18n.t('fitting.mutated') }}
            </span>
          </div>
        </div>

        <div v-for="group in otherGroups" :key="group.key" class="fitting-group">
          <h3>{{ group.title }} <span class="fitting-count">{{ group.items.length }}</span></h3>
          <div v-if="group.items.length === 0" class="fitting-empty">{{ i18n.t('fitting.emptySlot') }}</div>
          <div v-for="item in group.items" :key="item.key" class="fitting-item">
            <TypeImage v-if="item.typeID" :typeid="item.typeID" />
            <span class="fitting-item-name">{{ item.name }}</span>
            <span v-if="item.count > 1" class="fitting-item-count num">× {{ item.count }}</span>
          </div>
        </div>
      </template>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import {
  findTypeByExactName,
  getType,
  getTypeDogma,
  pickLocale,
  type SdeTypeDogma,
} from '@/api/sde';
import { parseEft, type EftFit } from '@/tools/fitting/eft';
import { moduleSlotKind, shipSlots } from '@/tools/fitting/slots';
import TypeImage from '@/components/Type/TypeImage.vue';
import { useLanguageStore } from '@/stores/LanguageStore';

type SlotGroupKey = 'high' | 'mid' | 'low' | 'rig' | 'subsystem' | 'unknown';

interface DisplayItem {
  key: string;
  name: string;
  typeID?: number;
  charge?: string;
  mutation?: boolean;
  count: number;
}

const i18n = useI18n();
const langStore = useLanguageStore();
const lang = computed(() => langStore.getShortLocale() ?? 'en');

const text = ref('');
const loading = ref(false);
const error = ref<string>();
const fit = ref<EftFit>();
const shipTypeID = ref<number>();
const shipDogma = ref<SdeTypeDogma>();
const groups = ref<Map<SlotGroupKey, DisplayItem[]>>(new Map());
const droneItems = ref<DisplayItem[]>([]);
const implantItems = ref<DisplayItem[]>([]);
const boosterItems = ref<DisplayItem[]>([]);
const cargoItems = ref<DisplayItem[]>([]);

let fittingIndex: Map<number, number> | null = null;

const loadFittingIndex = async () => {
  if (fittingIndex) {
    return fittingIndex;
  }
  const response = await fetch(`${import.meta.env.BASE_URL}sde/fitting-index.json`);
  if (!response.ok) {
    throw new Error('fitting index missing, run npm run sde:index');
  }
  const data = (await response.json()) as { types: [number, number, number, number, number][] };
  fittingIndex = new Map(data.types.map((row) => [row[0], row[1]]));
  return fittingIndex;
};

const slotTitle = (key: SlotGroupKey): string => i18n.t(`fitting.slots.${key}`);

const slotGroups = computed(() =>
  (['high', 'mid', 'low', 'rig', 'subsystem', 'unknown'] as SlotGroupKey[]).map((key) => ({
    key,
    title: slotTitle(key),
    items: groups.value.get(key) ?? [],
  })),
);

const otherGroups = computed(() => [
  { key: 'drones', title: i18n.t('fitting.drones'), items: droneItems.value },
  { key: 'implants', title: i18n.t('fitting.implants'), items: implantItems.value },
  { key: 'boosters', title: i18n.t('fitting.boosters'), items: boosterItems.value },
  { key: 'cargo', title: i18n.t('fitting.cargo'), items: cargoItems.value },
]);

const baseStats = computed(() => {
  if (!shipDogma.value) {
    return [];
  }
  const attr = (id: number) => {
    const entry = shipDogma.value?.dogmaAttributes.find((item) => item.attributeID === id);
    return entry?.value ?? 0;
  };
  const slots = shipSlots(shipDogma.value);
  const format = (value: number) => value.toLocaleString(lang.value, { maximumFractionDigits: 2 });

  return [
    { key: 'shield', label: i18n.t('fitting.stats.shield'), value: format(attr(263)) },
    { key: 'armor', label: i18n.t('fitting.stats.armor'), value: format(attr(265)) },
    { key: 'hull', label: i18n.t('fitting.stats.hull'), value: format(attr(9)) },
    { key: 'speed', label: i18n.t('fitting.stats.speed'), value: `${format(attr(37))} m/s` },
    { key: 'cpu', label: i18n.t('fitting.stats.cpu'), value: format(attr(48)) },
    { key: 'power', label: i18n.t('fitting.stats.power'), value: format(attr(11)) },
    { key: 'calibration', label: i18n.t('fitting.stats.calibration'), value: format(attr(1132)) },
    { key: 'slots', label: i18n.t('fitting.stats.slots'), value: `${slots.high}/${slots.mid}/${slots.low}/${slots.rig}` },
  ];
});

const resolveTypeID = async (name: string, cache: Map<string, number | undefined>) => {
  const key = name.toLowerCase();
  if (!cache.has(key)) {
    cache.set(key, await findTypeByExactName(name));
  }
  return cache.get(key);
};

const displayName = async (name: string, typeID: number | undefined): Promise<string> => {
  if (!typeID) {
    return name;
  }
  const type = await getType(typeID);
  return type ? pickLocale(type.name, lang.value) : name;
};

const parse = async () => {
  loading.value = true;
  error.value = undefined;

  try {
    const parsed = parseEft(text.value);
    fit.value = parsed;

    const index = await loadFittingIndex();
    const cache = new Map<string, number | undefined>();

    shipTypeID.value = await resolveTypeID(parsed.shipName, cache);
    if (shipTypeID.value) {
      shipDogma.value = await getTypeDogma(shipTypeID.value);
    }

    const slotMap = new Map<SlotGroupKey, DisplayItem[]>();
    const drones: DisplayItem[] = [];
    const implants: DisplayItem[] = [];
    const boosters: DisplayItem[] = [];
    const cargo: DisplayItem[] = [];

    let itemIndex = 0;

    for (const block of parsed.blocks) {
      for (const item of block) {
        const quantityMatch = /\s+x(\d+)$/i.exec(item.name);
        const lookupName = quantityMatch
          ? item.name.replace(/\s+x\d+$/i, '').trim()
          : item.name;
        const typeID = await resolveTypeID(lookupName, cache);
        const categoryID = typeID ? (index.get(typeID) ?? 0) : 0;
        const resolvedName = await displayName(lookupName, typeID);
        const mutation = item.mutationIndex
          ? parsed.mutations.find((entry) => entry.index === item.mutationIndex)
          : undefined;

        const baseItem: DisplayItem = {
          key: `item-${itemIndex++}`,
          name: resolvedName,
          typeID: typeID ?? undefined,
          charge: item.charge,
          mutation: Boolean(mutation),
          count: quantityMatch ? Number(quantityMatch[1]) : 1,
        };

        // `[Empty High slot]` 这类占位行：按名字归到对应槽位
        const emptySlot = /^\[Empty (\w+) slot\]$/i.exec(item.name);
        if (emptySlot) {
          const key = emptySlot[1]!.toLowerCase();
          const target = (
            key === 'high' || key === 'mid' || key === 'low' || key === 'rig' || key === 'subsystem'
              ? key
              : 'unknown'
          ) as SlotGroupKey;
          const list = slotMap.get(target) ?? [];
          list.push({ ...baseItem, name: i18n.t('fitting.emptySlot') });
          slotMap.set(target, list);
          continue;
        }

        if (categoryID === 18) {
          drones.push(baseItem);
          continue;
        }
        if (categoryID === 8) {
          cargo.push(baseItem);
          continue;
        }
        if (categoryID === 20) {
          const isBooster = /booster|dose/i.test(item.name);
          (isBooster ? boosters : implants).push(baseItem);
          continue;
        }

        // 装备：按 dogma 效果判断槽位
        let slot: SlotGroupKey = 'unknown';
        if (typeID) {
          const dogma = await getTypeDogma(typeID);
          const effects = (dogma?.dogmaEffects ?? []).map((effect) => effect.effectID);
          slot = moduleSlotKind(effects) as SlotGroupKey;
        }
        const list = slotMap.get(slot) ?? [];
        list.push(baseItem);
        slotMap.set(slot, list);
      }
    }

    groups.value = slotMap;
    droneItems.value = mergeDisplayCounts(drones);
    implantItems.value = mergeDisplayCounts(implants);
    boosterItems.value = mergeDisplayCounts(boosters);
    cargoItems.value = mergeDisplayCounts(cargo);
  } catch (err) {
    fit.value = undefined;
    error.value = err instanceof Error ? err.message : String(err);
  } finally {
    loading.value = false;
  }
};

const mergeDisplayCounts = (items: DisplayItem[]): DisplayItem[] => {
  const merged = new Map<string, DisplayItem>();
  for (const item of items) {
    const existing = merged.get(item.name);
    if (existing) {
      existing.count += item.count;
    } else {
      merged.set(item.name, { ...item });
    }
  }
  return [...merged.values()];
};
</script>

<style scoped>
.fitting-body {
  display: flex;
  flex-direction: column;
  gap: var(--s4);
}

.fitting-actions {
  display: flex;
  align-items: center;
  gap: var(--s3);
}

.fitting-status {
  font-size: var(--t-sm);
  color: var(--muted);
}

.fitting-ship {
  display: flex;
  align-items: center;
  gap: var(--s4);
}

.fitting-ship h2 {
  margin: 0 0 var(--s1);
  font-size: var(--t-lg);
}

.fitting-meta {
  font-size: var(--t-sm);
  color: var(--muted);
}

.fitting-stats {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
  gap: var(--s3);
}

.fitting-stat {
  display: flex;
  flex-direction: column;
  gap: var(--s1);
  padding: var(--s3);
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--panel-inset);
  font-size: var(--t-sm);
  color: var(--muted);
}

.fitting-stat b {
  color: var(--text);
  font-size: var(--t-md);
}

.fitting-group h3 {
  margin: 0 0 var(--s2);
  font-size: var(--t-md);
  display: flex;
  gap: var(--s2);
  align-items: baseline;
}

.fitting-count {
  color: var(--muted);
  font-size: var(--t-sm);
}

.fitting-empty {
  color: var(--muted);
  font-size: var(--t-sm);
}

.fitting-item {
  display: flex;
  align-items: center;
  gap: var(--s3);
  padding: var(--s2) 0;
  border-top: 1px solid var(--line-soft);
}

.fitting-item-name {
  color: var(--text);
}

.fitting-item-charge {
  color: var(--muted);
  font-size: var(--t-sm);
}

.fitting-item-mutation {
  color: var(--accent);
  font-size: var(--t-xs);
}

.fitting-item-count {
  margin-left: auto;
  color: var(--muted);
}
</style>
