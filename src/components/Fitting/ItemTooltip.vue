<template>
  <div class="item-tip">
    <div class="item-tip-head">
      <img :src="icon" alt="" />
      <b class="item-tip-name">{{ name }}</b>
      <span v-if="stateLabel" class="item-tip-state">{{ stateLabel }}</span>
    </div>

    <div v-if="chargeName" class="item-tip-charge">
      <img v-if="chargeIcon" :src="chargeIcon" alt="" />
      <span>{{ chargeName }}</span>
    </div>

    <p v-if="description" class="item-tip-desc">
      <EveHtml :text="description" />
    </p>

    <div v-if="attrs.length > 0" class="item-tip-attrs">
      <span v-for="attr in attrs" :key="attr.key" class="item-tip-attr">
        <svg class="item-tip-glyph" viewBox="0 0 16 16" aria-hidden="true">
          <path :d="GLYPHS[attr.kind] ?? GLYPHS.dot" />
        </svg>
        <span class="item-tip-label">{{ attr.label }}</span>
        <b class="num">{{ attr.value }}</b>
      </span>
    </div>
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

/** 属性行左侧的线条小图标，按属性类别；没有对应类别的用圆点 */
const GLYPHS: Record<string, string> = {
  dot: 'M8 5.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5Z',
  fit: 'M3 3h10v10H3zM6 6h4v4H6z',
  power: 'M9 1 3 9h4l-1 6 7-9H9z',
  range: 'M1 8h14M1 8l3-3M1 8l3 3M15 8l-3-3M15 8l-3 3',
  damage: 'M2 14 13 3M9 3h4v4M3 10l3 3',
  time: 'M8 2a6 6 0 1 0 0 12A6 6 0 0 0 8 2ZM8 5v3.5l2.5 1.5',
  cap: 'M3 5h9v6H3zM12 7h2v2h-2z',
  hp: 'M8 2 2 4v4c0 3 2.5 5 6 6 3.5-1 6-3 6-6V4z',
  speed: 'M2 11a6 6 0 0 1 12 0M8 11l3-4',
  box: 'M2 5l6-3 6 3v6l-6 3-6-3zM2 5l6 3 6-3M8 8v6',
};

const ATTR_KIND: Record<number, string> = {
  50: 'fit',
  30: 'power',
  1153: 'fit',
  128: 'box',
  54: 'range',
  158: 'range',
  160: 'speed',
  97: 'cap',
  6: 'cap',
  73: 'time',
  20: 'speed',
  70: 'box',
};

const chargeIcon = computed(() => {
  if (!props.chargeTypeID) {
    return '';
  }
  try {
    return getImageUrl({ id: props.chargeTypeID, category: 'types', variation: 'icon', size: 64 });
  } catch {
    return '';
  }
});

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
  const list: { key: string; label: string; value: string; kind: string }[] = [];
  const number = (value: number, digits = 1) =>
    value.toLocaleString('en-US', { maximumFractionDigits: digits });
  const add = (attributeID: number, label: string, format: (value: number) => string) => {
    const value = attributes.value.get(attributeID);
    if (value !== undefined && value !== 0) {
      list.push({ key: label, label, value: format(value), kind: ATTR_KIND[attributeID] ?? 'dot' });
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
    list.push({ key: 'damageMultiplier', label: tip('damageMultiplier'), value: `${number(damageMultiplier, 2)}x`, kind: 'damage' });
  }
  if (rateOfFire > 0) {
    list.push({ key: 'rateOfFire', label: tip('rateOfFire'), value: `${number(rateOfFire / 1000, 2)} s`, kind: 'time' });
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
    list.push({ key: 'shieldBoost', label: tip('shieldBoost'), value: `${number(shieldBoost)} hp`, kind: 'hp' });
    if (cycle > 0) {
      list.push({ key: 'shieldBoostRate', label: tip('shieldBoostRate'), value: `${number(shieldBoost / cycle)} hp/s`, kind: 'hp' });
    }
  }
  if (armorRepair > 0) {
    list.push({ key: 'armorRepair', label: tip('armorRepair'), value: `${number(armorRepair)} hp`, kind: 'hp' });
    if (cycle > 0) {
      list.push({ key: 'armorRepairRate', label: tip('armorRepairRate'), value: `${number(armorRepair / cycle)} hp/s`, kind: 'hp' });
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
          kind: 'damage',
        });
      }
    }
    if (damageMultiplier > 0 && rateOfFire > 0) {
      const dps = (damageMultiplier * chargeDamage) / (rateOfFire / 1000);
      list.push({ key: 'dps', label: tip('chargeDps'), value: `${number(dps)} dps`, kind: 'damage' });
    }
  }

  if (list.length < 6 && typeVolume.value > 0) {
    list.push({ key: 'volume', label: tip('volume'), value: `${number(typeVolume.value, 2)} m³`, kind: 'box' });
  }
  if (list.length < 6 && typeMass.value > 0) {
    list.push({ key: 'mass', label: tip('mass'), value: `${number(typeMass.value)} kg`, kind: 'box' });
  }
  return list.slice(0, 10);
});
</script>

<style scoped>
.item-tip {
  width: max-content;
  max-width: min(360px, 86vw);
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
  flex: none;
}

.item-tip-name {
  flex: 1;
  min-width: 0;
  color: #f2f6f8;
  font-size: calc(var(--t-md) + 3px);
  font-weight: 700;
}

.item-tip-state {
  flex: none;
  align-self: flex-start;
  padding: 0 6px;
  border: 1px solid rgba(120, 140, 150, 0.35);
  color: #8fa0aa;
  font-size: calc(var(--t-sm) + 1px);
}

.item-tip-charge {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 10px;
  color: #cfd8de;
}

.item-tip-charge img {
  width: 32px;
  height: 32px;
  flex: none;
}

.item-tip-desc {
  margin: 8px 0 4px;
  color: #9fb0ba;
  line-height: 1.45;
  display: -webkit-box;
  -webkit-line-clamp: 3;
  line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.item-tip-attrs {
  display: flex;
  flex-direction: column;
  margin-top: 6px;
}

.item-tip-attr {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 5px 0;
  border-top: 1px solid rgba(80, 90, 96, 0.3);
  color: #a9b8c0;
}

.item-tip-glyph {
  width: 20px;
  height: 20px;
  flex: none;
  fill: none;
  stroke: #9fb0ba;
  stroke-width: 1.2;
  stroke-linejoin: round;
  stroke-linecap: round;
}

.item-tip-label {
  flex: 1;
  min-width: 0;
}

.item-tip-attr b {
  color: #e8eef2;
  white-space: nowrap;
}
</style>
