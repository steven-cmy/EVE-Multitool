<template>
  <div class="time-card">
    <span class="time-card-label">{{ label }}</span>
    <span v-if="now !== undefined" class="time-card-clock num">
      <n-time :time-zone="timezone" :time="now" format="HH:mm:ss" />
    </span>
    <span v-else class="time-card-clock num">—</span>
    <span v-if="now !== undefined" class="time-card-date">
      <n-time :time-zone="timezone" :time="now" format="PPPP BBBBB" />
    </span>
    <span v-else class="time-card-date">—</span>
  </div>
</template>
<script setup lang="ts">
import { computed, ref, toRefs, watch } from 'vue';
import { useLanguageStore } from '@/core/settings/LanguageStore';

const props = defineProps({
  timestamp: {
    type: String,
    required: true,
  },
  timezone: {
    type: String,
    required: false,
  },
  name: {
    type: String,
    required: false,
  },
});
const { timestamp, timezone } = toRefs(props);
const langStore = useLanguageStore();
const now = ref<number>();
const longName = computed(() => getTimezoneDisplayName());
const shortName = computed(() => getTimezoneDisplayName('short'));
const label = computed(() => {
  const base = props.name || longName.value || '';
  const suffix = shortName.value ? ` (${shortName.value})` : '';
  return `${base}${suffix}`;
});

watch(
  timestamp,
  (newTs) => {
    const parsed = Number(newTs);
    now.value = Number.isFinite(parsed) ? parsed : undefined;
  },
  { immediate: true },
);

function getTimezoneDisplayName(
  style: 'long' | 'short' | 'shortOffset' | 'longOffset' | 'shortGeneric' | 'longGeneric' = 'long',
  timeZoneCode: string | undefined = timezone?.value,
  locale = langStore.getShortLocale() ?? 'en',
) {
  try {
    const formatter = new Intl.DateTimeFormat(locale, {
      timeZone: timeZoneCode,
      timeZoneName: style,
    });

    return (
      formatter.formatToParts(new Date()).find((part) => part.type === 'timeZoneName')?.value ||
      timeZoneCode
    );
  } catch {
    return timeZoneCode;
  }
}
</script>
<style lang="css" scoped>
.time-card {
  display: flex;
  flex-direction: column;
  gap: var(--s4);
  height: 100%;
  padding: var(--s6);
  background: var(--panel-inset);
  border: 1px solid var(--line);
  border-radius: var(--radius);
  min-width: 0;
}

.time-card-label {
  font-size: var(--t-sm);
  color: var(--muted);
  line-height: 1.35;
  min-height: 2.4em;
  overflow-wrap: anywhere;
}

.time-card-clock {
  font-size: var(--t-xl);
  font-weight: 600;
  letter-spacing: 0.02em;
  color: var(--text);
  font-variant-numeric: tabular-nums;
}

.time-card-date {
  font-size: var(--t-md);
  color: var(--text-soft);
  font-variant-numeric: tabular-nums;
}
</style>
