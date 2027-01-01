<template>
  <section class="row" :class="`is-${verdict}`" data-test="check-row">
    <header>
      <strong>{{ title }}</strong>
      <span class="verdict" data-test="check-verdict">{{
        $t(`dungeon.check.verdict.${verdict}`)
      }}</span>
    </header>
    <p v-if="!report.shares" class="muted">
      {{ $t(report.foes.partial ? 'dungeon.rats.statsUnknown' : 'dungeon.check.harmless') }}
    </p>
    <template v-else>
      <p v-if="report.reasons.length" class="why">
        {{ report.reasons.map((one) => $t(`dungeon.check.reason.${one}`)).join(' · ') }}
      </p>
      <dl>
        <dt>{{ $t('dungeon.check.incoming') }}</dt>
        <dd>
          <strong>{{ figure(total) }}</strong> {{ $t('dungeon.check.perSecond') }}
          <ul class="damage">
            <li v-for="one in split" :key="one.key" :class="`is-${one.key}`">
              {{ one.name }} {{ figure(one.value) }} ({{ percent(one.share) }})
            </li>
          </ul>
          <p v-if="report.aimed.length" class="hot" data-test="check-aimed">
            {{ $t('dungeon.check.aimed', { damage: report.aimed.map(damageName).join(' / ') }) }}
          </p>
        </dd>
        <dt>{{ $t('dungeon.check.repair') }}</dt>
        <dd data-test="check-repair">
          <p>
            <strong>{{ figure(report.defence.effective) }}</strong>
            {{ $t('dungeon.check.perSecond') }}
            <small class="muted">{{
              $t('dungeon.check.raw', {
                layer: layerName(report.defence.layer),
                value: figure(report.defence.raw),
              })
            }}</small>
          </p>
          <p>{{ holdText(report.defence) }}</p>
          <p class="muted">{{ $t('dungeon.check.ehp', { value: figure(report.ehp) }) }}</p>
        </dd>
        <dt>{{ $t('dungeon.check.volley') }}</dt>
        <dd data-test="check-volley">
          <p v-if="!report.guns.close">{{ $t('dungeon.rats.noGun') }}</p>
          <template v-else>
            <p>{{ $t('dungeon.check.close') }} {{ outcome(report.guns.close) }}</p>
            <p>
              {{ $t('dungeon.check.landing') }}
              {{ report.guns.landing ? outcome(report.guns.landing) : $t('dungeon.check.tooFar') }}
            </p>
          </template>
          <p v-if="report.waited" class="muted">{{ $t('dungeon.check.waited') }}</p>
        </dd>
        <template v-if="report.missiles.length">
          <dt>{{ $t('dungeon.rats.missile') }}</dt>
          <dd data-test="check-missiles">
            <p v-for="(one, i) in shownMissiles" :key="i" :class="{ hot: one.pierces }">
              {{
                one.time === undefined
                  ? $t('dungeon.check.arrivesUnknown', { damage: figure(sum(one.damage)) })
                  : $t('dungeon.check.arrives', {
                      seconds: figure(one.time),
                      damage: figure(sum(one.damage)),
                    })
              }}
              <template v-if="one.pierces">{{ outcome(one.hit) }}</template>
            </p>
            <n-button
              v-if="report.missiles.length > FEW"
              size="tiny"
              :aria-expanded="more"
              @click="more = !more"
              >{{
                more
                  ? $t('dungeon.check.fewer')
                  : $t('dungeon.check.more', { count: report.missiles.length - FEW })
              }}</n-button
            >
          </dd>
        </template>
        <dt>{{ $t('dungeon.check.capacitor') }}</dt>
        <dd data-test="check-capacitor">
          <p>{{ capacitorText(report.capacitor) }}</p>
          <p v-if="report.foes.neuts.length" class="muted">
            {{ $t('dungeon.check.calm', { state: capacitorText(calm) }) }}
          </p>
          <p v-if="report.powerless">
            {{ $t('dungeon.check.powerless', { value: figure(report.powerless.effective) }) }}
            {{ holdText(report.powerless) }}
          </p>
        </dd>
        <template v-if="report.effects.length">
          <dt>{{ $t('dungeon.check.ewar') }}</dt>
          <dd class="effects" data-test="check-ewar">
            <p
              v-for="one in report.effects"
              :key="one.code"
              :style="{ borderColor: ABILITY_LOOK[one.code].color }"
              :data-test="`effect-${one.code}`"
            >
              <img :src="abilityIcon(one.code)" alt="" />
              <span
                ><strong>{{ abilityName(one.code) }}</strong> {{ effectText(one) }}</span
              >
            </p>
          </dd>
        </template>
      </dl>
      <p v-if="report.foes.partial || report.foes.farUnknown" class="muted">
        {{ $t('dungeon.rats.incomplete') }}
        <HelpHint :label="$t('dungeon.help')">
          <p v-if="report.foes.partial">{{ $t('dungeon.rats.partial') }}</p>
          <p v-if="report.foes.farUnknown">{{ $t('dungeon.check.farUnknown') }}</p>
        </HelpHint>
      </p>
      <n-button size="small" data-test="check-send" @click="emit('send')">{{
        $t('dungeon.check.send')
      }}</n-button>
    </template>
  </section>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import {
  DAMAGE,
  type Defence,
  type Effect,
  type Hit,
  type Layer,
  LAYERS,
  type Report,
} from '../domain/check';
import HelpHint from '@/shared/ui/HelpHint.vue';
import { ABILITY_LOOK, abilityIcon } from './abilityLook';
import { useRatText } from './useRatText';

