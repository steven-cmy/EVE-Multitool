<template>
  <section class="panel">
    <header class="panel-head">
      <span class="panel-kicker">{{ $t('epoch.kicker') }}</span>
      <h1>{{ $t('epoch.title') }}</h1>
    </header>

    <div class="panel-body epoch-body">
      <div class="epoch-head">
        <span class="epoch-clock num">
          <n-time :time="clockTime" time-zone="UTC" format="HH:mm:ss" />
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
        <div class="epoch-controls">
          <n-switch v-model:value="locked" size="small">
            <template #checked-icon>
              <n-icon :component="Lock" />
            </template>
            <template #unchecked-icon>
              <n-icon :component="LockOpen" />
            </template>
          </n-switch>
          <DatePicker v-model="picked" />
        </div>
      </div>

      <div class="epoch-tools">
        <CopyToDiscord :timestamp="ts" />
        <TimeCalculator @apply="applyDelta" />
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
import TimeCard from '@/modules/epoch/ui/TimeCard.vue';
import TimeCalculator from '@/modules/epoch/ui/TimeCalculator.vue';
import CopyToDiscord from '@/modules/epoch/ui/CopyToDiscord.vue';
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import DatePicker from '@/modules/epoch/ui/DatePicker.vue';
import {
  applyDelta as applyTimeDelta,
  parseSeconds,
  type TimeDelta,
} from '@/modules/epoch/domain/time';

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

const now = ref<number>(Date.now());
/** 路由参数解析出的秒级时间戳；无效/缺失时为 undefined */
const seconds = computed(() => parseSeconds(timestamp));
const locked = ref<boolean>(seconds.value !== undefined);
const picked = ref<number>();
const ts = ref<string>(((seconds.value ?? Math.floor(now.value / 1000)) * 1000).toString());
const timer = ref<number>();

/** 头部时钟显示用：ts 是毫秒字符串，无效时回退到 now（但 0 必须保留） */
const clockTime = computed(() => {
  const value = Number(ts.value);
  return Number.isFinite(value) ? value : now.value;
});

function goTo(time?: number) {
  locked.value = time !== undefined;
  if (time !== undefined) {
    ts.value = time.toString();
  }

  router.replace({
    name: 'epoch',
    params: { timestamp: time !== undefined ? Math.floor(time / 1000).toString() : '' },
  });
}

/** 计算器加减：同步更新 ts，再写路由，避免连点时按旧值计算 */
function applyDelta(delta: TimeDelta) {
  const baseMs = Number(ts.value);
  const baseSeconds = Number.isFinite(baseMs)
    ? Math.floor(baseMs / 1000)
    : Math.floor(now.value / 1000);

  const target = applyTimeDelta(baseSeconds, delta);
  if (!Number.isFinite(target)) {
    console.warn('[epoch] time delta out of range, ignoring', { baseSeconds, delta });
    return;
  }

  ts.value = (target * 1000).toString();
  locked.value = true;
  router.push({ name: 'epoch', params: { timestamp: target.toString() } });
}

watch(
  () => timestamp,
  (raw) => {
    const parsed = parseSeconds(raw);
    picked.value = parsed !== undefined ? parsed * 1000 : undefined;

    if (raw !== undefined && raw !== '' && parsed === undefined) {
      console.warn('[epoch] invalid timestamp parameter, falling back to live clock:', raw);
      goTo(undefined);
    }
  },
  { immediate: true },
);

watch(
  () => picked.value,
  (newPick) => {
    if (newPick !== undefined && newPick !== null) {
      goTo(newPick);
    }
  },
);

// 关闭「锁定」时同步清理 URL，避免刷新后又回到旧时间
watch(locked, (value) => {
  if (!value) {
    goTo(undefined);
  }
});

onMounted(() => {
  timer.value = window.setInterval(() => {
    now.value = Date.now();
    if (locked.value) {
      const routeSeconds = seconds.value;
      if (routeSeconds !== undefined) {
        ts.value = (routeSeconds * 1000).toString();
      } else {
        goTo(now.value);
      }
    } else {
      ts.value = now.value.toString();
    }
  }, 1000);
});

onUnmounted(() => {
  if (timer.value) {
    clearInterval(timer.value);
  }
});
</script>

<style lang="css" scoped>
.epoch-controls {
  display: flex;
  align-items: center;
  gap: var(--s4);
  margin-left: auto;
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
