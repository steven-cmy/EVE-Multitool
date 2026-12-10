import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  buildFitFromEft,
  calculateFit,
  initEngineFromBytes,
  readStats,
} from '../engine/esf';

const root = process.cwd();
const fixturesDir = join(root, 'src/modules/fitting/domain/__tests__/fixtures');
const engineDir = join(root, 'node_modules/@eveshipfit/dogma-engine');
const sdeDir = join(root, 'node_modules/@eveshipfit/sde/dist');
let skills: Record<number, number> = {};

beforeAll(async () => {
  const wasm = new Uint8Array(readFileSync(join(engineDir, 'esf_dogma_engine_bg.wasm')));
  const sde = new Uint8Array(readFileSync(join(sdeDir, 'sde.dat')));
  await initEngineFromBytes(wasm, sde);
  const ids = JSON.parse(readFileSync(join(fixturesDir, 'all-skills.json'), 'utf8')) as number[];
  skills = Object.fromEntries(ids.map((id) => [id, 5]));
});

describe('EHP by damage profile', () => {
  it('uniform 与 100% EM 的 EHP 不同', () => {
    const eft = readFileSync(join(fixturesDir, '01-vargur-rdf/fit.eft'), 'utf8');
    const uniform = readStats(calculateFit(buildFitFromEft(eft, skills)), {
      em: 0.25,
      thermal: 0.25,
      kinetic: 0.25,
      explosive: 0.25,
    });
    const em = readStats(calculateFit(buildFitFromEft(eft, skills)), {
      em: 1,
      thermal: 0,
      kinetic: 0,
      explosive: 0,
    });
    expect(em.ehp.total).not.toBeCloseTo(uniform.ehp.total, 1);
    expect(em.ehp.total).toBeGreaterThan(0);
  });
});
