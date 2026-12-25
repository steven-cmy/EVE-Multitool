import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { SdePlanetSchematic } from '@/core/sde/types';
import { buildPiGraph } from '@/shared/planetary/graph';

/** SDE planetSchematics（2026-12-02 版本，68 条）的原样副本 */
export const records: SdePlanetSchematic[] = readFileSync(join(process.cwd(), 'src/modules/pi/domain/__tests__/fixtures/planetSchematics.jsonl'), 'utf8')
  .trim()
  .split('\n')
  .map((line) => JSON.parse(line) as SdePlanetSchematic);

export const graph = buildPiGraph(records);

/** 按英文名取产物 typeID */
export const idOf = (name: string): number => {
  const record = records.find((r) => r.name.en === name);
  if (!record) throw new Error(`no schematic ${name}`);
  return record.types.find((t) => !t.isInput)!.typeID;
};
