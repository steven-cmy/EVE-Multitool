import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { post_load, type Fit, type Violation } from '@eveshipfit/dogma-engine';
import { calculateFit, initEngineFromBytes } from '../engine/esf';
import { BLOCKING_RULES, blockingViolation } from '../placement';

const root = process.cwd();

const violation = (type: Violation['rule']['type']): Violation =>
  ({ target: { type: 'item', index: 0 }, rule: { type } }) as Violation;

describe('blockingViolation', () => {
  it('resource / skill 不阻断', () => {
    expect(
      blockingViolation([
        { target: { type: 'ship' }, rule: { type: 'resource', resource: 'cpu', used: 1, available: 0 } } as Violation,
        { target: { type: 'ship' }, rule: { type: 'skill', type_id: 1, required: 1, level: 0 } } as Violation,
      ]),
    ).toBeUndefined();
  });

  it('船体/槽位/改装件限制会阻断', () => {
    for (const type of ['ship_restricted', 'wrong_slot', 'rig_size'] as const) {
      expect(BLOCKING_RULES.has(type)).toBe(true);
      expect(blockingViolation([violation(type)])?.rule.type).toBe(type);
    }
  });
});

describe('引擎船体限制', () => {
  beforeAll(async () => {
    const engineDir = join(root, 'node_modules/@eveshipfit/dogma-engine');
    const sdeDir = join(root, 'node_modules/@eveshipfit/sde/dist');
    await initEngineFromBytes(
      new Uint8Array(readFileSync(join(engineDir, 'esf_dogma_engine_bg.wasm'))),
      new Uint8Array(readFileSync(join(sdeDir, 'sde.dat'))),
    );
  });

  it('大型冰矿压缩装置 I（62628）不能装在裂谷级上', () => {
    const fit = post_load({
      ship: { type_id: 587 },
      items: [{ type_id: 62628, slot: { type: 'high', index: 0 }, state: 'online' }],
    } as Fit);
    const result = calculateFit(fit, { validate: true });
    const violations = (result.violations ?? []) as Violation[];
    expect(violations.some((entry) => entry.rule.type === 'ship_restricted')).toBe(true);
    expect(blockingViolation(violations)?.rule.type).toBe('ship_restricted');
  });
});
