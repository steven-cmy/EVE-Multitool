// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { load_eft, post_load, type Fit } from '@eveshipfit/dogma-engine';
import i18n, { supportedLocales } from '@/core/i18n';
import { calculateFit, initEngineFromBytes } from '../engine/esf';
import { BLOCKING_RULES } from '../placement';

const root = join(__dirname, '../../../../..');

let skills: Record<number, number> = {};

beforeAll(async () => {
  await initEngineFromBytes(
    new Uint8Array(
      readFileSync(join(root, 'node_modules/@eveshipfit/dogma-engine/esf_dogma_engine_bg.wasm')),
    ),
    new Uint8Array(readFileSync(join(root, 'node_modules/@eveshipfit/sde/dist/sde.dat'))),
  );
  const ids = JSON.parse(
    readFileSync(join(__dirname, 'fixtures/all-skills.json'), 'utf8'),
  ) as number[];
  skills = Object.fromEntries(ids.map((id) => [id, 5]));
});

/** 引擎 post_load 会把部分模块状态降回在线；按导入后的状态重新设为启动 */
function activeFit(eft: string): Fit {
  const loaded = load_eft(eft);
  const settled = post_load({ ...loaded, character: { skills } });
  return {
    ...settled,
    items: settled.items.map((item) =>
      ['high', 'medium', 'low'].includes(item.slot.type)
        ? { ...item, state: 'active' as const }
        : item,
    ),
  };
}

function rulesOf(fit: Fit): string[] {
  return (calculateFit(fit, { validate: true }).violations ?? []).map(
    (violation) => violation.rule.type,
  );
}

/** 界面按 fitting.editor.rules.<type> 取文案；八种语言都必须是文字，不能显示键名 */
function expectText(rule: string): void {
  const key = `fitting.editor.rules.${rule}`;
  const previous = i18n.global.locale.value;
  try {
    for (const locale of supportedLocales) {
      i18n.global.locale.value = locale;
      expect(i18n.global.te(key), `${locale}: ${key}`).toBe(true);
      const text = i18n.global.t(key);
      expect(text, `${locale}: ${key}`).not.toBe(key);
      expect(text, `${locale}: ${key}`).not.toBe(rule);
      expect(text.trim().length, `${locale}: ${key}`).toBeGreaterThan(0);
    }
  } finally {
    i18n.global.locale.value = previous;
  }
  expect(BLOCKING_RULES.has(rule as never)).toBe(false);
}

describe('引擎新增的校验规则', () => {
  it('隐形装置开启时，其他启动中的模块提示 active_while_cloaked', () => {
    const fit = activeFit(
      '[Buzzard, t]\nCovert Ops Cloaking Device II\nInterdiction Nullifier II\n5MN Y-T8 Compact Microwarpdrive\n',
    );
    expect(rulesOf(fit)).toContain('active_while_cloaked');
    expectText('active_while_cloaked');
  });

  it('舰船不能隐形时启动隐形装置提示 cannot_cloak', () => {
    const fit = activeFit(
      '[Arazu, t]\nCovert Ops Cloaking Device II\nCynosural Field Generator I\n',
    );
    expect(rulesOf(fit)).toContain('cannot_cloak');
    expectText('cannot_cloak');
  });

  it('被跃迁扰频时启动微型跃迁推进器提示 activation_blocked', () => {
    const scrambler = activeFit('[Rifter, t]\n\nWarp Scrambler II\n');
    const projection = calculateFit(scrambler, { validate: false }).outgoing;
    const fit = { ...activeFit('[Rupture, t]\n\n50MN Microwarpdrive II\n'), incoming: projection };
    expect(rulesOf(fit)).toContain('activation_blocked');
    expectText('activation_blocked');
  });
});
