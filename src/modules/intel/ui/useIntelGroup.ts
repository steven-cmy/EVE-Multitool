import { ref, shallowRef, watch, type Ref } from 'vue';
import type { ZkillStats } from '@/core/capabilities/kills/zkill';
import { getSearchRowMap } from '@/core/sde';
import {
  IntelError,
  loadAffiliations,
  loadAlliance,
  loadAllianceCorps,
  loadCorpAllianceHistory,
  loadCorporation,
  loadCorpHistory,
  loadEach,
  loadStats,
  type AlliancePublic,
  type CorporationPublic,
} from '../domain/api';
import { doctrines, sorties, type Doctrines } from '../domain/doctrine';
import {
  allianceMoves,
  corpJoins,
  HISTORY_LIMIT,
  joinCandidates,
  memberSightings,
  type Join,
} from '../domain/joins';
import { associations } from '../domain/stats';
import {
  broken,
  done,
  loadSample,
  pending,
  useLookups,
  type Block,
  type KillData,
} from './useLookups';

export type GroupKind = 'corporation' | 'alliance';

export type GroupPublic =
  | ({ kind: 'corporation' } & CorporationPublic)
  | ({ kind: 'alliance'; corporations: number[] } & AlliancePublic);

export interface Recent {
  joined: Join[];
  /** 只有联盟页有 */
  left: Join[];
  /** 查了多少个、其中多少个读取失败 */
  checked: number;
  failed: number;
  /** 超过上限没有查的人数 */
  skipped: number;
}

export function useIntelGroup(
  target: Ref<{ kind: GroupKind; id: number } | undefined>,
  lang: Ref<string>,
) {
  const info = shallowRef<Block<GroupPublic>>(pending());
  const stats = shallowRef<Block<ZkillStats>>(pending());
  const kills = shallowRef<Block<KillData>>(pending());
  const recent = shallowRef<Block<Recent>>(pending());
  const doctrine = shallowRef<Block<Doctrines>>(pending());
  const notFound = ref(false);

  const { resolveNames, resolveStatsSystems, nameOf, systemName, regionName, tops } = useLookups(
    lang,
    stats,
  );

  let run = 0;

  const loadInfo = async (kind: GroupKind, id: number): Promise<GroupPublic> => {
    if (kind === 'corporation') return { kind, ...(await loadCorporation(id)) };
    const [alliance, corporations] = await Promise.all([loadAlliance(id), loadAllianceCorps(id)]);
    return { kind, corporations, ...alliance };
  };

  const corpRecent = async (id: number, sample: KillData): Promise<Recent> => {
    const seen = memberSightings(sample.kills, id, 'corporationID');
    let candidates = joinCandidates(seen, Date.now());
    // 先批量问现在在哪个军团，已经离开的不必查记录；问不到就全查
    const affiliations = candidates.length
      ? await loadAffiliations(candidates).catch(() => undefined)
      : undefined;
    if (affiliations) {
      const still = new Set(
        affiliations.filter((row) => row.corporation_id === id).map((row) => row.character_id),
      );
      candidates = candidates.filter((pilot) => still.has(pilot));
    }
    const wanted = candidates.slice(0, HISTORY_LIMIT);
    const { found, failed } = await loadEach(wanted, loadCorpHistory);
    return {
      joined: corpJoins(found, id),
      left: [],
      checked: wanted.length,
      failed,
      skipped: candidates.length - wanted.length,
    };
  };

  const allianceRecent = async (
    id: number,
    current: number[],
    sample: KillData | undefined,
  ): Promise<Recent> => {
    // 已经离开的军团 ESI 不给列表，只能从击杀里找以本联盟身份出现过的
    const seen = new Set(current);
    for (const kill of sample?.kills ?? []) {
      for (const pilot of [kill.victim, ...kill.attackers]) {
        if (pilot.allianceID === id && pilot.corporationID) seen.add(pilot.corporationID);
      }
    }
    const { found, failed } = await loadEach([...seen], loadCorpAllianceHistory);
    return { ...allianceMoves(found, id), checked: seen.size, failed, skipped: 0 };
  };

  const loadDoctrines = async (kind: GroupKind, id: number, sample: KillData) => {
    const rows = await getSearchRowMap();
    const groupOf = (typeID: number) => rows.get(typeID)?.[3];
    return doctrines(sorties(sample.kills, id, `${kind}ID`, groupOf), groupOf);
  };

  const load = async (kind: GroupKind, id: number) => {
    const mine = ++run;
    const current = () => mine === run;
    notFound.value = false;
    info.value = pending();
    stats.value = pending();
    kills.value = pending();
    recent.value = pending();
    doctrine.value = pending();

    const publicData = loadInfo(kind, id).then(
      (data) => {
        if (!current()) return data;
        info.value = done(data);
        void resolveNames(
          data.kind === 'corporation'
            ? [data.alliance_id, data.ceo_id]
            : [data.executor_corporation_id],
        );
        return data;
      },
      (error) => {
        if (current()) {
          notFound.value = error instanceof IntelError && error.kind === 'notFound';
          info.value = broken();
        }
        return undefined;
      },
    );

    const statsData = loadStats(kind, id).then(
      async (data) => {
        if (!current()) return;
        stats.value = done(data, data.epoch ? data.epoch * 1000 : Date.now());
        await resolveStatsSystems(data);
      },
      () => {
        if (current()) stats.value = broken();
      },
    );

    const sampleData = loadSample(kind, id)
      .catch(() => undefined)
      .then((sample) => {
        if (current()) kills.value = sample ? done(sample) : broken();
        return sample;
      });

    const relationData = sampleData.then(async (sample) => {
      if (!sample || !current()) return;
      const relations = associations(sample.kills, id, 10, `${kind}ID`);
      if (!relations) return;
      await resolveNames(
        [relations.allies, relations.targets].flatMap((side) =>
          [...side.corporations, ...side.alliances].map((e) => e.id),
        ),
      );
    });

    const doctrineData = sampleData.then(async (sample) => {
      if (!current()) return;
      if (!sample) {
        doctrine.value = broken();
        return;
      }
      const found = await loadDoctrines(kind, id, sample);
      if (current()) doctrine.value = done(found);
    });

    const recentData = (async () => {
      const [data, sample] = await Promise.all([publicData, sampleData]);
      if (!current()) return;
      let found: Recent | undefined;
      if (data?.kind === 'alliance') found = await allianceRecent(id, data.corporations, sample);
      else if (kind === 'corporation' && sample) found = await corpRecent(id, sample);
      if (!current()) return;
      if (!found) {
        recent.value = broken();
        return;
      }
      recent.value = done(found);
      const moves = [...found.joined, ...found.left];
      await resolveNames(moves.flatMap((move) => [move.id, move.from, move.to]));
    })();

    await Promise.allSettled([
      statsData,
      relationData,
      doctrineData.catch(() => {
        if (current()) doctrine.value = broken();
      }),
      recentData.catch(() => {
        if (current() && recent.value.loading) recent.value = broken();
      }),
    ]);
  };

  watch(
    target,
    (value) => {
      if (value) void load(value.kind, value.id);
      else run++;
    },
    { immediate: true },
  );

  return { info, stats, kills, recent, doctrine, notFound, tops, nameOf, systemName, regionName };
}
