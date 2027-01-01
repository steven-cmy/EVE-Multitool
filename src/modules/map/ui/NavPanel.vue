<template>
  <div v-if="state && view" ref="root" class="nav" data-test="nav-panel">
    <header>
      <strong>{{ $t(state.arrivedAt ? 'map.nav.arrived' : 'map.nav.active') }}</strong>
      <span class="muted">{{ pilot?.name }}</span>
      <n-button size="small" class="end" data-test="nav-stop" @click="stop">{{
        $t(state.arrivedAt ? 'map.nav.close' : 'map.nav.stop')
      }}</n-button>
    </header>

    <p v-if="state.arrivedAt" data-test="nav-arrived">
      {{
        $t('map.nav.took', {
          system: nameOf(goal),
          time: clock((state.arrivedAt - state.startedAt) / 1000),
        })
      }}
    </p>
    <template v-else>
      <div v-if="trouble === 'auth'" role="alert" class="note">
        <p>{{ $t('map.nav.trouble.auth') }}</p>
        <AuthHint
          :scopes="needed"
          :reason="$t('map.auth.nav')"
          :character-id="character"
          refused
        />
      </div>
      <p v-else-if="trouble" role="alert" class="note" data-test="nav-trouble">
        {{ $t(`map.nav.trouble.${trouble}`) }}
      </p>
      <div v-else-if="suspended" role="alert" class="note" data-test="nav-suspended">
        <p>{{ $t('map.nav.suspended') }}</p>
        <n-button size="small" @click="resume">{{ $t('map.nav.resume') }}</n-button>
      </div>
      <p v-else-if="!online" role="alert" class="note" data-test="nav-offline">
        {{ $t('map.nav.offline') }}
      </p>

      <div v-if="state.away !== undefined" role="alert" class="note" data-test="nav-away">
        <p>{{ $t('map.nav.away', { system: nameOf(state.away) }) }}</p>
        <n-space size="small">
          <n-button size="small" type="primary" :loading="working" @click="replan()">{{
            $t('map.nav.replan')
          }}</n-button>
          <n-button size="small" :disabled="working" data-test="nav-back" @click="goBack">{{
            $t('map.nav.goBack')
          }}</n-button>
        </n-space>
      </div>

      <section v-else class="next" :class="view.step?.kind" data-test="nav-next">
        <span class="muted">{{
          $t(view.step?.kind === 'jump' ? 'map.nav.nextJump' : 'map.nav.nextGate', {
            ly: view.step?.lightYears.toFixed(2),
          })
        }}</span>
        <button type="button" class="target" @click="emit('select', view.step!.to)">
          <SecurityTag :security="universe.systems.get(view.step!.to)?.security ?? 0" />
          {{ nameOf(view.step!.to) }}
        </button>
        <span class="count num" role="timer" data-test="nav-count">{{ countdown }}</span>
        <span class="muted">{{ hint }}</span>
      </section>

      <dl class="figures">
        <!-- 不在路线上时，回去要多久还不知道 -->
        <template v-if="state.away === undefined">
          <div>
            <dt>{{ $t('map.nav.remaining') }}</dt>
            <dd class="num" data-test="nav-remaining">{{ duration(view.remaining) }}</dd>
          </div>
          <div>
            <dt>{{ $t('map.nav.eta') }}</dt>
            <dd class="num" data-test="nav-eta">
              {{ timeOf(now + view.remaining * 1000) }}
              <span class="muted small">EVE {{ timeOf(now + view.remaining * 1000, 'UTC') }}</span>
            </dd>
          </div>
        </template>
        <template v-if="hasJump || view.cooldown || view.fatigue">
          <div>
            <dt>{{ $t('map.nav.cooldown') }}</dt>
            <dd class="num" data-test="nav-cooldown">{{ clock(view.cooldown) }}</dd>
          </div>
          <div>
            <dt>{{ $t('map.nav.fatigue') }}</dt>
            <dd class="num">{{ clock(view.fatigue) }}</dd>
          </div>
        </template>
      </dl>
      <p v-if="view.cooldown || view.fatigue" class="muted small">
        {{ $t(state.timer.esi ? 'map.nav.timerEsi' : 'map.nav.timerGuess') }}
      </p>
      <p v-if="gates" class="small" data-test="nav-pace">
        {{ $t(`map.nav.pace.${state.pace ?? 'unknown'}`) }}
      </p>

      <div v-if="otherShip" role="alert" class="note" data-test="nav-ship">
        <p>
          <i18n-t keypath="map.nav.otherShip" scope="global">
            <template #now
              ><TypeLabel :type-id="otherShip" :name="shipNames.get(otherShip) ?? '…'"
            /></template>
            <template #planned
              ><TypeLabel :type-id="state.ship" :name="shipNames.get(state.ship) ?? '…'"
            /></template>
          </i18n-t>
        </p>
        <n-button size="small" :loading="working" @click="replan(otherShip)">{{
          $t('map.nav.useShip')
        }}</n-button>
      </div>
      <p v-if="failure" role="alert" data-test="nav-failure">
        {{ $t(`map.nav.failure.${failure}`) }}
      </p>

      <section v-if="hot.length" role="alert" class="note" data-test="nav-camps">
        <p>
          <strong>{{ $t('map.nav.camps', { count: gatesOf(hot) }) }}</strong>
          <template v-if="fresh"> {{ $t('map.nav.campsNew') }}</template>
        </p>
        <CampList
          :bubbles="bubbles"
          :camps="hot"
          :universe="universe"
          :now="camps.now.value"
          @select="(id) => emit('select', id)"
        />
        <n-button size="small" :loading="working" data-test="nav-detour" @click="detour">{{
          $t('map.nav.detour')
        }}</n-button>
      </section>
      <details v-if="mild.length">
        <summary>{{ $t('map.nav.campsMild', { count: gatesOf(mild) }) }}</summary>
        <CampList
          :bubbles="bubbles"
          :camps="mild"
          :universe="universe"
          :now="camps.now.value"
          @select="(id) => emit('select', id)"
        />
      </details>

      <template v-if="run.length">
        <p class="small">{{ $t('map.nav.waypoints') }}</p>
        <SendWaypoints :targets="run" />
      </template>

      <details>
        <summary data-test="nav-list">
          {{ $t('map.nav.list', { gates, jumps: ahead.length - gates }) }}
        </summary>
        <ol>
          <li v-for="(step, index) in ahead" :key="index" :class="step.kind">
            <SystemLine
              :system="universe.systems.get(step.to)"
              :universe="universe"
              @select="(id) => emit('select', id)"
            />
            <span v-if="step.kind === 'jump'" class="muted small">{{ $t('map.route.jump') }}</span>
          </li>
        </ol>
      </details>
      <p class="muted small">{{ $t('map.nav.estimate') }}<HelpHint :label="$t('help.about')">{{ $t('map.nav.note') }}</HelpHint></p>
    </template>
  </div>
