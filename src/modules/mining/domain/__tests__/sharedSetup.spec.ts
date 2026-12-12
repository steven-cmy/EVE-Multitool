// @vitest-environment jsdom
import { nextTick } from 'vue';
import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_SETUP, LEGACY_HARVEST_KEY, STORAGE_KEY, readSetup, resetSharedSetup, sharedSetup } from '../sharedSetup';

beforeEach(() => {
  localStorage.clear();
  resetSharedSetup();
});

describe('采矿共用配置', () => {
  it('没有存储时用默认值', () => {
    expect(readSetup()).toEqual(DEFAULT_SETUP);
  });

  it('存储损坏时用默认值', () => {
    localStorage.setItem(STORAGE_KEY, '{oops');
    localStorage.setItem(LEGACY_HARVEST_KEY, 'nope');
    expect(readSetup()).toEqual(DEFAULT_SETUP);
  });

  it('旧采集配置迁移：气云舰船、模块、植入体，以及还没选过的共用项', () => {
    localStorage.setItem(
      LEGACY_HARVEST_KEY,
      JSON.stringify({
        shipId: 33697,
        moduleId: 28788,
        implantId: 55555,
        profileId: 'p1',
        profileChosen: true,
        burst: 'efficiency',
        burstStrength: 1.5,
        manualHold: 900,
        manualLevels: { 100: 3 },
      }),
    );
    const setup = readSetup();
    expect(setup).toMatchObject({
      shipGas: 33697,
      moduleGas: 28788,
      implantGas: 55555,
      profileId: 'p1',
      profileChosen: true,
      burst: 'efficiency',
      burstStrength: 1.5,
      manualHold: 900,
      manualLevels: { 100: 3 },
      shipOre: DEFAULT_SETUP.shipOre,
    });
  });

  it('已有的采矿配置优先于旧采集配置', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ profileId: 'mine', profileChosen: true, burst: 'optimization', count: 3 }));
    localStorage.setItem(
      LEGACY_HARVEST_KEY,
      JSON.stringify({ profileId: 'old', profileChosen: true, burst: 'efficiency', count: 5, shipId: 1 }),
    );
    expect(readSetup()).toMatchObject({ profileId: 'mine', burst: 'optimization', count: 3, shipGas: 1 });
  });

  it('各处拿到同一个对象，改动只写一份存储并清掉旧的采集存储', async () => {
    localStorage.setItem(LEGACY_HARVEST_KEY, JSON.stringify({ shipId: 7 }));
    const a = sharedSetup();
    const b = sharedSetup();
    expect(a).toBe(b);
    a.burst = 'optimization';
    await nextTick();
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toMatchObject({ burst: 'optimization', shipGas: 7 });
    expect(localStorage.getItem(LEGACY_HARVEST_KEY)).toBeNull();
  });
});
