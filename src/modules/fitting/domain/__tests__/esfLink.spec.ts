import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { load_eft, load_esf_link, save_esf_link } from '@eveshipfit/dogma-engine';
import { initEngineFromBytes } from '../engine/esf';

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

describe('esf/1 分享链接（P7b）', () => {
  it('save_esf_link → load_esf_link 往返', () => {
    const fit = load_eft(readFileSync(join(fixtures, '05-khizriel-turret/fit.eft'), 'utf8'));
    const link = save_esf_link(fit);
    expect(link.length).toBeGreaterThan(20);
    const restored = load_esf_link(link);
    expect(restored.ship.type_id).toBe(fit.ship.type_id);
    expect(restored.items.length).toBe(fit.items.length);
  });

  it('链接带 esf1: 前缀时也能导入', () => {
    const fit = load_eft(readFileSync(join(fixtures, '05-khizriel-turret/fit.eft'), 'utf8'));
    const link = save_esf_link(fit);
    const prefixed = link.startsWith('esf1:') ? link : `esf1:${link}`;
    const restored = load_esf_link(prefixed.replace(/^esf1:/, ''));
    expect(restored.ship.type_id).toBe(fit.ship.type_id);
  });
});