/** 一波（或叠在一起的几波）的检查结果 */
const props = defineProps<{
  title: string;
  report: Report;
  /** 没有怪毁电时的电容 */
  calm: Report['capacitor'];
}>();
const emit = defineEmits<{ send: [] }>();
const { t, locale } = useI18n();
const { abilityName, away, figure } = useRatText(() => undefined);
const FEW = 4;
const more = ref(false);

const sum = (values: readonly number[]) => values.reduce((all, one) => all + one, 0);
const percent = (share: number) =>
  share.toLocaleString(locale.value, { style: 'percent', maximumFractionDigits: 0 });
const damageName = (key: string) => t(`fitting.conditions.${key}`);
const layerName = (layer: Layer) => t(`dungeon.rats.layer.${layer}`);

/** 有的怪没算进去时，绿的不能当真 */
const verdict = computed(() => {
  const { foes, shares, verdict: found } = props.report;
  if (!shares) return foes.partial ? 'unknown' : 'hold';
  return found === 'hold' && foes.partial ? 'partial' : found;
});
const total = computed(() => sum(props.report.foes.dps));
const split = computed(() =>
  DAMAGE.map((key, i) => ({
    key,
    name: damageName(key),
    value: props.report.foes.dps[i]!,
    share: props.report.shares?.[i] ?? 0,
  })).filter(({ value }) => value),
);
const shownMissiles = computed(() =>
  more.value ? props.report.missiles : props.report.missiles.slice(0, FEW),
);
const duration = (seconds: number) => {
  const whole = Math.max(1, Math.round(seconds));
  const minutes = Math.floor(whole / 60);
  return minutes
    ? t('dungeon.check.minutes', { minutes: figure(minutes), seconds: whole % 60 })
    : t('dungeon.check.seconds', { seconds: whole });
};
const holdText = ({ lasts, margin }: Defence) =>
  lasts === Infinity
    ? t('dungeon.check.margin', { value: percent(Math.max(0, margin)) })
    : t('dungeon.check.dies', { time: duration(lasts) });
const capacitorText = ({ percent: left, seconds, stable }: Report['capacitor']) =>
  stable
    ? t('dungeon.check.stable', { value: percent(left / 100) })
    : t('dungeon.check.empties', { time: duration(seconds) });

