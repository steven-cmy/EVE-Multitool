/**
 * 工业公式的口径来源与核对状态（纯数据，界面据此给没核对过的数字标“估算”）。
 *
 * - `verified`：已用游戏截图夹具（`fixtures/industry/<id>.json`）核对，数字在容差内对上。
 * - `estimated`：口径来自第三方说明或推算，还没有游戏内数据核对；界面必须标“估算”。
 *
 * 新增或修改公式时在这里登记；`verified` 必须列出至少一个夹具 id，测试会检查夹具文件存在。
 * 夹具框架与新增夹具的流程见 `fixtures/industry/README.md`。
 */

export type FormulaStatus = 'verified' | 'estimated';

export interface FormulaSource {
  /** 函数名，形如 `manufacturing.jobCost` */
  id: string;
  status: FormulaStatus;
  /** 口径出处 */
  source: string;
  /** 用来核对的夹具 id（fixtures/industry 下的文件名，不含扩展名） */
  fixtures: string[];
  note?: string;
}

export const FORMULA_SOURCES: readonly FormulaSource[] = [
  {
    id: 'manufacturing.materialQuantity',
    status: 'verified',
    source: 'EVE University Wiki；游戏工业窗口',
    fixtures: ['02-expanded-cargohold-npc-otitoh', '03-expanded-cargohold-raitaru-ikami'],
    note: 'ME10 × 20 流程，含建筑材料系数（Raitaru 0.99）与“每流程至少 1 个”。改装件加成未核对。',
  },
  {
    id: 'manufacturing.jobTimeSeconds',
    status: 'verified',
    source: 'EVE University Wiki；游戏工业窗口',
    fixtures: ['02-expanded-cargohold-npc-otitoh', '03-expanded-cargohold-raitaru-ikami'],
    note: '技能等级由截图反推（Industry V）；改装件时间加成未核对。',
  },
  {
    id: 'manufacturing.jobCost',
    status: 'verified',
    source: 'EVE University Wiki（Manufacturing 页，总任务费 = EIV × (系统成本指数 × 建筑加成 + 设施税 + SCC 附加费 + Alpha 税)）；游戏工业窗口',
    fixtures: ['01-drekavac-npc-jita', '02-expanded-cargohold-npc-otitoh'],
    note: '成本指数和 EIV 取截图当天的 ESI 值，误差来自指数只有 4 位小数。Alpha 税未核对。',
  },
  {
    id: 'reaction.jobCost',
    status: 'verified',
    source: 'EVE University Wiki（Manufacturing 页，总任务费公式）；游戏工业窗口',
    fixtures: ['05-reaction-c3ftm-oijanen'],
    note: 'Athanor，设施税 2.5% 为界面读数；EIV 用基础材料数量（不受改装件影响）。无额外建筑费用系数。',
  },
  {
    id: 'reaction.materialQuantity',
    status: 'estimated',
    source: '游戏工业窗口',
    fixtures: ['05-reaction-c3ftm-oijanen'],
    note: '显示数量等于基础数量。推断原因：该配方属 Hybrid Polymers，弹窗的 -2.0% 是 Composite 的改装件加成（Wiki：改装件只对各自反应器类型生效）。待 Composite 截图证实。',
  },
  {
    id: 'reaction.jobTimeSeconds',
    status: 'estimated',
    source: '游戏工业窗口',
    fixtures: ['05-reaction-c3ftm-oijanen'],
    note: '截图持续时间与基础 10800 秒一致（无加成）；时间改装件对 Composite 的效果与 Reactions 技能的作用未能核对。',
  },
  {
    id: 'copying.jobCost',
    status: 'estimated',
    source: 'EVE University Wiki（Research 页，拷贝费）；游戏工业窗口',
    fixtures: ['06-copy-armageddon-otitoh'],
    note: '公式与 Wiki 一致（指数 × 份数 × 每份流程 × 0.02 × EIV，再加设施税 0.25% 与 SCC 4%）。数值差 0.56%：截图没显示成本指数，反推为 4.47%，ESI 当天 4.52%。补一张能看到成本指数的截图即可核对。',
  },
  {
    id: 'copying.jobTimeSeconds',
    status: 'estimated',
    source: 'EVE University Wiki（Research 页，拷贝时间）；游戏工业窗口',
    fixtures: ['06-copy-armageddon-otitoh'],
    note: '基础时间 = 制造时间 × 80%（Armageddon 14400 ✓）× 每份流程 × 份数，已对上。技能系数 0.85 来源未定：Science III 或 Advanced Industry V。',
  },
  {
    id: 'invention.inventionProbability',
    status: 'estimated',
    source: '第三方工具说明（方案 I4）',
    fixtures: [],
    note: '成功率公式尚无游戏内数据核对。',
  },
  {
    id: 'invention.outputBlueprint',
    status: 'estimated',
    source: '第三方工具说明；游戏发明窗口',
    fixtures: ['04-invention-kikimora-draugur'],
    note: '该夹具只给出输出图的 ME/TE/流程数，没有成功率，所以整体仍按估算处理。',
  },
  {
    id: 'reprocess.yield',
    status: 'estimated',
    source: 'EVE University Wiki（Reprocessing 页：NPC 站与 Upwell 产率公式、Wiki 例表 69.57%、满配 Tatara 90.63%）',
    fixtures: [],
    note: '公式与 Wiki 表格数字一致，单测已覆盖；尚无游戏精炼窗口截图核对，改装件与建筑加成的属性口径待实测。',
  },
  {
    id: 'reprocess.scrapYield',
    status: 'estimated',
    source: 'EVE University Wiki（Reprocessing 页，Scrapmetal reprocessing）',
    fixtures: [],
    note: '只吃 Scrapmetal Processing，基础 NPC 站 30%~50%、建筑 50%；待截图核对。',
  },
  {
    id: 'reprocess.npcTax',
    status: 'estimated',
    source: 'EVE University Wiki（Reprocessing 页，Equipment tax：声望 0 时 5%，6.67 时 0%）',
    fixtures: [],
    note: '两个端点来自 Wiki，中间按线性推算；Connections 加成口径未核对，界面直接让用户填有效声望。',
  },
];

export const formulaSource = (id: string) => FORMULA_SOURCES.find((entry) => entry.id === id);

/** 界面用：这个公式的数字是否需要标“估算” */
export const isEstimated = (id: string) => formulaSource(id)?.status !== 'verified';
