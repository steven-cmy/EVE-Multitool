import { computed, ref, shallowRef, watch, type Ref } from 'vue';
import { backendSdeRecord } from '@/core/backend/sdeProvider';
import { pickLocale, type Localized } from '@/core/sde';
import type { ZkillStats } from '@/core/capabilities/kills/zkill';
import {
  IntelError,
  loadCharacter,
  loadCopresence,
  loadCorpHistory,
  loadStats,
  type CharacterPublic,
  type Copresence,
  type CorpHistoryEntry,
} from '../domain/api';
import { associations, tenures } from '../domain/stats';
import {
  broken,
  done,
  loadSample,
  pending,
  useLookups,
  type Block,
  type KillData,
} from './useLookups';

export function useIntel(id: Ref<number | undefined>, lang: Ref<string>) {
  const character = shallowRef<Block<CharacterPublic>>(pending());
  const history = shallowRef<Block<CorpHistoryEntry[]>>(pending());
  const stats = shallowRef<Block<ZkillStats>>(pending());
  const kills = shallowRef<Block<KillData>>(pending());
  const similar = shallowRef<Block<Copresence>>(pending());
  const notFound = ref(false);
  const constellations = shallowRef(new Map<number, string>());

  const {
    resolveNames,
    resolveSystems,
    resolveStatsSystems,
    nameOf,
    systemName,
    regionName,
    tops,
  } = useLookups(lang, stats);

  let run = 0;

  /** 共同的地方里的星座：名称取自后端的 SDE 缓存，取不到就显示编号 */
  const resolveConstellations = async (ids: number[]) => {
    const wanted = [...new Set(ids)].filter((id) => !constellations.value.has(id));
    const rows = await Promise.all(
      wanted.map(async (id) => {
        const record = await backendSdeRecord('mapConstellations', id);
        const name =
          record?.status === 'ok' ? (record.data as { name?: Localized }).name : undefined;
        return [id, pickLocale(name, lang.value)] as const;
      }),
    );
    const next = new Map(constellations.value);
    for (const [id, name] of rows) if (name) next.set(id, name);
    constellations.value = next;
  };

  /** 共同的一处：星座名或星系名 */
  const areaName = (area: { kind: string; id: number }) =>
    area.kind === 'system'
      ? systemName(area.id)
      : (constellations.value.get(area.id) ?? String(area.id));

  const loadSimilar = async (characterID: number, current: () => boolean) => {
    const found = await loadCopresence(characterID);
    if (!current()) return;
    if (!found) {
      similar.value = broken();
      return;
    }
    await Promise.all([
      resolveNames(found.results.map((pilot) => pilot.characterId)),
      resolveSystems(
        found.results.flatMap((pilot) => [
          ...pilot.systems.map((s) => s.systemId),
          ...pilot.sharedAreas.flatMap((area) => area.systems),
        ]),
      ),
      resolveConstellations(
        found.results.flatMap((pilot) =>
          pilot.sharedAreas.filter((area) => area.kind === 'constellation').map((area) => area.id),
        ),
      ),
    ]);
    if (current()) similar.value = done(found);
  };

  const load = async (characterID: number) => {
    const mine = ++run;
    const current = () => mine === run;
    notFound.value = false;
    character.value = pending();
    history.value = pending();
    stats.value = pending();
    kills.value = pending();
    similar.value = pending();

    // 头部和雇佣记录（ESI）
    const publicData = loadCharacter(characterID).then(
      async (data) => {
        if (!current()) return;
        character.value = done(data);
        await resolveNames([data.corporation_id, data.alliance_id]);
      },
      (error) => {
        if (!current()) return;
        notFound.value = error instanceof IntelError && error.kind === 'notFound';
        character.value = broken();
      },
    );
    const historyData = loadCorpHistory(characterID).then(
      async (data) => {
        if (!current()) return;
        history.value = done(data);
        await resolveNames(data.map((entry) => entry.corporation_id));
      },
      () => {
        if (current()) history.value = broken();
      },
    );

    // zKill 统计
    const statsData = loadStats('character', characterID).then(
      async (data) => {
        if (!current()) return;
        stats.value = done(data, data.epoch ? data.epoch * 1000 : Date.now());
        await resolveStatsSystems(data);
      },
      () => {
        if (current()) stats.value = broken();
      },
    );

    const killData = (async () => {
      const sample = await loadSample('character', characterID);
      if (!current()) return;
      if (!sample) {
        kills.value = broken();
        return;
      }
      kills.value = done(sample);
      const relations = associations(sample.kills, characterID);
      if (relations) {
        await resolveNames(
          [relations.allies, relations.targets].flatMap((side) =>
            [...side.characters, ...side.corporations, ...side.alliances].map((e) => e.id),
          ),
        );
      }
    })().catch(() => {
      if (!current()) return;
      if (kills.value.loading) kills.value = broken();
    });

    const similarData = loadSimilar(characterID, current).catch(() => {
      if (current()) similar.value = broken();
    });

    await Promise.allSettled([publicData, historyData, statsData, killData, similarData]);
  };

  watch(
    id,
    (value) => {
      if (value) void load(value);
      else run++;
    },
    { immediate: true },
  );

  const employment = computed(() =>
    history.value.data ? tenures(history.value.data, Date.now()) : [],
  );

  return {
    character,
    history,
    stats,
    kills,
    similar,
    notFound,
    employment,
    tops,
    nameOf,
    systemName,
    regionName,
    areaName,
  };
}
