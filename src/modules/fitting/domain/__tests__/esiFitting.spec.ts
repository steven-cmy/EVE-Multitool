import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { load_eft, load_esi_fitting, save_esi_fitting, post_load } from '@eveshipfit/dogma-engine';
import { beforeAll, describe, expect, it } from 'vitest';
import { calculateFit, initEngineFromBytes, readStats } from '../engine/esf';

const root = process.cwd();
const fixtures = join(root, 'src/modules/fitting/domain/__tests__/fixtures');

beforeAll(async () => {
  await initEngineFromBytes(
    new Uint8Array(readFileSync(join(root, 'node_modules/@eveshipfit/dogma-engine/esf_dogma_engine_bg.wasm'))),
    new Uint8Array(readFileSync(join(root, 'node_modules/@eveshipfit/sde/dist/sde.dat'))),
  );
});

describe('ESI-style fitting into the engine (as the log tool feeds it)', () => {
  it('a fitting in the ESI saved-fitting shape yields weapon DPS, charges on the module flag included', () => {
    const skillIds = JSON.parse(readFileSync(join(fixtures, 'all-skills.json'), 'utf8')) as number[];
    const skills = Object.fromEntries(skillIds.map((id) => [id, 5]));
    const eft = readFileSync(join(fixtures, '05-khizriel-turret', 'fit.eft'), 'utf8');
    const esi = save_esi_fitting(post_load({ ...load_eft(eft), character: { skills }, environment: {} }));
    expect(esi.items.length).toBeGreaterThan(3);
    const fit = post_load({ ...load_esi_fitting(esi), character: { skills }, environment: {} });
    const stats = readStats(calculateFit(fit, { validate: false }));
    expect(stats.weaponDps).toBeGreaterThan(100);
    // ESI 的装配里，装载的弹药是与模块同一槽位标志上的第二行（日志工具的资产转换按此形态输出）
    const flags = esi.items.map((i) => i.flag);
    expect(flags.length).toBeGreaterThan(new Set(flags).size);
  });
});
