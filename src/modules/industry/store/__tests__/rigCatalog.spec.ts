import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { getRigBonuses, getRigFitInfo } from '@/core/industry';
import { buildRigEntry } from '../../../../../scripts/rigs.mjs';

const fixture = JSON.parse(
  readFileSync(resolve(process.cwd(), 'fixtures/sde/rigs-dogma.json'), 'utf8'),
) as {
  types: {
    typeID: number;
    groupID: number;
    name: { en: string };
    dogmaAttributes: { attributeID: number; value: number }[];
  }[];
};

const installDogmaFetch = () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      const match = /typeDogma\/(\d+)\.json$/.exec(url);
      const record = match
        ? fixture.types.find((entry) => entry.typeID === Number(match[1]))
        : undefined;
      const body = record
        ? { typeID: record.typeID, dogmaAttributes: record.dogmaAttributes, dogmaEffects: [] }
        : undefined;
      return {
        ok: Boolean(body),
        status: body ? 200 : 404,
        json: async () => body,
        text: async () => (body ? JSON.stringify(body) : ''),
      };
    }),
  );
};

beforeEach(() => {
  setActivePinia(createPinia());
  vi.unstubAllGlobals();
  installDogmaFetch();
});

describe('rigs.json 生成值与现有 SDE 读取函数一致', () => {
  it('M / L / XL 三个不同组的改装件字段完全相同', async () => {
    for (const type of fixture.types) {
      const attrs = new Map(type.dogmaAttributes.map((entry) => [entry.attributeID, entry.value]));
      const generated = buildRigEntry(type.typeID, type.groupID, type.name, attrs);
      const bonus = await getRigBonuses(type.typeID);
      const fit = await getRigFitInfo(type.typeID);
      expect({
        materialPercent: generated.materialPercent,
        timePercent: generated.timePercent,
        costPercent: generated.costPercent,
        hiSec: generated.hiSec,
        lowSec: generated.lowSec,
        nullSec: generated.nullSec,
      }).toEqual(bonus);
      expect({ size: generated.size, calibration: generated.calibration }).toEqual(fit);
      expect(generated.name).toEqual(type.name);
      expect(generated.groupID).toBe(type.groupID);
    }
  });
});
