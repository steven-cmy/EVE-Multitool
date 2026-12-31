import type { ModuleManifest } from '@/core/modules/manifest';
import type { Router } from 'vue-router';
import { registerTypeTabs } from '@/core/modules/typeTabs';
// 只引各模块的清单（体积很小，页面都是懒加载）；模块里的其余代码不会进入首包
import agents from '@/modules/agents/manifest';
import appraisal from '@/modules/appraisal/manifest';
import battleReport from '@/modules/battle-report/manifest';
import character from '@/modules/character/manifest';
import dungeon from '@/modules/dungeon/manifest';
import epoch from '@/modules/epoch/manifest';
import fitting from '@/modules/fitting/manifest';
import industry from '@/modules/industry/manifest';
import intel from '@/modules/intel/manifest';
import items from '@/modules/items/manifest';
import logAnalysis from '@/modules/log-analysis/manifest';
import market from '@/modules/market/manifest';
import mining from '@/modules/mining/manifest';
import overview from '@/modules/overview/manifest';
import pi from '@/modules/pi/manifest';
import rdf from '@/modules/rdf/manifest';
import map from '@/modules/map/manifest';
import reprocess from '@/modules/reprocess/manifest';
import starbase from '@/modules/starbase/manifest';
import textEditor from '@/modules/text-editor/manifest';
import wormhole from '@/modules/wormhole/manifest';
import icons from '@/modules/icons/manifest';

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
  starbase,
  rdf,
  map,
  agents,
  dungeon,
  wormhole,
  icons,
  battleReport,
  intel,
  logAnalysis,
  overview,
  textEditor,
  epoch,
  character,
];

/** 启用的模块：全部常开，用户不能关 */
export const manifests: ModuleManifest[] = allManifests;

for (const manifest of manifests) registerTypeTabs(manifest.typeTabs ?? []);

/** 应用挂载后调用：跑各模块的 setup，一个模块失败不影响其他模块 */
export const startModules = (router: Router): void => {
  for (const manifest of manifests) {
    Promise.resolve()
      .then(() => manifest.setup?.({ router }))
      .catch((error) => console.warn(`[modules] ${manifest.id} setup failed:`, error));
  }
};
