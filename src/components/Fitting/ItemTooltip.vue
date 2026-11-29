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
  attributes.value = new Map(
    (dogma?.dogmaAttributes ?? []).map((entry) => [entry.attributeID, entry.value]),
  );

  if (props.chargeTypeID) {
    const charge = await loadType(props.chargeTypeID);
    chargeName.value = charge ? pickLocale(charge.name, lang.value) : String(props.chargeTypeID);
  } else {
    chargeName.value = '';
  }
};

watch(() => [props.typeID, props.chargeTypeID], () => void reload(), { immediate: true });

const attrs = computed(() => {
  const list: { key: string; label: string; value: string }[] = [];
  const add = (attributeID: number, label: string, suffix = '') => {
    const value = attributes.value.get(attributeID);
    if (value !== undefined && value !== 0) {
      list.push({ key: label, label, value: `${value.toLocaleString('en-US', { maximumFractionDigits: 1 })}${suffix}` });
    }
  };
  add(50, 'CPU');
  add(30, 'Power', ' MW');
  add(1153, 'Calibration');
  add(128, 'Charge size');
  return list.slice(0, 6);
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
