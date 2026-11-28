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
const engineDir = join(root, 'node_modules/@eveshipfit/dogma-engine');
const sdeDir = join(root, 'node_modules/@eveshipfit/sde/dist');

beforeAll(async () => {
  await initEngineFromBytes(
    new Uint8Array(readFileSync(join(engineDir, 'esf_dogma_engine_bg.wasm'))),
    new Uint8Array(readFileSync(join(sdeDir, 'sde.dat'))),
  );
});

const RIFTER = '[Rifter, Skills test]\n';

describe('技能等级影响结果（P4）', () => {
  it('Navigation 5 级：裂谷级速度 456.25 m/s', () => {
    const fit = buildFitFromEft(RIFTER, { 3449: 5 });
    expect(readStats(calculateFit(fit)).maxSpeed).toBeCloseTo(456.25, 4);
  });

  it('Navigation 3 级：裂谷级速度 419.75 m/s', () => {
    const fit = buildFitFromEft(RIFTER, { 3449: 3 });
    expect(readStats(calculateFit(fit)).maxSpeed).toBeCloseTo(419.75, 4);
  });

  it('空技能对象：裂谷级速度回到基础值 365 m/s', () => {
    const fit = buildFitFromEft(RIFTER, {});
    expect(readStats(calculateFit(fit)).maxSpeed).toBeCloseTo(365, 4);
  });

  it('同一装配全 0 与全 5 的结果不同', () => {
    const all0 = readStats(calculateFit(buildFitFromEft(RIFTER, {})));
    const all5 = readStats(
      calculateFit(
        buildFitFromEft(RIFTER, {
          3449: 5,
          3413: 5,
          3416: 5,
        }),
      ),
    );
    expect(all5.maxSpeed).toBeGreaterThan(all0.maxSpeed);
  });
});
