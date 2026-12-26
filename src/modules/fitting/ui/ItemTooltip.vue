<template>
  <div class="item-tip" data-own-names>
    <div class="item-tip-head">
      <img :src="icon" alt="" />
      <a class="item-tip-name" :href="typeHref" target="_blank" rel="noopener" @click.stop
        >{{ name
        }}<small v-for="own in originalsOf(name)" :key="own" class="item-tip-original">{{
          own
        }}</small></a
      >
      <span v-if="stateLabel" class="item-tip-state">{{ stateLabel }}</span>
    </div>

    <div v-if="baseName" class="item-tip-base">
      {{ baseName
      }}<small v-for="own in originalsOf(baseName)" :key="own" class="item-tip-original">{{
        own
      }}</small>
    </div>

    <div v-if="chargeName" class="item-tip-charge">
      <img v-if="chargeIcon" :src="chargeIcon" alt="" />
      <span>
        {{ chargeName }}{{ chargeLoad
        }}<small v-for="own in originalsOf(chargeName)" :key="own" class="item-tip-original">{{
          own
        }}</small>
      </span>
    </div>

    <div v-if="warning" class="item-tip-note">{{ warning }}</div>
    <div v-if="note" class="item-tip-note">{{ note }}</div>

    <div v-if="attrs.length > 0" class="item-tip-attrs">
      <span v-if="resources.length > 0" class="item-tip-attr is-resources">
        <span v-for="attr in resources" :key="attr.key" class="item-tip-resource">
          <img class="item-tip-icon" :src="attrIcon(attr)" alt="" />
          <span class="item-tip-label is-hidden">{{ attr.label }}</span>
          <b class="num">{{ attr.value }}</b>
        </span>
      </span>
      <span v-for="attr in rest" :key="attr.key" class="item-tip-attr">
        <img v-if="attrIcon(attr)" class="item-tip-icon" :src="attrIcon(attr)" alt="" />
        <i v-else class="item-tip-icon is-none" aria-hidden="true"></i>
        <span class="item-tip-label">{{ attr.label }}</span>
        <b class="num">{{ attr.value }}</b>
      </span>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import type { FitItem } from '@eveshipfit/dogma-engine';
import { useRouter } from 'vue-router';
import { getImageUrl } from '@/core/images';
import {
  getDogmaAttributes,
  getDogmaEffect,
  getDogmaUnits,
  getType,
  getTypeDogma,
  pickLocale,
  type SdeDogmaEffect,
  type SdeTypeDogma,
} from '@/core/sde';
import { originalNames } from '@/core/sde/officialNames';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import { getUiIconUrl } from '@/core/sde/uiIcon';
import { clientArtUrl } from './clientArt';
import { RESOURCE_ROWS, buildTooltipRows, mutatedDogma, type TipRow } from './tooltipModel';

const props = defineProps<{
  typeID: number;
  chargeTypeID?: number;
  stateLabel?: string;
  /** 弹药名后面的装载量 */
  chargeLoad?: string;
  /** 装配不合规的说明 */
  warning?: string;
  /** 突变装备：基础装备和随机到的数值 */
  mutation?: FitItem['mutation'];
  /** 另外要说明的一句话（例如槽位顺序的热量损失） */
  note?: string;
}>();

const i18n = useI18n();
const router = useRouter();
const langStore = useLanguageStore();
const lang = computed(() => langStore.getNameLang());
/** 数字格式和说明文字跟随界面语言 */
const uiLang = computed(() => langStore.getShortLocale() ?? 'en');

/** “重要名称”显示英文时，原文写在名称下面 */
const originalsOf = (english: string): string[] =>
  lang.value === 'en' ? originalNames(english, uiLang.value) : [];

const name = ref('');
const baseName = ref('');
const chargeName = ref('');
const attrs = ref<TipRow[]>([]);

/** 物品详情页，新窗口打开 */
const typeHref = computed(
  () => router.resolve({ name: 'types-showinfo', params: { typeid: props.typeID } }).href,
);

