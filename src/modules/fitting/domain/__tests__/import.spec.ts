import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  load_dna,
  load_eft,
  load_esi_fitting,
  save_esi_fitting,
} from '@eveshipfit/dogma-engine';
import { initEngineFromBytes } from '../engine/esf';
import { normalizeDna } from '../dna';

const root = process.cwd();
const engineDir = join(root, 'node_modules/@eveshipfit/dogma-engine');
const sdeDir = join(root, 'node_modules/@eveshipfit/sde/dist');
const fixtures = join(root, 'src/modules/fitting/domain/__tests__/fixtures');

beforeAll(async () => {
  await initEngineFromBytes(
    new Uint8Array(readFileSync(join(engineDir, 'esf_dogma_engine_bg.wasm'))),
    new Uint8Array(readFileSync(join(sdeDir, 'sde.dat'))),
  );
});

describe('DNA / ESI 装配导入（P7）', () => {
  it('load_dna 读取 Vargur 的 pyfa DNA（含 EVE HTML 转义），舰船与模块数量正确', () => {
    const raw = readFileSync(join(fixtures, '01-vargur-rdf/dna.txt'), 'utf8').trim();
    const fit = load_dna(normalizeDna(raw));
    expect(fit.ship.type_id).toBe(28665);
    expect(fit.items.length).toBeGreaterThan(10);
  });

  it('load_esi_fitting 接受字符串 flag（HiSlot0 / DroneBay / Cargo）', () => {
    const fit = load_esi_fitting({
      name: 'ESI test',
      ship_type_id: 587,
      items: [
        { flag: 'HiSlot0', quantity: 1, type_id: 2889 },
        { flag: 'DroneBay', quantity: 5, type_id: 2205 },
        { flag: 'Cargo', quantity: 100, type_id: 178 },
      ],
    });
    expect(fit.ship.type_id).toBe(587);
    expect(fit.items).toHaveLength(3);
    const high = fit.items.find((item) => item.slot.type === 'high');
    expect(high?.type_id).toBe(2889);
    const drone = fit.items.find((item) => item.slot.type === 'drone_bay');
    expect(drone?.quantity).toBe(5);
  });

  it('save_esi_fitting → load_esi_fitting 保留舰船与模块集合', () => {
    const eft = readFileSync(join(fixtures, '05-khizriel-turret/fit.eft'), 'utf8');
    const original = load_eft(eft);
    const exported = save_esi_fitting(original);
    const imported = load_esi_fitting(exported);
    expect(imported.ship.type_id).toBe(original.ship.type_id);
    const ids = (fit: { items: { type_id: number }[] }) =>
      fit.items.map((item) => item.type_id).sort((a, b) => a - b);
    expect(ids(imported)).toEqual(ids(original));
  });
});
