<template>
  <div class="mine">
    <template v-if="!holdings.characters.value.length">
      <p class="muted">{{ $t('map.mine.login') }}</p>
      <SSOLogin :scope="variant ? scopesToAsk(variant).join(' ') : undefined" />
    </template>
    <template v-else>
      <n-checkbox-group :value="holdings.chosen.value" class="chars" @update:value="choose">
        <n-checkbox
          v-for="c in holdings.characters.value"
          :key="c.id"
          :value="c.id"
          :label="c.name"
        />
      </n-checkbox-group>
      <p class="muted">{{ $t('map.mine.charactersHint') }}</p>
      <p v-if="!variant" class="muted" data-test="mine-pick">
        {{ $t('map.mine.pick', { menu: $t('map.modes.personal') }) }}
      </p>
      <div v-else class="kind">
        <h3>{{ $t(`map.variant.mine.${variant}`) }}</h3>
        <span class="num">{{ summary }}</span>
        <n-button
          size="tiny"
          :disabled="!holdings.authorized(variant).length"
          :loading="busy"
          @click="holdings.refresh(variant, true)"
          >{{ $t('map.mine.refresh') }}</n-button
        >
      </div>
      <p v-for="line in problems" :key="line" role="alert">{{ line }}</p>
      <p v-if="variant && holdings.unplaced(variant)" class="muted">
        {{
          $t(variant === 'assetValue' ? 'map.mine.unplacedValue' : 'map.mine.unplaced', {
            count:
              variant === 'assetValue'
                ? formatCompactPrice(holdings.unplaced(variant))
                : holdings.unplaced(variant),
          })
        }}
      </p>
      <p v-if="variant === 'assetValue'" class="muted" data-test="value-note">
        {{ $t('map.mine.valueNote') }}
      </p>
      <p v-for="note in notes" :key="note" class="muted" data-test="mine-note">{{ note }}</p>
      <ol v-if="top.length" class="top">
        <li v-for="row in top" :key="row.id">
          <button type="button" class="link" @click="emit('select', row.id)">{{ row.name }}</button>
          <span class="num">{{
            variant === 'assetValue' ? formatCompactPrice(row.total) : row.total
          }}</span>
          <span class="muted">{{ row.who }}</span>
        </li>
      </ol>
      <template v-if="variant && needAuth.length">
        <p class="muted">{{ $t('map.mine.needScope') }}</p>
        <div v-for="c in needAuth" :key="c.id" class="auth">
          <span>{{ c.name }}</span>
          <SSOLogin :scope="holdings.wantedScopes(c.id, variant)" :character="c.id" size="small" />
        </div>
      </template>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { formatCompactPrice } from '@/shared/price/format';
import SSOLogin from '@/shared/ui/SSOLogin.vue';
import {
  CORPORATION_KINDS,
  CORPORATION_ROLE,
  isCount,
  scopesToAsk,
  type HoldingKind,
} from '../domain/holdings';
import type { Universe } from '@/shared/route/universe';
import type { useHoldings } from './useHoldings';

const props = defineProps<{
  holdings: ReturnType<typeof useHoldings>;
  /** 图下方选中的那种；着色不是自己的数据时没有 */
  variant?: HoldingKind;
  universe: Universe;
}>();
const emit = defineEmits<{ select: [id: number] }>();
const i18n = useI18n();

/** 能合计、能排出最多的星系；违禁品种类数在各星系几乎一样，排了没有用 */
const ranked = (kind: HoldingKind) => isCount(kind) && kind !== 'cargoIllegality';

/** 怎么算的、没算什么 */
const NOTED: readonly HoldingKind[] = [
  'cargoIllegality',
  'scanRange',
  'fleet',
  'agents',
  'standings',
  'property',
];
const notes = computed(() => {
  const kind = props.variant;
  if (!kind) return [];
  return [
    ...(NOTED.includes(kind) ? [i18n.t(`map.mine.note.${kind}`)] : []),
    ...(CORPORATION_KINDS.has(kind)
      ? [i18n.t('map.mine.note.corporation', { role: CORPORATION_ROLE })]
      : []),
  ];
});

const choose = (ids: (string | number)[]) => props.holdings.setChosen(ids.map(Number));

const busy = computed(() => {
  const kind = props.variant;
  return (
    !!kind &&
    props.holdings.authorized(kind).some((c) => props.holdings.statusOf(c.id, kind).loading)
  );
});

const summary = computed(() => {
  const kind = props.variant;
  if (!kind || !props.holdings.ready(kind)) return '—';
  const totals = props.holdings.totals(kind);
  let sum = 0;
  for (const row of totals.values()) sum += row.total;
  if (!ranked(kind)) return i18n.t('map.mine.summarySystems', { systems: totals.size });
  return i18n.t(kind === 'assetValue' ? 'map.mine.summaryValue' : 'map.mine.summary', {
    total: kind === 'assetValue' ? formatCompactPrice(sum) : sum,
    systems: totals.size,
  });
});

/** 读取失败的角色和原因（只列当前选的这种数据） */
const problems = computed(() => {
  const kind = props.variant;
  if (!kind) return [];
  return props.holdings.authorized(kind).flatMap((c) => {
    const state = props.holdings.statusOf(c.id, kind);
    return state.error
      ? [
          i18n.t(`map.mine.error.${state.error}`, {
            name: c.name,
            seconds: state.retryAfterSeconds ?? 0,
            role: CORPORATION_ROLE,
          }),
        ]
      : [];
  });
});

const needAuth = computed(() => (props.variant ? props.holdings.unauthorized(props.variant) : []));

const top = computed(() => {
  if (!props.variant || !ranked(props.variant)) return [];
  const names = new Map(props.holdings.characters.value.map((c) => [c.id, c.name]));
  return [...props.holdings.totals(props.variant)]
    .sort((a, b) => b[1].total - a[1].total)
    .slice(0, 12)
    .map(([id, row]) => ({
      id,
      name: props.universe.systems.get(id)?.name ?? String(id),
      total: row.total,
      who:
        props.holdings.selected.value.length > 1
          ? [...row.byCharacter]
              .map(
                ([cid, n]) =>
                  `${names.get(cid) ?? cid} ${props.variant === 'assetValue' ? formatCompactPrice(n) : n}`,
              )
              .join('，')
          : '',
    }));
});
</script>

<style scoped>
.mine {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
}
.chars {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s2);
}
.kind {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s3);
  align-items: center;
}
.kind h3 {
  flex: 1;
  margin: 0;
}
.link {
  font-weight: 600;
  color: var(--accent);
}
.link {
  background: none;
  border: 0;
  color: inherit;
  cursor: pointer;
  padding: 0;
  text-align: left;
}
.top {
  margin: 0;
  padding-left: var(--s5);
}
.top li {
  display: flex;
  gap: var(--s3);
}
.auth {
  display: flex;
  align-items: center;
  gap: var(--s3);
}
.muted {
  color: var(--muted);
}
</style>
