<template>
  <section class="panel">
    <header class="panel-head">
      <span class="panel-kicker">{{ $t('epoch.kicker') }}</span>
      <h1>{{ $t('epoch.title') }}</h1>
      <span class="spacer"></span>
      <n-switch v-model:value="locked" size="small">
        <template #checked-icon>
          <n-icon :component="Lock" />
        </template>
        <template #unchecked-icon>
          <n-icon :component="LockOpen" />
        </template>
      </n-switch>
      <DatePicker v-model="picked" />
    </header>

    <div class="panel-body epoch-body">
      <div class="epoch-head">
        <span class="epoch-clock num">
          <n-time :time="parseInt(ts) || now" time-zone="UTC" format="HH:mm:ss" />
          <span class="epoch-tz">UTC</span>
        </span>
        <Transition name="slide-fade">
          <n-button v-if="locked" text class="epoch-live" @click="goTo(now)">
            <template #icon>
              <NIcon><Clock /></NIcon>
            </template>
            {{ $t('epoch.live') }}
          </n-button>
        </Transition>
      </div>

      <div class="epoch-tools">
        <CopyToDiscord :timestamp="ts" />
        <TimeCalculator :timestamp="ts" />
      </div>

      <n-grid x-gap="12" y-gap="8" cols="1 s:2 m:3 l:5" responsive="screen">
        <n-grid-item>
          <TimeCard :timestamp="ts" timezone="UTC" :name="$t('epoch.UTC')" />
        </n-grid-item>
        <n-grid-item><TimeCard :timestamp="ts" :name="$t('epoch.local')" /></n-grid-item>
        <n-grid-item v-for="tz in timezones" :key="tz">
          <TimeCard :timezone="tz" :timestamp="ts" />
        </n-grid-item>
      </n-grid>
    </div>
  </section>
</template>

<script setup lang="ts">
import { Clock, Lock, LockOpen } from '@vicons/tabler';
import TimeCard from '@/components/Epoch/TimeCard.vue';
import TimeCalculator from '@/components/Epoch/TimeCalculator.vue';
import CopyToDiscord from '@/components/Epoch/CopyToDiscord.vue';
import { onMounted, onUnmounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import DatePicker from '@/components/Epoch/DatePicker.vue';

const timezones = [
  'US/Pacific',
  'US/Mountain',
  'US/Central',
  'US/Eastern',
  'Europe/London',
  'Europe/Brussels',
  'Europe/Sofia',
  'Australia/Sydney',
  'Europe/Moscow',
  'Asia/Shanghai',
];

const router = useRouter();
const { timestamp } = defineProps({
  timestamp: {
    type: String,
    required: false,
  },
});

const locked = ref<boolean>((timestamp ?? '') !== '');
const picked = ref<number>();
const now = ref<number>(Date.now());
const ts = ref<string>(now.value.toString());
const timer = ref<number>();

function goTo(time?: number) {
  locked.value = time !== undefined;
  if (time) {
    ts.value = time.toString();
  }

  const routeConfig =
    time !== undefined
      ? { name: 'epoch', params: { timestamp: Math.floor(time / 1000).toString() } }
      : { name: 'epoch', params: { timestamp: '' } };

  router.replace(routeConfig);
}

watch(
  () => timestamp,
  (newTs) => {
    picked.value = newTs ? parseInt(newTs) * 1000 : undefined;
  },
  { immediate: true },
);

watch(
  () => picked.value,
  (newPick) => {
    if (newPick) {
      goTo(newPick);
    }
  },
);

onMounted(() => {
  timer.value = setInterval(() => {
    now.value = Date.now();
    if (locked.value) {
      if (timestamp) {
        ts.value = (parseInt(timestamp) * 1000).toString();
      } else {
        goTo(now.value);
      }
    } else {
      ts.value = now.value.toString();
    }
  }, 100);
});

onUnmounted(() => {
  if (timer.value) {
    clearInterval(timer.value);
  }
});
</script>

<style lang="css" scoped>
.spacer {
  flex: 1;
}

.epoch-body {
  display: flex;
  flex-direction: column;
  gap: var(--s7);
}

.epoch-head {
  display: flex;
  align-items: center;
  gap: var(--s6);
  flex-wrap: wrap;
}

.epoch-clock {
  display: inline-flex;
  align-items: baseline;
  gap: var(--s4);
  font-size: var(--t-display);
  line-height: 1;
  letter-spacing: 0.04em;
  color: var(--text);
}

.epoch-tz {
  font-size: var(--t-sm);
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--muted);
}

.epoch-tools {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: var(--s6);
}

.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.2s ease;
}

.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}

.slide-fade-enter-active {
  transition: all 0.2s ease-out;
}

.slide-fade-leave-active {
  transition: all 0.2s cubic-bezier(1, 0.5, 0.8, 1);
}

.slide-fade-enter-from,
.slide-fade-leave-to {
  transform: translateX(20px);
  opacity: 0;
}
</style>
