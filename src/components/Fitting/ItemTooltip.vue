<template>
  <div class="item-tip">
    <div class="item-tip-head">
      <img :src="icon" alt="" />
      <div>
        <b>{{ name }}</b>
        <span v-if="stateLabel" class="item-tip-state">{{ stateLabel }}</span>
      </div>
    </div>

    <p v-if="description" class="item-tip-desc">{{ description }}</p>

    <div v-if="attrs.length > 0" class="item-tip-attrs">
      <span v-for="attr in attrs" :key="attr.key" class="item-tip-attr">
        <span>{{ attr.label }}</span>
        <b class="num">{{ attr.value }}</b>
      </span>
    </div>

    <div v-if="chargeName" class="item-tip-charge">+ {{ chargeName }}</div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { getImageUrl } from '@/api/eis';
import { getType, getTypeDogma, pickLocale } from '@/api/sde';
import { useLanguageStore } from '@/stores/LanguageStore';

const props = defineProps<{
  typeID: number;
  chargeTypeID?: number;
  stateLabel?: string;
}>();

const langStore = useLanguageStore();
const lang = computed(() => langStore.getShortLocale() ?? 'en');

const name = ref('');
const description = ref('');
const chargeName = ref('');
const attributes = ref<Map<number, number>>(new Map());
const chargeAttributes = ref<Map<number, number>>(new Map());
const typeVolume = ref(0);
const typeMass = ref(0);

const icon = computed(() => {
  try {
    return getImageUrl({ id: props.typeID, category: 'types', variation: 'icon', size: 64 });
  } catch {
    return '';
  }
});

const tidy = (text: string | undefined): string => {
  if (!text) {
    return '';
  }
  return text
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
};

const loadType = async (typeID: number) => {
  if (!typeID) {
    return undefined;
  }
  return getType(typeID);
};

const reload = async () => {
  const [type, dogma] = await Promise.all([
    loadType(props.typeID),
    getTypeDogma(props.typeID).catch(() => undefined),
  ]);
  name.value = type ? pickLocale(type.name, lang.value) : String(props.typeID);
  description.value = tidy(type?.description ? pickLocale(type.description, lang.value) : '');
  typeVolume.value = type?.volume ?? 0;
  typeMass.value = type?.mass ?? 0;
  attributes.value = new Map(
    (dogma?.dogmaAttributes ?? []).map((entry) => [entry.attributeID, entry.value]),
  );

  if (props.chargeTypeID) {
    const [charge, chargeDogma] = await Promise.all([
      loadType(props.chargeTypeID),
      getTypeDogma(props.chargeTypeID).catch(() => undefined),
    ]);
    chargeName.value = charge ? pickLocale(charge.name, lang.value) : String(props.chargeTypeID);
    chargeAttributes.value = new Map(
      (chargeDogma?.dogmaAttributes ?? []).map((entry) => [entry.attributeID, entry.value]),
    );
  } else {
    chargeName.value = '';
    chargeAttributes.value = new Map();
  }
};

watch(() => [props.typeID, props.chargeTypeID], () => void reload(), { immediate: true });

