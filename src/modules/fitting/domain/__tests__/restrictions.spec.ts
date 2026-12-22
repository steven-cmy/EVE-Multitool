// @vitest-environment node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { load_eft, post_load, type Fit, type State } from '@eveshipfit/dogma-engine';
import { computeFit } from '../engine/compute';
import { initEngineFromBytes } from '../engine/esf';

const root = join(__dirname, '../../../../..');

beforeAll(async () => {
  await initEngineFromBytes(
    new Uint8Array(
      readFileSync(join(root, 'node_modules/@eveshipfit/dogma-engine/esf_dogma_engine_bg.wasm')),
    ),
    new Uint8Array(readFileSync(join(root, 'node_modules/@eveshipfit/sde-pyfa/dist/sde.dat'))),
  );
});

/** 读 EFT，把指定模块设成给定状态，其余模块在线 */
function restrictionsOf(eft: string, active: string[], state: State = 'active') {
  const loaded = post_load({ ...load_eft(eft), environment: { security: 'null_sec' } } as Fit);
  const fit: Fit = {
    ...loaded,
    items: loaded.items.map((item) => {
      if (!['high', 'medium', 'low'].includes(item.slot.type)) {
        return item;
      }
      return { ...item, state: active.includes(String(item.type_id)) ? state : 'online' };
    }),
  };
  return computeFit(fit, { validate: false }).stats.restrictions!;
}

const NAGLFAR = '[Naglfar, t]\nSiege Module II\n\nDamage Control II\n';
const ONYX = '[Onyx, t]\nWarp Disruption Field Generator II\n';
const AVATAR = "[Avatar, t]\n'Judgment' Electromagnetic Doomsday\n";

describe('模块开启时的限制', () => {
  it('攻城：无法跃迁、停靠、系留；关着时没有限制', () => {
    expect(restrictionsOf(NAGLFAR, ['4292'])).toMatchObject({
      warp: true,
      dock: true,
      tether: true,
      assistance: false,
    });
    expect(restrictionsOf(NAGLFAR, [])).toMatchObject({ warp: false, dock: false, tether: false });
  });

  it('诱导力场：无法接受远程协助（只写在游戏代码里的效果，按模块属性判断）', () => {
    expect(restrictionsOf(ONYX, ['4248']).assistance).toBe(true);
  });

  it('末日：开着时无法跃迁，开火后 300 秒禁跳 / 禁隐形、30 秒无法移动', () => {
    expect(restrictionsOf(AVATAR, ['24550'])).toMatchObject({
      warp: true,
      afterFire: { noJumpOrCloak: 300, immobile: 30 },
    });
  });

  it('侦察连接器：装着就限速 4000 m/s（引擎已处理），开着时无法跃迁、停靠、隐形', () => {
    const fast = [
      '[Stiletto, t]',
      'Overdrive Injector System II',
      'Overdrive Injector System II',
      'Nanofiber Internal Structure II',
      '',
      '5MN Microwarpdrive II',
      'Entosis Link II',
      '',
      '',
      'Small Polycarbon Engine Housing II',
      'Small Polycarbon Engine Housing II',
      '',
    ].join('\n');
    const speedOf = (active: string[]) => {
      // 全 5 技能（技能列表取对拍夹具里的）
      const { skillIDs } = JSON.parse(
        readFileSync(join(__dirname, 'fixtures/pyfa/cases.json'), 'utf8'),
      ) as { skillIDs: number[] };
      const skills = Object.fromEntries(skillIDs.map((id) => [id, 5]));
      const loaded = post_load({
        ...load_eft(fast),
        character: { skills },
        environment: { security: 'null_sec' },
      } as Fit);
      return computeFit(
        {
          ...loaded,
          items: loaded.items.map((item) =>
            ['high', 'medium', 'low'].includes(item.slot.type)
              ? { ...item, state: active.includes(String(item.type_id)) ? 'active' : 'online' }
              : item,
          ),
        },
        { validate: false },
      ).stats;
    };
    // 5MN MWD II = 440，Entosis Link II = 34595
    expect(speedOf(['440']).maxSpeed).toBe(4000);
    expect(speedOf(['440']).restrictions).toMatchObject({ warp: false, dock: false, cloak: false });
    expect(speedOf(['440', '34595']).restrictions).toMatchObject({
      warp: true,
      dock: true,
      cloak: true,
      assistance: false,
    });
  });
});
