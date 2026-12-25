import { computed, reactive, ref, shallowRef, watch, type Ref } from 'vue';
import type { EsiJobRow } from '@/core/esi/characterData';
import { SCOPE_JOBS, SCOPE_SKILLS } from '@/core/esi/scopes';
import { findTypeByExactName } from '@/core/sde';
import { useCharacterStore, type RefreshResult } from '@/modules/character';
import { usePlanStore } from '@/modules/industry/store/PlanStore';
import { useProfileStore } from '@/modules/industry/store/ProfileStore';
import { useTokenStore } from '@/core/sso/TokenStore';
import { parseRunning, type RunningJob } from '@/modules/industry/domain/plan/running';
import { SLOT_SKILL_NAMES, type SlotSkillIds, type SlotSkillKey } from '@/modules/industry/domain/plan/slots';
import type { CharacterProfile } from '@/modules/industry/domain/plan/types';

type CrewKind = 'jobs' | 'skills';
const SCOPE_OF: Record<CrewKind, string> = { jobs: SCOPE_JOBS, skills: SCOPE_SKILLS };

/** 槽位技能 typeID：按英文名在 SDE 查一次（不写死） */
let slotIdsPromise: Promise<SlotSkillIds> | undefined;
export const loadSlotSkillIds = (): Promise<SlotSkillIds> => {
  slotIdsPromise ??= (async () => {
    const ids: SlotSkillIds = {};
    for (const key of Object.keys(SLOT_SKILL_NAMES) as SlotSkillKey[]) {
      const id = await findTypeByExactName(SLOT_SKILL_NAMES[key]).catch(() => undefined);
      if (id !== undefined) ids[key] = id;
    }
    return ids;
  })().catch(() => {
    slotIdsPromise = undefined;
    return {};
  });
  return slotIdsPromise;
};

/**
 * 多角色：参与计划的角色档案、槽位技能、ESI 在跑任务（只读，手动刷新，不轮询）、已登录角色技能导入。
 * 角色档案可以是 ESI 技能、手填或预设；只有带 characterID 的档案才有在跑任务。
 */
