<template>
  <div class="item-tip">
    <div class="item-tip-head">
      <img :src="icon" alt="" />
      <div>
        <b>{{ name }}</b>
        <span v-if="stateLabel" class="item-tip-state">{{ stateLabel }}</span>
      </div>
    </div>

    <p v-if="description" class="item-tip-desc">
      <EveHtml :text="description" />
    </p>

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
import { useI18n } from 'vue-i18n';
import { getImageUrl } from '@/api/eis';
import { getType, getTypeDogma, pickLocale } from '@/api/sde';
import EveHtml from '@/components/EveHtml.vue';
import { useLanguageStore } from '@/stores/LanguageStore';

const props = defineProps<{
  typeID: number;
  chargeTypeID?: number;
  stateLabel?: string;
}>();

const i18n = useI18n();
const tip = (key: string) => i18n.t(`fitting.tooltip.${key}`);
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
  description.value = type?.description ? pickLocale(type.description, lang.value) : '';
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

  add(50, tip('cpu'), (value) => number(value));
  add(30, tip('power'), (value) => `${number(value)} MW`);
  add(1153, tip('calibration'), (value) => number(value));
  add(128, tip('chargeSize'), (value) => number(value));
  add(422, tip('techLevel'), (value) => number(value));
  add(633, tip('metaLevel'), (value) => number(value));

  const damageMultiplier = attributes.value.get(64) ?? 0;
  const rateOfFire = attributes.value.get(51) ?? 0;
  if (damageMultiplier > 0) {
    list.push({ key: 'damageMultiplier', label: tip('damageMultiplier'), value: `${number(damageMultiplier, 2)}x` });
  }
  if (rateOfFire > 0) {
    list.push({ key: 'rateOfFire', label: tip('rateOfFire'), value: `${number(rateOfFire / 1000, 2)} s` });
  }
  add(54, tip('optimalRange'), (value) => `${number(value / 1000, 1)} km`);
  add(158, tip('falloff'), (value) => `${number(value / 1000, 1)} km`);
  add(160, tip('tracking'), (value) => number(value, 4));
  add(97, tip('neutralizer'), (value) => `${number(value)} GJ`);
  add(6, tip('capUse'), (value) => `${number(value)} GJ`);
  add(73, tip('cycleTime'), (value) => `${number(value / 1000, 2)} s`);

  const shieldBoost = attributes.value.get(68) ?? 0;
  const armorRepair = attributes.value.get(1159) ?? 0;
  const cycle = (attributes.value.get(73) ?? 0) / 1000;
  if (shieldBoost > 0) {
    list.push({ key: 'shieldBoost', label: tip('shieldBoost'), value: `${number(shieldBoost)} hp` });
    if (cycle > 0) {
      list.push({ key: 'shieldBoostRate', label: tip('shieldBoostRate'), value: `${number(shieldBoost / cycle)} hp/s` });
    }
  }
  if (armorRepair > 0) {
    list.push({ key: 'armorRepair', label: tip('armorRepair'), value: `${number(armorRepair)} hp` });
    if (cycle > 0) {
      list.push({ key: 'armorRepairRate', label: tip('armorRepairRate'), value: `${number(armorRepair / cycle)} hp/s` });
    }
  }

  add(20, tip('speedFactor'), (value) => `${number(value, 2)}x`);
  add(70, tip('massAddition'), (value) => `${number(value)} t`);

  const chargeDamage =
    (chargeAttributes.value.get(114) ?? 0) +
    (chargeAttributes.value.get(116) ?? 0) +
    (chargeAttributes.value.get(117) ?? 0) +
    (chargeAttributes.value.get(118) ?? 0);
  if (chargeDamage > 0) {
    const parts = [
      ['em', 114],
      ['thermal', 118],
      ['kinetic', 117],
      ['explosive', 116],
    ] as const;
    for (const [type, id] of parts) {
      const value = chargeAttributes.value.get(id) ?? 0;
      if (value > 0) {
        list.push({
          key: `damage-${type}`,
          label: i18n.t('fitting.tooltip.damage', { type: i18n.t(`fitting.conditions.${type}`) }),
          value: number(value),
        });
      }
    }
    if (damageMultiplier > 0 && rateOfFire > 0) {
      const dps = (damageMultiplier * chargeDamage) / (rateOfFire / 1000);
      list.push({ key: 'dps', label: tip('chargeDps'), value: `${number(dps)} dps` });
    }
  }

  if (list.length < 6 && typeVolume.value > 0) {
    list.push({ key: 'volume', label: tip('volume'), value: `${number(typeVolume.value, 2)} m³` });
  }
  if (list.length < 6 && typeMass.value > 0) {
    list.push({ key: 'mass', label: tip('mass'), value: `${number(typeMass.value)} kg` });
  }
  return list.slice(0, 16);
});
</script>

<style scoped>
.item-tip {
  max-width: min(340px, 86vw);
  font-family: var(--font-ui);
  font-size: calc(var(--t-md) + 2px);
  color: #cfd8de;
}

.item-tip-head {
  display: flex;
  align-items: center;
  gap: 10px;
}

.item-tip-head img {
  width: 48px;
  height: 48px;
  border: 1px solid rgba(120, 140, 150, 0.4);
}

.item-tip-head b {
  display: block;
  color: #e8eef2;
  font-size: calc(var(--t-md) + 2px);
}

.item-tip-state {
  color: #8fa0aa;
  font-size: calc(var(--t-sm) + 1px);
}

.item-tip-desc {
  margin: 6px 0 4px;
  color: #9fb0ba;
  line-height: 1.4;
  max-height: 120px;
  overflow: auto;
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
