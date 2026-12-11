import type { ModuleManifest } from '@/core/modules/manifest';
import type { Router } from 'vue-router';
import { loadSettings } from '@/core/settings/settings';
import { registerTypeTabs } from '@/core/modules/typeTabs';
// 只引各模块的清单（体积很小，页面都是懒加载）；模块里的其余代码不会进入首包
import appraisal from '@/modules/appraisal/manifest';
import battleReport from '@/modules/battle-report/manifest';
import character from '@/modules/character/manifest';
import epoch from '@/modules/epoch/manifest';
import fitting from '@/modules/fitting/manifest';
import industry from '@/modules/industry/manifest';
import items from '@/modules/items/manifest';
import logAnalysis from '@/modules/log-analysis/manifest';
import market from '@/modules/market/manifest';
import mining from '@/modules/mining/manifest';
import pi from '@/modules/pi/manifest';
import rdf from '@/modules/rdf/manifest';
import reprocess from '@/modules/reprocess/manifest';

/** 全部模块清单。顺序无关紧要：顶栏顺序看 nav.order，物品详情页标签顺序看 typeTabs.order */
export const allManifests: ModuleManifest[] = [
  items,
  market,
  appraisal,
  mining,
  reprocess,
  pi,
  industry,
  fitting,
  rdf,
  battleReport,
  logAnalysis,
  epoch,
  character,
];

/** 用户在设置里关掉的模块；读一次，修改后刷新页面才生效（路由和顶栏都是启动时定的） */
const disabled = new Set(loadSettings().disabledModules);

/** 实际启用的模块：基础模块一定启用，可选模块看用户设置 */
export const manifests: ModuleManifest[] = allManifests.filter(
  (manifest) => !manifest.optional || !disabled.has(manifest.id),
);

/** 设置里可以开关的模块 */
export const optionalManifests: ModuleManifest[] = allManifests.filter((manifest) => manifest.optional);

for (const manifest of manifests) registerTypeTabs(manifest.typeTabs ?? []);

/** 应用挂载后调用：跑各模块的 setup，一个模块失败不影响其他模块 */
export const startModules = (router: Router): void => {
  for (const manifest of manifests) {
    Promise.resolve()
      .then(() => manifest.setup?.({ router }))
      .catch((error) => console.warn(`[modules] ${manifest.id} setup failed:`, error));
  }
};
