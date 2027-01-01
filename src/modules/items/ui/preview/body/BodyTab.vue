<script setup lang="ts">
import HelpHint from '@/shared/ui/HelpHint.vue';
import { computed, shallowRef, useTemplateRef, watch } from 'vue';
import { pickLocale, type SdeType } from '@/core/sde';
import { getSdeRecord } from '@/core/sde/queries';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import { useFillBelow } from '../fillBelow';
import type { BodyLook } from './bodyApi';
import BodyPreview from './BodyPreview.vue';
import { hasSample, MOON_SAMPLES, PLANET_SAMPLES, SAMPLE_STAR } from './samples';

/** 物品页的恒星、行星、卫星预览 */
const props = defineProps<{ type: SdeType }>();
const langStore = useLanguageStore();
const name = computed(() => pickLocale(props.type.name, langStore.getNameLang()));
const height = useFillBelow(useTemplateRef<HTMLElement>('box'), 240);

const sample = computed(() => hasSample(props.type.typeID));
const look = shallowRef<BodyLook>();
const failed = shallowRef(false);
const load = async () => {
  const { typeID, graphicID } = props.type;
  look.value = undefined;
  failed.value = false;
  if (!sample.value) {
    look.value = { recipe: graphicID! };
    return;
  }
  const planet = PLANET_SAMPLES[typeID];
  const found = await (
    planet ? getSdeRecord('mapPlanets', planet) : getSdeRecord('mapMoons', MOON_SAMPLES[typeID]!)
  ).catch(() => undefined);
  if (typeID !== props.type.typeID) return;
  const attributes = found?.attributes;
  if (!attributes?.shaderPreset) {
    failed.value = true;
    return;
  }
  look.value = {
    recipe: attributes.shaderPreset,
    heights: [attributes.heightMap1, attributes.heightMap2],
    star: SAMPLE_STAR,
    populated: attributes.population,
    seed: planet ?? MOON_SAMPLES[typeID],
  };
};
watch(() => props.type.typeID, load, { immediate: true });
</script>

<template>
  <div>
    <p v-if="sample" class="note">
      {{ $t('types.preview.bodySampleShort') }}
      <HelpHint :label="$t('help.about')">{{ $t('types.preview.bodySample') }}</HelpHint>
    </p>
    <div ref="box" :style="{ height: `${height}px` }">
      <BodyPreview v-if="look" :name="name" :look="look" />
      <div v-else-if="failed" role="alert">
        <p>{{ $t('types.loadFailed') }}</p>
        <n-button size="small" @click="load">{{ $t('types.retry') }}</n-button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.note {
  margin: 0 0 var(--s2);
  color: var(--muted);
}
</style>
