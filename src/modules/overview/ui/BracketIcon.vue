<template>
  <svg
    viewBox="0 0 16 16"
    width="16"
    height="16"
    fill="none"
    stroke="currentColor"
    aria-hidden="true"
  >
    <path :d="PATHS[shape]" stroke-width="1.4" />
  </svg>
</template>

<script setup lang="ts">
import type { BracketShape } from '@/modules/overview/domain/preview';

/** 自己画的示意图形，不是客户端的图标 */
defineProps<{ shape: BracketShape }>();

const PATHS: Record<BracketShape, string> = {
  ship: 'M8 3 L13 12 L8 9.5 L3 12 Z',
  capital: 'M8 1 L14 9 L8 7 L2 9 Z M3 13 L8 10.5 L13 13',
  pod: 'M8 4 A4 4 0 1 0 8 12 A4 4 0 1 0 8 4 M8 7.5 V8.5',
  drone: 'M4 4 L12 12 M12 4 L4 12',
  npc: 'M8 3 L13 8 L8 13 L3 8 Z',
  wreck: 'M3 12 L8 4 L13 12 Z',
  gate: 'M3 3 H13 V13 H3 Z M6 6 H10 V10 H6 Z',
  station: 'M2 5 H14 V11 H2 Z',
  structure: 'M8 2 L14 6 V13 H2 V6 Z',
  planet: 'M8 2 A6 6 0 1 0 8 14 A6 6 0 1 0 8 2',
  rock: 'M4 5 L9 3 L13 7 L11 13 L5 12 Z',
  beacon: 'M8 2 V14 M2 8 H14',
};
</script>
