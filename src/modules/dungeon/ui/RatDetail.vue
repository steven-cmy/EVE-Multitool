<template>
  <section class="detail">
    <h5>
      <TypeLabel :type-id="id" :name="nameOf(id)" />
    </h5>
    <p v-if="!stats" class="muted">{{ $t('dungeon.rats.statsUnknown') }}</p>
    <template v-else>
      <div v-for="(layer, i) in LAYERS" :key="layer" class="layer">
        <span>{{ $t(`dungeon.rats.layer.${layer}`) }}</span>
        <span class="num">{{ figure(stats.hp[i]!) }}</span>
        <ResistBar :values="byDamage(stats.resists[i]!, 100)" />
      </div>
      <p v-if="weak.length" class="weak" data-test="weak">
        {{ $t('dungeon.rats.weak', { damage: weak.map(damageName).join(' / ') }) }}
      </p>
      <div v-for="weapon in weapons" :key="weapon.name" class="weapon">
        <p>
          <strong>{{ weapon.name }}</strong> {{ weapon.about }}
        </p>
        <ul v-if="weapon.damage" class="damage">
          <li v-for="[key, value] in weapon.damage" :key="key" :class="`is-${key}`">
            {{ damageName(key) }} {{ figure(value) }}/s
          </li>
        </ul>
      </div>
      <ul v-if="abilities.length" class="abilities">
        <li v-for="line in abilities" :key="line.text" :style="{ borderColor: line.color }">
          <img :src="line.icon" alt="" />{{ line.text }}
        </li>
      </ul>
      <dl>
        <template v-for="[label, value] in moves" :key="label">
          <dt>{{ label }}</dt>
          <dd class="num">{{ value }}</dd>
        </template>
        <dt>{{ $t('dungeon.rats.bounty') }}</dt>
        <dd><PriceText inline :value="stats.bounty" /></dd>
      </dl>
    </template>
  </section>
</template>

<script setup lang="ts">
import { computed, inject } from 'vue';
import { useI18n } from 'vue-i18n';
import type { DamageKey } from '@/shared/fit/resist';
import ResistBar from '@/shared/fit/ResistBar.vue';
import PriceText from '@/shared/price/PriceText.vue';
import TypeLabel from '@/shared/type/TypeLabel.vue';
import { ABILITIES, byDamage, type NpcStats, perSecond, weakest } from '../domain/spawns';
import { ABILITY_LOOK, abilityIcon } from './abilityLook';
import { RATS, useRatText } from './useRatText';

/** 一种怪的详细数据：防御、攻击、特殊能力、移动、赏金 */
const props = defineProps<{ id: number; stats?: NpcStats }>();
const LAYERS = ['shield', 'armor', 'hull'] as const;
const { t, locale } = useI18n();
const data = inject(RATS);
const { ability, away, figure, nameOf } = useRatText(() => data?.value);

const damageName = (key: DamageKey) => t(`fitting.conditions.${key}`);
const weak = computed(() => (props.stats ? weakest(props.stats) : []));
const split = (values: Parameters<typeof byDamage>[0]) =>
  (Object.entries(byDamage(values)) as [DamageKey, number][]).filter(([, value]) => value);
const weapons = computed(() => {
  const { gun, missile } = props.stats ?? {};
  const [near, falloff] = gun?.range ?? [0, 0];
  return [
    gun
      ? {
          name: t('dungeon.rats.gun'),
          about: [
            falloff ? `${away(near + falloff)} (${away(near)} + ${away(falloff)})` : away(near),
            gun.ramp && t('dungeon.rats.ramp', { times: figure(gun.ramp) }),
          ]
            .filter(Boolean)
            .join(' · '),
          damage: split(perSecond(gun)),
        }
      : { name: t('dungeon.rats.noGun'), about: '' },
    missile
      ? {
          name: t('dungeon.rats.missile'),
          about: away(missile.range),
          damage: split(perSecond(missile)),
        }
      : { name: t('dungeon.rats.noMissile'), about: '' },
  ];
});
const abilities = computed(() =>
  ABILITIES.flatMap((code) => {
    const about = props.stats?.abilities?.[code];
    if (!about) return [];
    return [
      { text: ability(code, about), icon: abilityIcon(code), color: ABILITY_LOOK[code].color },
    ];
  }),
);
const moves = computed((): [string, string][] => {
  const { stats } = props;
  if (!stats) return [];
  const speed = (value: number) => `${figure(value)} m/s`;
  const { security } = stats;
  const signed = security.toLocaleString(locale.value, {
    signDisplay: 'exceptZero',
    maximumFractionDigits: 4,
  });
  return [
    [t('dungeon.rats.engage'), away(stats.engage)],
    [t('dungeon.rats.orbit'), away(stats.orbit)],
    [t('dungeon.rats.orbitSpeed'), speed(stats.orbitSpeed)],
    [t('dungeon.rats.speed'), speed(stats.speed)],
    [t('dungeon.rats.signature'), `${figure(stats.signature)} m`],
    [t('dungeon.rats.security'), `${signed}%`],
  ];
});
</script>

<style scoped>
.detail {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
  padding: var(--s2) 0 var(--s3);
  font-size: var(--t-sm);
  border-top: 1px solid var(--line);
}
h5,
p,
ul,
dl,
dd {
  margin: 0;
}
h5 {
  font-size: var(--t-sm);
}
ul {
  padding: 0;
  list-style: none;
}
.layer {
  display: grid;
  grid-template-columns: 4.5em 4.5em minmax(0, 1fr);
  gap: var(--s2);
  align-items: center;
}
.num {
  text-align: right;
}
.weak {
  font-weight: 600;
  color: var(--accent);
}
.damage {
  display: flex;
  flex-wrap: wrap;
  gap: 0 var(--s3);
}
.damage li::before {
  display: inline-block;
  width: 8px;
  height: 8px;
  margin-right: 4px;
  content: '';
  background: var(--c);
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
.abilities li {
  display: flex;
  gap: var(--s2);
  align-items: center;
  padding-left: var(--s2);
  border-left: 3px solid var(--line);
}
.abilities img {
  width: 18px;
  height: 18px;
}
dl {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 0 var(--s3);
}
dt {
  color: var(--muted);
}
dd {
  text-align: right;
}
</style>
