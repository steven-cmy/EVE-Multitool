import type { InjectionKey, Ref } from 'vue';
import { useI18n } from 'vue-i18n';
import type { Room } from '../domain/data';
import {
  type Ability,
  type AbilityCode,
  callsWave,
  causes,
  type Group,
  type NpcsFile,
  type Plan,
  type Range,
  type Rat,
  type Trigger,
} from '../domain/spawns';
import type { When } from '../domain/waves';
import { useDungeonText } from './useDungeons';

/** 一个副本的怪；页面读到以后给下面的组件用 */
export interface RatData {
  plan: Plan;
  names: NpcsFile['names'];
  sections?: NpcsFile['sections'];
  rooms: readonly Room[];
}
export const RATS: InjectionKey<Readonly<Ref<RatData | undefined>>> = Symbol('dungeon rats');

/** 怪、波次、触发条件怎么写 */
export function useRatText(data: () => RatData | undefined) {
  const { t, locale } = useI18n();
  const base = useDungeonText(() => undefined);
  const { away, number, official } = base;

  const figure = (value: number) =>
    value.toLocaleString(locale.value, { maximumFractionDigits: value < 10 ? 1 : 0 });
  /** 例如 6、2–3、4+ */
  const range = ([low, high]: Range, write: (value: number) => string = figure) => {
    if (high === Infinity) return `${write(low)}+`;
    const [from, to] = [write(low), write(high)];
    return from === to ? from : `${from}–${to}`;
  };
  const nameOf = (id: number) => official(data()?.names[id]) || String(id);
  const sizeName = (size: string | undefined) => t(`dungeon.rats.size.${size || 'other'}`);
  /** 一行怪的名字；几种之一时只写有几种 */
  const ratName = (rat: Rat) => {
    const [first, ...rest] = rat.kinds;
    if (!first) return rat.name ?? sizeName(rat.size);
    const kinds = rest.length + 1 + (rat.name ? 1 : 0);
    if (kinds > 1) {
      const one = t('dungeon.rats.oneOf', { count: rat.more ? `${kinds}+` : kinds });
      return rat.size ? `${sizeName(rat.size)} ${one}` : one;
    }
    return nameOf(first.id);
  };
  /** 句子里用的，几种都写出来 */
  const ratNames = (rat: Rat) =>
    rat.kinds.length
      ? [...new Set(rat.kinds.map(({ id }) => nameOf(id)))].join(' / ')
      : ratName(rat);

  const wave = ({ wave: nth, until, later, sentries }: Group) => {
    if (sentries) return t('dungeon.kind.sentry');
    if (nth === undefined) return t(`dungeon.rats.wave.${later ? 'later' : 'unknown'}`);
    if (until === Infinity) return t('dungeon.rats.wave.onward', { from: nth });
    if (until !== undefined) return t('dungeon.rats.wave.range', { from: nth, to: until });
    return nth ? t('dungeon.rats.wave.number', { number: nth }) : t('dungeon.rats.wave.arrival');
  };
  const when = (one: When) => {
    if (one.kind !== 'numbered') return t(`dungeon.spawn.${one.kind}`);
    const { from, to } = one;
    return from === to
      ? t('dungeon.rats.wave.number', { number: from })
      : t('dungeon.rats.wave.range', { from, to });
  };
  /** 一处刷怪点什么时候刷，例如：初始 + 后续波次 */
  const whens = (all: readonly When[]) => all.map(when).join(' + ');
  /** 只有一间时不写第几间，是空的 */
  const roomOf = ({ room, place }: { room?: number; place?: string }) => {
    if (room === undefined)
      return [t('dungeon.rats.roomUnknown'), place].filter(Boolean).join(' · ');
    return data()?.rooms.length === 1 ? '' : base.roomName(room);
  };
  /** wiki 写的离落点多远 */
  const where = (group: Group) =>
    group.away && t('dungeon.away', { distance: range(group.away, away) });
  const cause = (group: Group) =>
    causes(group, data()?.plan.groups ?? []).map(({ rat, how }) =>
      t(`dungeon.rats.cause.${how}`, { name: ratNames(rat) }),
    );
  /** 打它会怎样 */
  const trigger = (what: Trigger) => {
    if (typeof what !== 'string') return t('dungeon.rats.wiki', { text: what.said });
    const [kind, ...rest] = what.split(':');
    if (kind !== 'wave') return t(`dungeon.rats.trigger.${kind}`);
    const nth = rest.find((part) => /^\d+$/.test(part));
    const how = rest.find((part) => !/^\d+$/.test(part)) ?? 'kill';
    return t(`dungeon.rats.trigger.${how}`, {
      wave: nth ? t('dungeon.rats.wave.number', { number: nth }) : t('dungeon.rats.trigger.next'),
    });
  };

  const abilityName = (code: AbilityCode) => t(`dungeon.rats.ability.${code}`);
  const strength = (code: AbilityCode, values: readonly number[]) => {
    const most = values.reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a), 0);
    if (code === 'neut' || code === 'nos') return `${figure(most)} GJ`;
    if (code === 'armor' || code === 'shield') return `${figure(most)} HP`;
    if (code === 'scram' || code === 'disrupt' || code === 'ecm')
      return t('dungeon.rats.strength', { value: figure(most) });
    // 制导干扰里爆炸半径是加、其余是减，都是变差
    if (code === 'paint') return `+${figure(most)}%`;
    return `−${figure(Math.abs(most))}%`;
  };
  /** 例如：跟踪干扰 −35% · 50 km · 几率 10% · 持续 30 秒 */
  const ability = (code: AbilityCode, about: Ability) =>
    [
      [abilityName(code), about.strength && strength(code, about.strength)]
        .filter(Boolean)
        .join(' '),
      about.range &&
        [about.range, about.falloff]
          .filter(Boolean)
          .map((m) => away(m!))
          .join(' + '),
      about.chance !== undefined &&
        t('dungeon.rats.chance', { chance: figure(about.chance * 100) }),
      about.cycle && t('dungeon.rats.lasts', { seconds: figure(about.cycle / 1000) }),
    ]
      .filter(Boolean)
      .join(' · ');

  return {
    ...base,
    ability,
    abilityName,
    cause,
    figure,
    nameOf,
    number,
    range,
    ratName,
    ratNames,
    roomOf,
    sizeName,
    trigger,
    wave,
    whens,
    where,
    callsWave,
  };
}
