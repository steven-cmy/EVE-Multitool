/**
 * 把开工条件（useJobReadiness 的结果）换成示意图要用的东西：每一段连线的状态，以及悬停说明里的分组。
 *
 * 连线分工：
 *  - 每组材料 → 圆圈：这组材料够不够（蓝图格看蓝图）；
 *  - 圆圈汇总处 → 蓝图：技能够不够；汇总圆圈本身 = 技能和全部材料；
 *  - 蓝图：有没有能用的蓝图；
 *  - 蓝图 → 产物：槽位和设施。
 */
import type { JobReadiness, ReadyKind } from '@/modules/industry/store/useJobReadiness';
import { checkStock, combineStates, type ReadyState } from '@/modules/industry/domain/readiness';
import type { SchematicRow, SchematicTile } from '../IndustrySchematic.vue';
import type { TipGroup, TipNote } from './SchematicTipBody.vue';

type Translate = (key: string, params?: Record<string, unknown>) => string;

export function tileState(tile: SchematicTile, ready: JobReadiness | undefined): ReadyState {
  if (!ready?.active || tile.placeholder) return 'idle';
  if (ready.simulated) return 'sim';
  if (tile.blueprint) return ready.blueprint?.state ?? 'idle';
  return checkStock(ready.stock, tile.typeID, tile.quantity);
}

export interface SchematicStates {
  /** 行 key → 这组材料的状态 */
  rows: Record<string, ReadyState>;
  materials: ReadyState;
  skills: ReadyState;
  /** 汇总圆圈：技能 + 全部材料 */
  all: ReadyState;
  blueprint: ReadyState;
  /** 槽位 + 设施 */
  job: ReadyState;
}

export function schematicStates(rows: readonly SchematicRow[], ready: JobReadiness | undefined): SchematicStates {
  const byRow = Object.fromEntries(
    rows.map((row) => [row.key, combineStates(row.tiles.map((tile) => tileState(tile, ready)))]),
  );
  const materials = combineStates(Object.values(byRow));
  if (!ready?.active) return { rows: byRow, materials, skills: 'idle', all: 'idle', blueprint: 'idle', job: 'idle' };
  // 模拟：只有设施做不了这个活动时才报缺少，其余都不判断
  if (ready.simulated) {
    return {
      rows: byRow,
      materials,
      skills: 'sim',
      all: 'sim',
      blueprint: ready.blueprint ? 'sim' : 'idle',
      job: ready.blocked ? 'missing' : 'sim',
    };
  }
  // 这个活动不要求技能时算满足
  const skills = ready.skills.length > 0 ? combineStates(ready.skills.map((skill) => skill.state)) : 'ok';
  return {
    rows: byRow,
    materials,
    skills,
    all: combineStates([skills, materials]),
    blueprint: ready.blueprint?.state ?? 'idle',
    job: combineStates([ready.slots.state, ready.blocked ? 'missing' : 'idle']),
  };
}

/** 一组材料；have 为 undefined 表示没有库存数据 */
export function materialGroup(row: SchematicRow, ready: JobReadiness | undefined): TipGroup | undefined {
  const tiles = row.tiles.filter((tile) => !tile.placeholder);
  if (tiles.length === 0) return undefined;
  return {
    label: row.label,
    icon: row.icon,
    items: tiles.map((tile) => ({
      typeID: tile.typeID,
      name: tile.name ?? String(tile.typeID),
      need: tile.quantity,
      blueprint: tile.blueprint,
      have: tile.blueprint || ready?.simulated || !ready?.stock ? undefined : (ready.stock[tile.typeID] ?? 0),
      state: tileState(tile, ready),
    })),
  };
}

export function skillGroup(ready: JobReadiness, nameOf: (typeID: number) => string, t: Translate): TipGroup {
  return {
    label: t('industry.ready.skills'),
    icon: 'skills',
    items: ready.skills.map((skill) => ({ ...skill, ...(ready.simulated ? { have: undefined, state: 'sim' as const } : {}), name: nameOf(skill.typeID) })),
    lines: ready.skills.length === 0 ? [{ text: t('industry.ready.noSkills'), state: 'ok' }] : [],
  };
}

export function blueprintGroup(ready: JobReadiness, t: Translate): TipGroup | undefined {
  const check = ready.blueprint;
  if (!check) return undefined;
  const need =
    check.need === 'original'
      ? t('industry.ready.needOriginal')
      : check.need === 'copy'
        ? t('industry.ready.needCopy')
        : t('industry.ready.needAny', { runs: check.runs });
  const have = check.original
    ? t('industry.ready.haveOriginal')
    : check.copyRuns > 0
      ? t('industry.ready.haveCopy', { runs: check.copyRuns })
      : check.state === 'unknown'
        ? undefined
        : t('industry.ready.haveNone');
  return {
    label: t('industry.ready.blueprint'),
    icon: 'blueprint',
    items: [],
    lines: [{ text: need, state: ready.simulated ? 'sim' : check.state }, ...(have && !ready.simulated ? [{ text: have }] : [])],
  };
}

export function jobGroup(ready: JobReadiness, t: Translate): TipGroup {
  const { need, max, running, state } = ready.slots;
  const text =
    max === undefined
      ? t('industry.ready.slotsNeed', { need })
      : running === undefined
        ? t('industry.ready.slotsMax', { need, max })
        : t('industry.ready.slotsFree', { need, max, free: Math.max(0, max - running) });
  return {
    label: t('industry.ready.job'),
    icon: 'job',
    items: [],
    lines: [{ text, state: ready.simulated ? 'sim' : state }, ...(ready.blocked ? [{ text: ready.blocked, state: 'missing' as const }] : [])],
  };
}

/** 说明里要提到哪几种角色数据（没登录、没授权、没读过时给出对应的操作） */
export const KINDS_OF: Record<'material' | 'all' | 'product' | 'job', ReadyKind[]> = {
  material: ['assets'],
  all: ['skills', 'assets'],
  product: ['blueprints'],
  job: ['skills', 'jobs'],
};

export function notesFor(kinds: readonly ReadyKind[], ready: JobReadiness | undefined, t: Translate): TipNote[] {
  if (!ready?.active) return [];
  const notes = kinds.map((kind) => ({
    kind,
    access: ready.access[kind],
    extra:
      kind === 'assets' && ready.access.assets.status === 'loaded'
        ? ready.stockPlace
          ? t('industry.ready.stockAt', { place: ready.stockPlace })
          : t('industry.ready.stockAll')
        : undefined,
  }));
  // 没登录时几种数据的说明一样，只写一次
  return notes[0]?.access.status === 'login' ? notes.slice(0, 1) : notes;
}