export function usePlanCrew(primary: Ref<CharacterProfile>) {
  const store = usePlanStore();
  const profiles = useProfileStore();
  const tokens = useTokenStore();
  const characters = useCharacterStore();

  const slotIds = shallowRef<SlotSkillIds>({});
  const slotIdsReady = ref(false);
  void loadSlotSkillIds().then((ids) => {
    slotIds.value = ids;
    slotIdsReady.value = true;
  });

  /** 参与的角色档案（没选就只有基准角色） */
  const memberProfiles = computed<CharacterProfile[]>(() => {
    const list = store.state.crew.memberIds
      .map((id) => profiles.characters.find((entry) => entry.id === id))
      .filter((entry): entry is CharacterProfile => !!entry);
    return list.length > 0 ? list : [primary.value];
  });

  const accounts = computed(() => tokens.characters);
  const esiIdOf = (profile: CharacterProfile) =>
    profile.characterID !== undefined && accounts.value.some((entry) => entry.id === profile.characterID)
      ? profile.characterID
      : undefined;
  const esiMembers = computed(() =>
    memberProfiles.value.flatMap((profile) => {
      const id = esiIdOf(profile);
      return id === undefined ? [] : [{ profile, id }];
    }),
  );
  watch(
    () => esiMembers.value.map((entry) => entry.id).join(','),
    () => {
      for (const entry of esiMembers.value) void characters.load(entry.id);
    },
    { immediate: true },
  );

  const hasScope = (id: number, kind: CrewKind) => !!accounts.value.find((entry) => entry.id === id)?.scopes.includes(SCOPE_OF[kind]);
  const scopedIds = (kind: CrewKind) => esiMembers.value.filter((entry) => hasScope(entry.id, kind)).map((entry) => entry.id);
  const missingScope = (kind: CrewKind) => esiMembers.value.filter((entry) => !hasScope(entry.id, kind)).map((entry) => entry.id);
  const nameOfCharacter = (id: number) => accounts.value.find((entry) => entry.id === id)?.name ?? String(id);

  // ---- 在跑任务 ----
  const clock = ref(Date.now());
  const runningOf = (profile: CharacterProfile): RunningJob[] => {
    const id = esiIdOf(profile);
    if (id === undefined || !hasScope(id, 'jobs')) return [];
    return parseRunning(characters.data[id]?.jobs ?? [], id, clock.value);
  };
  /** 参与角色的全部工业任务，包括最近交付的 */
  const jobRows = computed<EsiJobRow[]>(() => scopedIds('jobs').flatMap((id) => characters.data[id]?.jobs ?? []));
  const allRunning = computed(() => memberProfiles.value.flatMap(runningOf));

  const busy = reactive<Record<CrewKind, boolean>>({ jobs: false, skills: false });
  const results = ref<Partial<Record<CrewKind, Record<number, RefreshResult>>>>({});
  const waitMs = (kind: CrewKind, ids = scopedIds(kind)) => Math.max(0, ...ids.map((id) => characters.waitMs(id, kind)));
  const updatedAt = (kind: CrewKind) => {
    const times = scopedIds(kind).map((id) => characters.statusOf(id, kind).updatedAt ?? 0);
    return times.length > 0 && times.every((time) => time > 0) ? Math.min(...times) : undefined;
  };
  const errorOf = (kind: CrewKind) => {
    for (const id of scopedIds(kind)) {
      const status = characters.statusOf(id, kind);
      if (status.error) return { id, kind: status.error, seconds: status.retryAfterSeconds };
    }
    return undefined;
  };
  /** 手动刷新所有参与角色的在跑任务（两次之间有最小间隔，间隔内不请求） */
  async function refreshJobs() {
    busy.jobs = true;
    const out: Record<number, RefreshResult> = {};
    try {
      for (const id of scopedIds('jobs')) out[id] = await characters.refresh(id, 'jobs');
    } finally {
      clock.value = Date.now();
      busy.jobs = false;
      results.value = { ...results.value, jobs: out };
    }
  }

  // ---- 已登录角色 → 技能档案（手动；已有技能数据的直接用，没有的才请求） ----
  const skillTargets = computed(() => accounts.value.filter((entry) => entry.scopes.includes(SCOPE_SKILLS) && !entry.needsLogin));
  async function importEsiSkills() {
    busy.skills = true;
    const out: Record<number, RefreshResult> = {};
    try {
      for (const entry of skillTargets.value) {
        await characters.load(entry.id);
        if (!characters.data[entry.id]?.skills) out[entry.id] = await characters.refresh(entry.id, 'skills');
        const skills = characters.data[entry.id]?.skills;
        if (skills) await profiles.saveFromEsi(entry.id, entry.name, skills);
      }
    } finally {
      busy.skills = false;
      results.value = { ...results.value, skills: out };
    }
  }
  /** 已登录、有技能权限但还没有档案的角色数 */
  const missingProfiles = computed(
    () => skillTargets.value.filter((entry) => !profiles.characters.some((profile) => profile.id === `esi-${entry.id}`)).length,
  );

  const grantQuery = (kind: CrewKind, redirect: string) => {
    const id = missingScope(kind)[0] ?? tokens.activeId ?? undefined;
    const current = accounts.value.find((entry) => entry.id === id)?.scopes ?? [];
    return { character: id, scope: [...new Set([...current, SCOPE_OF[kind]])].join(' '), redirect };
  };

  return {
    slotIds,
    slotIdsReady,
    memberProfiles,
    accounts,
    esiIdOf,
    esiMembers,
    runningOf,
    allRunning,
    jobRows,
    scopedIds,
    busy,
    results,
    waitMs,
    updatedAt,
    errorOf,
    refreshJobs,
    importEsiSkills,
    skillTargets,
    missingProfiles,
    missingScope,
    nameOfCharacter,
    grantQuery,
  };
}