</template>

<script setup lang="ts">
import HelpHint from '@/shared/ui/HelpHint.vue';
import { computed, onMounted, ref, shallowRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { pickLocale } from '@/core/sde/locale';
import { getType } from '@/core/sde/queries';
import type { Universe } from '@/shared/route/universe';
import AuthHint from '@/shared/auth/AuthHint.vue';
import TypeLabel from '@/shared/type/TypeLabel.vue';
import { atLeast, CAMP_KINDS, campsOnPath, type GateCamp } from '../domain/camps';
import { nodeAt } from '../domain/navigation';
import CampList from './CampList.vue';
import SecurityTag from './SecurityTag.vue';
import SendWaypoints from './SendWaypoints.vue';
import SystemLine from './SystemLine.vue';
import { useDuration } from './useDuration';
import type { GateCampsState } from './useGateCamps';
import type { Navigation } from './useNavigation';

/** 导航中：下一个星系、倒计时、剩余和到达时间，和需要用户决定的事 */
const props = defineProps<{
  nav: Navigation;
  universe: Universe;
  camps: GateCampsState;
  lang: string;
  /** 因海盗入侵可以放拦截泡泡的低安 */
  bubbles?: ReadonlySet<number>;
}>();
const emit = defineEmits<{ select: [id: number] }>();
const {
  state,
  outlook: view,
  now,
  pilot,
  character,
  needed,
  online,
  suspended,
  trouble,
  working,
  failure,
  otherShip,
  ahead,
  stop,
  replan,
  goBack,
  resume,
} = props.nav;
const { settings } = props.camps;
const i18n = useI18n();
const duration = useDuration();
const nameOf = (id: number) => props.universe.systems.get(id)?.name ?? String(id);
const goal = computed(() => nodeAt(state.value!.steps, state.value!.steps.length));
const gates = computed(() => ahead.value.filter((step) => step.kind === 'gate').length);
const hasJump = computed(() => gates.value < ahead.value.length);

/** 倒计时写成 分:秒 */
const clock = (seconds: number) => {
  const total = Math.max(0, Math.ceil(seconds));
  const pad = (value: number) => String(value).padStart(2, '0');
  const [hours, minutes] = [Math.floor(total / 3600), Math.floor(total / 60) % 60];
  return hours ? `${hours}:${pad(minutes)}:${pad(total % 60)}` : `${minutes}:${pad(total % 60)}`;
};
const timeOf = (ms: number, timeZone?: string) =>
  new Intl.DateTimeFormat(i18n.locale.value, {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone,
  }).format(ms);

/** 停靠、离线时不计时 */
const idle = computed(() => state.value!.docked || !online.value);
const countdown = computed(() => {
  const { phase, left, over } = view.value!;
  if (phase === 'ready' && !idle.value) return i18n.t('map.nav.ready');
  return over ? `+${clock(over)}` : clock(left);
});
const hint = computed(() => {
  const { phase, over, resting } = view.value!;
  if (phase === 'wait') return i18n.t(resting ? 'map.nav.resting' : 'map.nav.cooling');
  if (idle.value) return i18n.t('map.nav.docked');
  if (phase === 'ready') return '';
  return i18n.t(over ? 'map.nav.over' : 'map.nav.left');
});

// ---- 前方的堵门 ----
const onRoute = computed(() => {
  const path = ahead.value.flatMap((step) =>
    step.kind === 'gate' ? campsOnPath(props.camps.routeCamps.value, [step.from, step.to]) : [],
  );
  const wanted = new Set(path);
  return props.camps.routeCamps.value.filter((camp) => wanted.has(camp));
});
/** 热度“中”以上的才提醒，和默认避开的一致；更低的收在下面，不打扰 */
const hot = computed(() => onRoute.value.filter((camp) => atLeast(camp.heat, 'medium')));
const mild = computed(() => onRoute.value.filter((camp) => !atLeast(camp.heat, 'medium')));
const gatesOf = (camps: readonly GateCamp[]) => new Set(camps.map((camp) => camp.gateId)).size;
const fresh = computed(() => hot.value.some((camp) => camp.lastAt * 1000 > state.value!.startedAt));
const detour = () => {
  settings.avoid = [...CAMP_KINDS];
  void replan();
};

/** 接下来连着过门的星系：发到游戏里，自动导航才会走同一条路 */
const run = computed(() => {
  const end = ahead.value.findIndex((step) => step.kind === 'jump');
  return ahead.value.slice(0, end < 0 ? undefined : end).map((step) => step.to);
});

const shipName = async (id: number, lang: string) =>
  pickLocale((await getType(id).catch(() => undefined))?.name, lang) || String(id);
const shipNames = shallowRef<ReadonlyMap<number, string>>(new Map());
watch(
  [otherShip, () => state.value?.ship, () => props.lang],
  async ([other, planned, lang]) => {
    if (!other || !planned) return;
    const [flown, used] = await Promise.all([shipName(other, lang), shipName(planned, lang)]);
    shipNames.value = new Map([
      [other, flown],
      [planned, used],
    ]);
  },
  { immediate: true },
);

// 窄屏上面板在图的下面
const root = ref<HTMLElement>();
onMounted(() => root.value?.scrollIntoView?.({ block: 'nearest' }));
</script>

<style scoped>
.nav {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
}
.nav p {
  margin: 0;
}
header {
  display: flex;
  gap: var(--s2);
  align-items: center;
}
.end {
  margin-left: auto;
}
.next {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  padding: var(--s2);
  border-left: 4px solid #35e0ff;
  background: var(--surface-1, transparent);
}
/* 和图上的颜色一致 */
.next.jump {
  border-left-color: #ff9f43;
}
.target {
  background: none;
  border: 0;
  padding: 0;
  color: inherit;
  cursor: pointer;
  font-size: 24px;
  font-weight: 600;
  text-align: left;
}
.count {
  font-size: 36px;
  font-weight: 600;
  line-height: 1.2;
}
.figures {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: var(--s2);
  margin: 0;
}
.figures dt {
  color: var(--muted);
  font-size: var(--t-sm);
}
.figures dd {
  margin: 0;
  font-size: 18px;
}
.note {
  padding: var(--s2);
  border-left: 3px solid var(--warning, #ffb020);
}
div.note,
section.note {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
  align-items: flex-start;
}
summary {
  cursor: pointer;
  color: var(--muted);
}
ol {
  list-style: none;
  margin: var(--s1) 0 0;
  padding: 0;
}
li {
  padding-left: var(--s2);
  border-left: 3px solid #35e0ff;
}
li.jump {
  border-left-color: #ff9f43;
}
.small {
  font-size: var(--t-sm);
}
.muted {
  color: var(--muted);
}
</style>