/** 例如：打穿护盾，装甲剩 80%。分不清靠哪层扛时三层都写 */
const outcome = ({ dead, left, pierced }: Hit) => {
  if (dead) return t('dungeon.check.dead');
  const rest = (layer: Layer) =>
    t('dungeon.check.left', {
      layer: layerName(layer),
      value: percent(left[LAYERS.indexOf(layer)]!),
    });
  if (!props.report.tank) return LAYERS.map(rest).join(' · ');
  return [
    ...pierced.map((layer) => t('dungeon.check.pierced', { layer: layerName(layer) })),
    rest(LAYERS.find((_, i) => left[i]! > 0)!),
  ].join(' · ');
};
const VALUES: Record<string, (value: number) => string> = {
  speed: (value) => `${figure(value)} m/s`,
  signature: (value) => `${figure(value)} m`,
  lockRange: (value) => away(value),
  scanResolution: (value) => `${figure(value)} mm`,
};
const effectText = ({ chance, jammed, microwarp, ship, stuck, weapon }: Effect) =>
  [
    stuck !== undefined && t(`dungeon.check.${stuck ? 'stuck' : 'free'}`),
    microwarp && t('dungeon.check.microwarp'),
    ...(ship ?? []).map(({ from, to, what }) =>
      t('dungeon.check.change', {
        what: t(`dungeon.check.stat.${what}`),
        from: VALUES[what]!(from),
        to: VALUES[what]!(to),
      }),
    ),
    ...(weapon ?? []).map(
      ({ factor, what }) =>
        `${t(`dungeon.check.stat.${what}`)} ${factor < 1 ? '−' : '+'}${percent(Math.abs(factor - 1))}`,
    ),
    jammed !== undefined && t('dungeon.check.jammed', { value: percent(jammed) }),
    chance !== undefined &&
      t('dungeon.check.worst', { chance: figure(Math.round(chance * 1000) / 10) }),
  ]
    .filter(Boolean)
    .join(' · ');
</script>

<style scoped>
.row {
  --mark: #6fce7d;
  padding: var(--s2) var(--s3);
  background: var(--panel-inset);
  border: 1px solid var(--line);
  border-left: 3px solid var(--mark);
}
.is-thin {
  --mark: #f0c04a;
}
.is-fail {
  --mark: #ff5a4f;
}
.is-unknown,
.is-partial {
  --mark: var(--text-soft);
}
header {
  display: flex;
  flex-wrap: wrap;
  gap: 0 var(--s3);
  justify-content: space-between;
}
.verdict {
  font-weight: 700;
  color: var(--mark);
}
p {
  margin: 0;
}
.why {
  color: var(--mark);
}
.hot {
  color: #ff9d96;
}
dl {
  display: grid;
  grid-template-columns: max-content minmax(0, 1fr);
  gap: var(--s1) var(--s3);
  margin: var(--s2) 0;
  font-size: var(--t-sm);
}
dt {
  max-width: 7em;
  color: var(--text-soft);
}
dd {
  margin: 0;
  overflow-wrap: anywhere;
}
.damage {
  display: flex;
  flex-wrap: wrap;
  gap: 0 var(--s3);
  margin: 0;
  padding: 0;
  list-style: none;
}
.damage li {
  padding-left: var(--s1);
  border-left: 3px solid var(--c);
}
.is-em {
  --c: #1f76b8;
}
.is-thermal {
  --c: #b53a34;
}
.is-kinetic {
  --c: #6e757b;
}
.is-explosive {
  --c: #b7791f;
}
.effects p {
  display: flex;
  gap: var(--s2);
  align-items: flex-start;
  padding-left: var(--s1);
  border-left: 3px solid transparent;
}
.effects img {
  flex: none;
  width: 20px;
  height: 20px;
}
</style>
