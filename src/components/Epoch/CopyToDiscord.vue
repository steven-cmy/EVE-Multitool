<template>
  <n-popover>
    <template #trigger>
      <n-button text :disabled="tsMs === undefined">
        <template #icon>
          <NIcon>
            <Code />
          </NIcon>
        </template>
        {{ $t('epoch.copyDiscord') }}
      </n-button>
    </template>
    <n-flex v-for="format in discordTimestampFormats" :key="format.code">
      <n-button text icon-placement="right" @click="discordCopy(format.code)">
        <template v-if="tsMs !== undefined">
          <n-time :time="tsMs" :to="now" type="relative" v-if="format.code === 'R'" />
          <n-time :time="tsMs" :format="format.format" v-else />
        </template>
        <span v-else>—</span>
        <template #icon>
          <NIcon>
            <Copy />
          </NIcon>
        </template>
      </n-button>
    </n-flex>
  </n-popover>
</template>
<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { Code, Copy } from '@vicons/tabler';

const now = ref<number>(Date.now());
const timer = ref<number>();

const { timestamp } = defineProps({
  timestamp: {
    type: String,
    required: true,
  },
});

/** 无效时间戳（NaN / 空）时返回 undefined，避免 n-time 抛 Invalid time value */
const tsMs = computed(() => {
  const parsed = Number(timestamp);
  return Number.isFinite(parsed) ? parsed : undefined;
});

const discordTimestampFormats = [
  { code: 't', format: 'HH:mm' },
  { code: 'T', format: 'HH:mm:ss' },
  { code: 'd', format: 'P' },
  { code: 'D', format: 'PP' },
  { code: 'f', format: 'PP HH:mm' },
  { code: 'F', format: 'PPPP HH:mm' },
  { code: 'R', format: 'relative' },
];

async function discordCopy(style: string) {
  if (tsMs.value === undefined) {
    return;
  }
  const value = `<t:${Math.floor(tsMs.value / 1000).toString()}:${style}>`;
  try {
    await navigator.clipboard.writeText(value);
  } catch (error) {
    console.warn('[epoch] clipboard write failed:', error);
  }
}

onMounted(() => {
  timer.value = window.setInterval(() => {
    now.value = Date.now();
  }, 1000);
});

onUnmounted(() => {
  if (timer.value) {
    clearInterval(timer.value);
  }
});
</script>
