import { onScopeDispose, ref, shallowRef, watch, type Ref } from 'vue';
import type { ZkillStats } from '@/core/capabilities/kills/zkill';
import { getSearchRowMap } from '@/core/sde';
import {
  IntelError,
  loadAffiliations,
  loadAlliance,
  loadAllianceHistory,
  loadBackendMoves,
  loadAllianceChanges,
  loadAllianceCorps,
  loadCorporation,
  loadCorpHistory,
  loadEach,
  loadEveWhoMoves,
  loadStats,
  type AllianceChanges,
  type AlliancePublic,
  type CorporationPublic,
  type CorpMoves,
} from '../domain/api';
import { doctrines, sorties, type Doctrines } from '../domain/doctrine';
import {
  corpJoins,
  HISTORY_LIMIT,
  joinCandidates,
  memberSightings,
  type Join,
} from '../domain/joins';
import { allianceSince, historyContext } from '../domain/moves';
import { recentNamesForAllModes } from '../domain/ships';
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
  | ({ kind: 'corporation'; allianceSince?: string } & CorporationPublic)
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
  /** 联盟页：后端还在补记录的军团数 */
  pending: number;
  /** 军团页的数据来源：EveWho（ESI 数据），没有就是击杀推断 */
  source?: 'evewho';
  /** EveWho 数据取得的时间（毫秒） */
  fetchedAt?: number;
  /** 上游暂时取不到，用的是过期缓存 */
  stale?: boolean;
}

/** 后端还在补记录时多久再取一次 */
const REFETCH_MS = 30_000;

const fromChanges = (found: AllianceChanges): Recent => {
  const join = (change: AllianceChanges['joined'][number], side: 'from' | 'to'): Join => ({
    id: change.corporationId,
    date: change.date,
    [side]: change.otherAllianceId ?? undefined,
    guess: change.source === 'kills',
  });
  return {
    joined: found.joined.map((change) => join(change, 'from')),
    left: found.left.map((change) => join(change, 'to')),
    checked: found.total,
    failed: 0,
    skipped: 0,
    pending: found.pending,
  };
};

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

  const {
    resolveNames,
    resolveStatsSystems,
    resolveSampleSystems,
    regionOf,
    securityOf,
    nameOf,
    systemName,
    regionName,
    tops,
  } = useLookups(lang, stats);

  let run = 0;

  const loadInfo = async (kind: GroupKind, id: number): Promise<GroupPublic> => {
    if (kind === 'corporation') {
      const [corporation, history] = await Promise.all([
        loadCorporation(id),
        loadAllianceHistory(id).catch(() => []),
      ]);
      return {
        kind,
        ...corporation,
        allianceSince: allianceSince(history, corporation.alliance_id),
      };
    }
    const [alliance, corporations] = await Promise.all([loadAlliance(id), loadAllianceCorps(id)]);
    return { kind, corporations, ...alliance };
  };

  /** 后端取 EveWho 并缓存；后端不可用就前端直连 EveWho；都不行抛错，由调用方退回击杀推断 */
  const eveWhoMoves = async (id: number): Promise<CorpMoves> => {
    try {
      return await loadBackendMoves(id);
    } catch (error) {
      if (error instanceof IntelError && error.kind === 'notFound') throw error;
      return loadEveWhoMoves(id);
    }
  };

  const fromMoves = (found: CorpMoves): Recent => ({
    joined: found.joined.map((move) => ({ id: move.id, date: move.start })),
    left: found.departed.map((move) => ({ id: move.id, date: move.end ?? move.start })),
    checked: found.joined.length + found.departed.length,
    failed: 0,
    skipped: 0,
    pending: 0,
    source: 'evewho',
    fetchedAt: found.fetchedAt * 1000,
    stale: found.stale ?? false,
  });

  /** 前 50 个人的雇佣记录里找来源军团和去向军团；读不到的人只是没有这一行说明 */
  const withContext = async (id: number, base: Recent): Promise<Recent> => {
    const people = [...new Set([...base.joined, ...base.left].map((row) => row.id))];
    const { found, failed } = await loadEach(people, loadCorpHistory);
    return {
      ...base,
      failed,
      joined: base.joined.map((row) => ({
        ...row,
        from: historyContext(found.get(row.id) ?? [], id, row.date).from,
      })),
      left: base.left.map((row) => {
        const history = found.get(row.id) ?? [];
        // 离开日期记在 end；这一段的开始时间不知道，用离开前最近的一段
        const mine = history
          .filter((entry) => entry.corporation_id === id)
          .sort((a, b) => b.record_id - a.record_id)[0];
        const context = mine ? historyContext(history, id, mine.start_date) : {};
        return { ...row, to: context.to };
      }),
    };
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
      pending: 0,
    };
  };

  let timer: ReturnType<typeof setTimeout> | undefined;
  onScopeDispose(() => {
    run++;
    clearTimeout(timer);
  });

  const showRecent = async (found: Recent) => {
    recent.value = done(found);
    const moves = [...found.joined, ...found.left];
    await resolveNames(moves.flatMap((move) => [move.id, move.from, move.to]));
  };

  /** 联盟进出；后端还没补完就过一会再取，取不到时保留上一份 */
  const allianceRecent = async (id: number, mine: number) => {
    const found = await loadAllianceChanges(id);
    if (mine !== run) return;
    if (found) await showRecent(fromChanges(found));
    else if (recent.value.loading) recent.value = broken();
    if (mine === run && recent.value.data?.pending) {
      timer = setTimeout(() => void allianceRecent(id, mine), REFETCH_MS);
    }
  };

  const loadDoctrines = async (kind: GroupKind, id: number, sample: KillData) => {
    const rows = await getSearchRowMap();
    const groupOf = (typeID: number) => rows.get(typeID)?.[3];
    return doctrines(sorties(sample.kills, id, `${kind}ID`, groupOf), groupOf);
  };

  const load = async (kind: GroupKind, id: number) => {
    const mine = ++run;
    clearTimeout(timer);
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
      const recentNames = resolveNames(recentNamesForAllModes(sample.kills, id, `${kind}ID`));
      await resolveSampleSystems(sample.kills);
      await recentNames;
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
      if (kind === 'alliance') return allianceRecent(id, mine);
      const moved = await eveWhoMoves(id).then(fromMoves, () => undefined);
      if (!current()) return;
      if (moved) {
        await showRecent(moved);
        const detailed = await withContext(id, moved);
        if (current()) await showRecent(detailed);
        return;
      }
      const sample = await sampleData;
      if (!current()) return;
      const found = sample ? await corpRecent(id, sample) : undefined;
      if (!current()) return;
      if (found) await showRecent(found);
      else recent.value = broken();
    })();

    await Promise.allSettled([
      publicData,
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

  return {
    info,
    stats,
    kills,
    recent,
    doctrine,
    notFound,
    tops,
    resolveNames,
    nameOf,
    systemName,
    regionName,
    regionOf,
    securityOf,
  };
}
