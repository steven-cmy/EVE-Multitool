// @vitest-environment node
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { getTypeTabs } from '@/core/modules/typeTabs';
import { manifests } from '@/app/modules';
import { tools } from '@/app/registry';

const modulesDir = fileURLToPath(new URL('../../modules/', import.meta.url));

describe('模块清单', () => {
  it('每个模块目录都有清单，且都已登记到 app/modules.ts', () => {
    const dirs = readdirSync(modulesDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
    expect(manifests.map((m) => m.id).sort()).toEqual(dirs);
  });

  it('清单里的入口都指向本模块自己的路由', () => {
    for (const manifest of manifests) {
      const names = new Set(manifest.routes.map((r) => r.name));
      for (const tool of manifest.nav ?? []) {
        expect(names.has(tool.route), `${manifest.id}: 路由 ${tool.route}`).toBe(true);
      }
    }
  });

  it('顶栏入口的顺序保持不变', () => {
    expect(tools.map((t) => t.route)).toEqual([
      'market',
      'appraisal',
      'mining',
      'reprocess',
      'pi',
      'industry',
      'industry-plan',
      'fitting',
      'starbase',
      'rdf',
      'battle-report',
      'intel',
      'log-analysis',
      'epoch',
      'overview',
      'text-editor',
      'map',
      'agents',
      'dungeons',
      'wormhole',
      'icons',
    ]);
  });

  it('物品详情页标签的顺序保持不变', () => {
    expect(getTypeTabs().map((t) => t.key)).toEqual([
      // 只在开发环境有，测试也算开发环境
      'preview',
      'bodyPreview',
      'variations',
      'usedBy',
      'usedWith',
      'refinesInto',
      'refinedFrom',
      'lpOffers',
      'industry',
      'process',
      'pi',
      'mine',
      'wormhole',
      'starbase',
    ]);
  });
});