const resources = computed(() => attrs.value.filter((row) => RESOURCE_ROWS.has(row.key)));
const rest = computed(() => attrs.value.filter((row) => !RESOURCE_ROWS.has(row.key)));

/** 游戏里这个属性的图标；DPS 不是 SDE 属性，用装配窗口的火力图标 */
const attrIcon = (row: TipRow): string | undefined =>
  row.key === 'dps' ? clientArtUrl('turretdps') : getUiIconUrl(row.iconID);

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

const loadEffects = (dogma?: SdeTypeDogma): Promise<(SdeDogmaEffect | undefined)[]> =>
  Promise.all(
    (dogma?.dogmaEffects ?? []).map((entry) =>
      getDogmaEffect(entry.effectID).catch(() => undefined),
    ),
  );

const reload = async () => {
  const typeID = props.typeID;
  const chargeTypeID = props.chargeTypeID;
  const mutation = props.mutation;
  const [type, ownDogma, charge, chargeDogma, attributes, units, base, baseDogma] =
    await Promise.all([
      loadType(typeID),
      getTypeDogma(typeID).catch(() => undefined),
      chargeTypeID ? loadType(chargeTypeID) : undefined,
      chargeTypeID ? getTypeDogma(chargeTypeID).catch(() => undefined) : undefined,
      getDogmaAttributes().catch(() => new Map()),
      getDogmaUnits().catch(() => new Map()),
      mutation ? loadType(mutation.base) : undefined,
      mutation ? getTypeDogma(mutation.base).catch(() => undefined) : undefined,
    ]);
  const dogma = mutation ? mutatedDogma(ownDogma, baseDogma, mutation) : ownDogma;
  const effects = await loadEffects(dogma);
  if (
    typeID !== props.typeID ||
    chargeTypeID !== props.chargeTypeID ||
    mutation !== props.mutation
  ) {
    return;
  }
  name.value = type ? pickLocale(type.name, lang.value) : String(typeID);
  baseName.value = base ? pickLocale(base.name, lang.value) : '';
  chargeName.value = chargeTypeID
    ? charge
      ? pickLocale(charge.name, lang.value)
      : String(chargeTypeID)
    : '';
  attrs.value = buildTooltipRows(
    { dogma, effects, chargeDogma },
    {
      attributes,
      units,
      lang: uiLang.value,
      dpsLabel: i18n.t('fitting.tooltip.chargeDps'),
    },
  );
};

watch(
  () => [props.typeID, props.chargeTypeID, props.mutation, lang.value, uiLang.value],
  () => void reload(),
  { immediate: true },
);
</script>

<style scoped>
.item-tip-note {
  max-width: 260px;
  color: var(--warn);
  font-size: var(--t-sm);
}

.item-tip {
  width: max-content;
  max-width: min(360px, 86vw, 100%);
  font-family: var(--font-ui);
  font-size: calc(var(--t-md) + 2px);
  color: #cfd8de;
}

.item-tip-original {
  display: block;
  color: var(--muted);
  font-size: var(--t-md);
  font-weight: 400;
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
  text-decoration: none;
  font-size: calc(var(--t-md) + 3px);
  font-weight: 700;
}

.item-tip-name:hover {
  color: var(--accent);
  text-decoration: underline;
}

.item-tip-state {
  flex: none;
  align-self: flex-start;
  padding: 0 6px;
  border: 1px solid rgba(120, 140, 150, 0.35);
  color: #8fa0aa;
  font-size: calc(var(--t-sm) + 1px);
}

.item-tip-base {
  margin-top: 4px;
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

.item-tip-icon {
  width: 22px;
  height: 22px;
  flex: none;
  object-fit: contain;
}

.item-tip-attr.is-resources {
  gap: 20px;
}

.item-tip-resource {
  position: relative;
  display: flex;
  align-items: center;
  gap: 6px;
}

/* 只给读屏 */
.item-tip-label.is-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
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
