<script setup lang="ts">
import { computed, shallowRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import { NButton, NPopover } from 'naive-ui';
import type { FitItem } from '@/core/capabilities/kills/types';
import { pickLocale } from '@/core/sde';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import { encodeEft, FIT_SLOT_KINDS, toEft } from '@/shared/fit/fit';
import { loadFit, type LoadedFit } from '@/shared/fit/load';
import TypeImage from '@/shared/type/TypeImage.vue';

/** 装配弹窗：桌面悬停、触屏点按打开；默认插槽是触发元素 */
const props = defineProps<{ shipTypeID: number; items: FitItem[]; name?: string }>();

const { t } = useI18n();
const router = useRouter();
const lang = computed(() => useLanguageStore().getShortLocale() ?? 'en');
const trigger = window.matchMedia?.('(hover: none)').matches ? 'click' : 'hover';

const loaded = shallowRef<LoadedFit>();
const failed = shallowRef(false);
const copied = shallowRef(false);
const show = shallowRef(false);

watch(
  () => [show.value, props.shipTypeID, props.items] as const,
  async ([open, ship, items]) => {
    if (!open) return;
    copied.value = false;
    failed.value = false;
    try {
      const result = await loadFit(ship, items);
      if (props.shipTypeID === ship && props.items === items) loaded.value = result;
    } catch {
      failed.value = true;
    }
  },
);

const nameOf = (id: number) => pickLocale(loaded.value?.types.get(id)?.name, lang.value) || `#${id}`;
const englishName = (id: number) => pickLocale(loaded.value?.types.get(id)?.name, 'en') || `#${id}`;

const sections = computed(() => {
  const slots = loaded.value?.fit.slots;
  return slots
    ? FIT_SLOT_KINDS.flatMap((kind) => (slots[kind].length ? [{ kind, lines: slots[kind] }] : []))
    : [];
});

const eft = () =>
  toEft(loaded.value!.fit, props.name ?? englishName(props.shipTypeID), englishName);

const copy = async () => {
  try {
    await navigator.clipboard.writeText(eft());
    copied.value = true;
  } catch {
    copied.value = false;
  }
};

const openInFitting = () => {
  const { href } = router.resolve({ name: 'fitting', query: { eft: encodeEft(eft()) } });
  window.open(href, '_blank', 'noopener');
};
</script>

<template>
  <NPopover v-model:show="show" :trigger="trigger" scrollable style="max-height: 70vh">
    <template #trigger>
      <slot />
    </template>
    <div class="fit-popover">
      <p class="fit-title">{{ nameOf(shipTypeID) }}</p>
      <p v-if="failed">{{ t('fitPopover.failed') }}</p>
      <p v-else-if="!loaded">{{ t('fitPopover.loading') }}</p>
      <template v-else>
        <template v-for="section in sections" :key="section.kind">
          <h4>{{ t(`fitPopover.slot.${section.kind}`) }}</h4>
          <ul>
            <li v-for="(line, index) in section.lines" :key="index">
              <TypeImage :typeid="line.typeID" class="fit-icon" />
              <span>
                <template v-if="line.count > 1">{{ line.count }}× </template>
                <router-link :to="{ name: 'types-showinfo', params: { typeid: line.typeID } }">
                  {{ nameOf(line.typeID) }}
                </router-link>
                <small v-if="line.chargeTypeID">
                  <router-link
                    :to="{ name: 'types-showinfo', params: { typeid: line.chargeTypeID } }"
                  >
                    {{ nameOf(line.chargeTypeID) }}
                  </router-link>
                </small>
              </span>
            </li>
          </ul>
        </template>
        <div class="fit-actions">
          <NButton size="small" class="fit-copy" @click="copy">
            {{ copied ? t('fitPopover.copied') : t('fitPopover.copyEft') }}
          </NButton>
          <NButton size="small" type="primary" class="fit-import" @click="openInFitting">
            {{ t('fitPopover.openInFitting') }}
          </NButton>
        </div>
      </template>
    </div>
  </NPopover>
</template>

<style scoped>
.fit-popover {
  min-width: 220px;
  max-width: 320px;
}
.fit-title {
  margin: 0;
  font-weight: 600;
}
h4 {
  margin: 8px 0 2px;
  font-size: 12px;
  opacity: 0.7;
}
ul {
  margin: 0;
  padding: 0;
  list-style: none;
}
li {
  display: flex;
  align-items: center;
  gap: 6px;
}
small {
  display: block;
  opacity: 0.7;
}
.fit-icon {
  width: 20px;
  height: 20px;
  flex: none;
}
.fit-actions {
  display: flex;
  gap: 8px;
  margin-top: 10px;
}
</style>
