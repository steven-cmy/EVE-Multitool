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
    source: 'EVE University Wiki；游戏工业窗口',
    fixtures: ['01-drekavac-npc-jita', '02-expanded-cargohold-npc-otitoh'],
    note: '成本指数和 EIV 取截图当天的 ESI 值，误差来自指数只有 4 位小数。Alpha 税未核对。',
  },
  {
    id: 'reaction.jobCost',
    status: 'verified',
    source: '游戏工业窗口（与制造任务费同一公式，成本指数换成反应指数）',
    fixtures: ['05-reaction-c3ftm-oijanen'],
    note: 'Athanor，设施税 2.5% 为界面读数；EIV 用基础材料数量（不受改装件影响）。无额外建筑费用系数。',
  },
  {
    id: 'reaction.materialQuantity',
    status: 'estimated',
    source: '游戏工业窗口',
    fixtures: ['05-reaction-c3ftm-oijanen'],
    note: '界面显示数量等于基础数量，没有体现弹窗的材料消耗 -2.0%（未决，见夹具 openQuestions）。',
  },
  {
    id: 'reaction.jobTimeSeconds',
    status: 'estimated',
    source: '游戏工业窗口',
    fixtures: ['05-reaction-c3ftm-oijanen'],
    note: '持续时间被弹窗遮住，时间改装件与 Reactions 技能的效果未能核对。',
  },
  {
    id: 'copying.jobCost',
    status: 'estimated',
    source: '游戏工业窗口；EVE University Wiki',
    fixtures: ['06-copy-armageddon-otitoh'],
    note: '公式形状已对上（EIV × 0.02 × 每份流程 × 份数），数值差 0.56%：截图没有显示成本指数和设施税。补一张带这两项的截图即可核对。',
  },
  {
    id: 'copying.jobTimeSeconds',
    status: 'estimated',
    source: '游戏工业窗口',
    fixtures: ['06-copy-armageddon-otitoh'],
    note: '基础时间 × 每份流程 × 份数后还差一个 0.85 的系数，来源未知（可能是 Science 技能）。',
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
];

export const formulaSource = (id: string) => FORMULA_SOURCES.find((entry) => entry.id === id);

/** 界面用：这个公式的数字是否需要标“估算” */
export const isEstimated = (id: string) => formulaSource(id)?.status !== 'verified';
