import type { ModelSource } from '../../src/modules/items/ui/preview/modelApi';

type CheckOptions = { look?: { faction?: string }; parts?: number[] };
type CheckModel = Pick<ModelSource, 'hull' | 'faction'> & { name: { en: string }; slots?: unknown };

export type CheckJob = { title: string; name: string; model: CheckModel; options: CheckOptions };

export function listJobs(source: {
  models: Map<number, CheckModel>;
  skins?: { id: number; name: { en: string }; ships: number[] }[];
  parts?: boolean;
  optionsOf: (
    model: CheckModel,
    chosen: { skin?: number; parts?: number[] },
  ) => Promise<CheckOptions>;
}): Promise<CheckJob[]>;

/** 每一批是 `jobs` 的编号 */
export function batchesOf(jobs: CheckJob[]): number[][];

export function summaryOf(
  jobs: CheckJob[],
  results: ({ error?: string } | undefined)[],
): { title: string; total: number; failed: string[] }[];