const attrs = computed(() => {
  const list: { key: string; label: string; value: string }[] = [];
  const number = (value: number, digits = 1) =>
    value.toLocaleString('en-US', { maximumFractionDigits: digits });
  const add = (attributeID: number, label: string, format: (value: number) => string) => {
    const value = attributes.value.get(attributeID);
    if (value !== undefined && value !== 0) {
      list.push({ key: label, label, value: format(value) });
    }
  };

  add(50, 'CPU', (value) => number(value));
  add(30, 'Power', (value) => `${number(value)} MW`);
  add(1153, 'Calibration', (value) => number(value));
  add(128, 'Charge size', (value) => number(value));
  add(422, 'Tech level', (value) => number(value));
  add(633, 'Meta level', (value) => number(value));

  const damageMultiplier = attributes.value.get(64) ?? 0;
  const rateOfFire = attributes.value.get(51) ?? 0;
  if (damageMultiplier > 0) {
    list.push({ key: 'Damage multiplier', label: 'Damage multiplier', value: `${number(damageMultiplier, 2)}x` });
  }
  if (rateOfFire > 0) {
    list.push({ key: 'Rate of fire', label: 'Rate of fire', value: `${number(rateOfFire / 1000, 2)} s` });
  }
  add(54, 'Optimal range', (value) => `${number(value / 1000, 1)} km`);
  add(158, 'Falloff', (value) => `${number(value / 1000, 1)} km`);
  add(160, 'Tracking', (value) => number(value, 4));
  add(97, 'Neutralizer amount', (value) => `${number(value)} GJ`);
  add(6, 'Cap use', (value) => `${number(value)} GJ`);
  add(73, 'Cycle time', (value) => `${number(value / 1000, 2)} s`);

  const shieldBoost = attributes.value.get(68) ?? 0;
  const armorRepair = attributes.value.get(1159) ?? 0;
  const cycle = (attributes.value.get(73) ?? 0) / 1000;
  if (shieldBoost > 0) {
    list.push({ key: 'Shield boost', label: 'Shield boost', value: `${number(shieldBoost)} hp` });
    if (cycle > 0) {
      list.push({ key: 'Shield boost/s', label: 'Shield boost/s', value: `${number(shieldBoost / cycle)} hp/s` });
    }
  }
  if (armorRepair > 0) {
    list.push({ key: 'Armor repair', label: 'Armor repair', value: `${number(armorRepair)} hp` });
    if (cycle > 0) {
      list.push({ key: 'Armor repair/s', label: 'Armor repair/s', value: `${number(armorRepair / cycle)} hp/s` });
    }
  }

  add(20, 'Speed factor', (value) => `${number(value, 2)}x`);
  add(70, 'Mass addition', (value) => `${number(value)} t`);

  const chargeDamage =
    (chargeAttributes.value.get(114) ?? 0) +
    (chargeAttributes.value.get(116) ?? 0) +
    (chargeAttributes.value.get(117) ?? 0) +
    (chargeAttributes.value.get(118) ?? 0);
  if (chargeDamage > 0) {
    const parts = [
      ['EM', 114],
      ['TH', 118],
      ['KI', 117],
      ['EX', 116],
    ] as const;
    for (const [label, id] of parts) {
      const value = chargeAttributes.value.get(id) ?? 0;
      if (value > 0) {
        list.push({ key: `Damage ${label}`, label: `Damage ${label}`, value: number(value) });
      }
    }
    if (damageMultiplier > 0 && rateOfFire > 0) {
      const dps = (damageMultiplier * chargeDamage) / (rateOfFire / 1000);
      list.push({ key: 'DPS', label: 'DPS (charge)', value: `${number(dps)} dps` });
    }
  }

  if (list.length < 6 && typeVolume.value > 0) {
    list.push({ key: 'Volume', label: 'Volume', value: `${number(typeVolume.value, 2)} m³` });
  }
  if (list.length < 6 && typeMass.value > 0) {
    list.push({ key: 'Mass', label: 'Mass', value: `${number(typeMass.value)} kg` });
  }
  return list.slice(0, 16);
});
</script>

<style scoped>
.item-tip {
  max-width: 280px;
  font-family: var(--font-ui);
  font-size: 12px;
  color: #cfd8de;
}

.item-tip-head {
  display: flex;
  align-items: center;
  gap: 8px;
}

.item-tip-head img {
  width: 36px;
  height: 36px;
  border: 1px solid rgba(120, 140, 150, 0.4);
}

.item-tip-head b {
  display: block;
  color: #e8eef2;
  font-size: 13px;
}

.item-tip-state {
  color: #8fa0aa;
  font-size: 11px;
}

.item-tip-desc {
  margin: 6px 0 4px;
  color: #9fb0ba;
  line-height: 1.4;
  max-height: 96px;
  overflow: hidden;
}

.item-tip-attrs {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin-top: 4px;
}

.item-tip-attr {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  border-top: 1px solid rgba(80, 90, 96, 0.35);
  padding-top: 2px;
  color: #a9b8c0;
}

.item-tip-charge {
  margin-top: 4px;
  color: #86b0c4;
}
</style>
