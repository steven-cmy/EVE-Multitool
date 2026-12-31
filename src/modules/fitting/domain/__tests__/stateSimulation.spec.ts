import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { load_eft, post_load } from '@eveshipfit/dogma-engine';
import { calculateFit, initEngineFromBytes, readStats } from '../engine/esf';

const root = process.cwd();
const engineDir = join(root, 'node_modules/@eveshipfit/dogma-engine');
const sdeDir = join(root, 'node_modules/@eveshipfit/sde/dist');
const fixtures = join(root, 'src/modules/fitting/domain/__tests__/fixtures');

let skills: Record<number, number> = {};

beforeAll(async () => {
  await initEngineFromBytes(
    new Uint8Array(readFileSync(join(engineDir, 'esf_dogma_engine_bg.wasm'))),
    new Uint8Array(readFileSync(join(sdeDir, 'sde.dat'))),
  );
  const ids = JSON.parse(readFileSync(join(fixtures, 'all-skills.json'), 'utf8')) as number[];
  skills = Object.fromEntries(ids.map((id) => [id, 5]));
});

const vargur = () =>
  post_load({
    ...load_eft(readFileSync(join(fixtures, '01-vargur-rdf/fit.eft'), 'utf8')),
    character: { skills },
  });

describe('模块状态影响计算（检查数据/抗性）', () => {
  it('装甲抗性装备 offline 后抗性下降、CPU 负载下降', () => {
    const base = vargur();
    const lows = base.items.filter((item) => item.slot.type === 'low');
    const hardener = lows[1];
    expect(hardener).toBeDefined();

    const targetEnvironment = {
      damage_profile: { em: 0.6, thermal: 0.4, kinetic: 0, explosive: 0 },
      reactive_hardener: 'do_not_adapt' as const,
    };
    // 抗性 hardener 是主动装备：只有 active 才生效
    const active = {
      ...base,
      environment: targetEnvironment,
      items: base.items.map((item) =>
        item === hardener ? { ...item, state: 'active' as const } : item,
      ),
    };
    const offline = {
      ...base,
      environment: targetEnvironment,
      items: base.items.map((item) =>
        item === hardener ? { ...item, state: 'offline' as const } : item,
      ),
    };

    const activeStats = readStats(calculateFit(active, { validate: false }));
    const offlineStats = readStats(calculateFit(offline, { validate: false }));

    expect(offlineStats.cpuUsed).toBeLessThan(activeStats.cpuUsed);
    expect(activeStats.resonance.armor.thermal ?? 0).toBeLessThan(
      offlineStats.resonance.armor.thermal ?? 0,
    );
  });

  it('离线装备与移除该装备后的统计一致', () => {
    const base = vargur();
    const lows = base.items.filter((item) => item.slot.type === 'low');
    const target = lows[0];
    expect(target).toBeDefined();

    const offline = {
      ...base,
      items: base.items.map((item) =>
        item === target ? { ...item, state: 'offline' as const } : item,
      ),
    };
    const removed = {
      ...base,
      items: base.items.filter((item) => item !== target),
    };

    expect(readStats(calculateFit(offline, { validate: false }))).toEqual(
      readStats(calculateFit(removed, { validate: false })),
    );
  });

  it('维修装备 offline 与 active 的维修速度不同', () => {
    const base = vargur();
    const repair = base.items.filter((item) => item.slot.type === 'low')[0];
    expect(repair).toBeDefined();

    const offlineStats = readStats(
      calculateFit(
        {
          ...base,
          items: base.items.map((item) =>
            item === repair ? { ...item, state: 'offline' as const } : item,
          ),
        },
        { validate: false },
      ),
    );
    const activeStats = readStats(
      calculateFit(
        {
          ...base,
          items: base.items.map((item) =>
            item === repair ? { ...item, state: 'active' as const } : item,
          ),
        },
        { validate: false },
      ),
    );

    expect(activeStats.repairs.armorEffectiveRepairRate).toBeGreaterThan(
      offlineStats.repairs.armorEffectiveRepairRate,
    );
  });
});
