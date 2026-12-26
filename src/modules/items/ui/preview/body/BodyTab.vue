<script setup lang="ts">
import { computed, useTemplateRef } from 'vue';
import { pickLocale, type SdeType } from '@/core/sde';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import { useFillBelow } from '../fillBelow';
import BodyPreview from './BodyPreview.vue';

/** 物品页的恒星预览 */
const props = defineProps<{ type: SdeType }>();
const langStore = useLanguageStore();
const name = computed(() => pickLocale(props.type.name, langStore.getNameLang()));
const height = useFillBelow(useTemplateRef<HTMLElement>('box'), 240);
</script>

<template>
  <div ref="box" :style="{ height: `${height}px` }">
    <BodyPreview :name="name" :graphic-id="type.graphicID!" />
  </div>
</template>
