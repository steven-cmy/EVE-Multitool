/**
 * 工业公式的口径来源与核对状态（纯数据，界面据此给没核对过的数字标“估算”）。
 *
 * - `verified`：已用夹具核对，数字在容差内对上。夹具有两种：游戏截图夹具（`__tests__/fixtures/industry/<id>.json`），
 *   以及文档夹具（`__tests__/fixtures/reprocess-wiki/<id>.json`，EVE University Wiki 的公式与数字交叉核对，不是游戏截图）。
 * - `estimated`：口径来自第三方说明或推算，还没有游戏内数据核对；界面必须标“估算”。
 *
 * 新增或修改公式时在这里登记；`verified` 必须列出至少一个夹具 id，测试会检查夹具文件存在。
 * 夹具框架与新增夹具的流程见 `__tests__/fixtures/industry/README.md`。
 */

export type FormulaStatus = 'verified' | 'estimated';

export interface FormulaSource {
  /** 函数名，形如 `manufacturing.jobCost` */
  id: string;
  status: FormulaStatus;
  /** 口径出处 */
  source: string;
  /** 用来核对的夹具 id（__tests__/fixtures/industry 或 __tests__/fixtures/reprocess-wiki 下的文件名，不含扩展名） */
  fixtures: string[];
  note?: string;
}

export const FORMULA_SOURCES: readonly FormulaSource[] = [
  {
    id: 'manufacturing.materialQuantity',
    status: 'verified',
    source: 'EVE University Wiki；游戏工业窗口',
    fixtures: ['02-expanded-cargohold-npc-otitoh', '03-expanded-cargohold-raitaru-ikami'],
    note: 'ME10 × 20 流程，含建筑材料系数（Raitaru 0.99）与“每流程至少 1 个”。取整规则：各系数（ME、建筑、各改装件）先连乘，保留两位小数后向上取整，再与流程数取较大者；取整按整个任务做一次（Wiki Manufacturing 页：按任务不是按流程）。两位小数是为了消除浮点噪声，与游戏服务端的浮点处理是否逐位一致没有数据可核对。改装件加成未核对（见 manufacturing.rigFactors）。',
  },
  {
    id: 'manufacturing.jobTimeSeconds',
    status: 'verified',
    source: 'EVE University Wiki；游戏工业窗口；SDE 属性 1982（蓝图要求的技能每级缩短制造时间）',
    fixtures: ['02-expanded-cargohold-npc-otitoh', '03-expanded-cargohold-raitaru-ikami', 'everef-industry-cost'],
    note: '技能等级由截图反推（Industry V）；改装件时间加成未核对。蓝图要求的科学 / 舰船建造技能每级 −1%（Mutagenic Stabilization −2%），用 EVE Ref 的 Cerberus、Tengu 核对。取整：连乘后四舍五入到秒；夹具 26095.68 → 26096、30700.8 → 30701 用 round 与 ceil 都对得上，无法区分，所以取整方式本身没有核对到。',
  },
  {
    id: 'manufacturing.jobCost',
    status: 'verified',
    source: 'EVE University Wiki（Manufacturing 页，总任务费 = EIV × (系统成本指数 × 建筑加成 + 设施税 + SCC 附加费 + Alpha 税)）；游戏工业窗口',
    fixtures: ['01-drekavac-npc-jita', '02-expanded-cargohold-npc-otitoh'],
    note: '成本指数和 EIV 取截图当天的 ESI 值，误差来自指数只有 4 位小数。Alpha 税未核对。Exordium 的星系另收 5% 工业税：官方 23.02 补丁说明列了制造、ME / TE 研究和发明；制造按 EIV 的 5% 收，和 SCC 附加费一样单列一行，有玩家在 Manifest 实测。研究和发明按任务费基数的 5% 收是照制造推的，没有截图。',
  },
  {
    id: 'manufacturing.rigFactors',
    status: 'estimated',
    source: 'SDE（工程改装件属性 2593 时间 / 2594 材料 / 2595 费用，2355 / 2356 / 2357 高安 / 低安 / 零安倍数 = 1 / 1.9 / 2.1；建筑 2600 / 2601 / 2602）；EVE University Wiki（改装件按产物类别生效）',
    fixtures: ['rigs-hammerhead-ii-raitaru'],
    note: '系数 = 1 + 加成% × 安等倍数 / 100，多个适用的改装件相乘（有无叠加惩罚未核对）；这是手算夹具核对（实现与手算一致），不是游戏截图——缺：一张装了改装件的游戏工业窗口截图。改装件费用加成（2595）在 SDE 里目前都是 0，只乘到成本指数部分是推断。',
  },
  {
    id: 'manufacturing.rigApplicability',
    status: 'verified',
    source: '官方 SDE industryModifierSources（改装件 → 产物筛选编号）与 industryTargetFilters（编号 → 物品分类和组）',
    fixtures: ['sde-rig-filters'],
    note: '两张原表直接搬进 rigs.ts，夹具逐项比对。SDE 更新后表里新增的组要手动补。',
  },
  {
    id: 'manufacturing.jobSplit',
    status: 'estimated',
    source: 'SDE maxProductionLimit（蓝图流程上限）；BPC 取副本剩余流程；单任务最长 30 天沿用反应口径',
    fixtures: ['t2-hammerhead-ii-bpc'],
    note: '拆分算术有手算夹具；30 天上限在游戏内未单独核对，各任务流程数按平均分配（相差不超过 1）。',
  },
  {
    id: 'manufacturing.profit',
    status: 'estimated',
    source: '游戏规则（卖单收销售税 + 经纪费；直接卖给买单只收销售税）；税率由用户在设置里填',
    fixtures: [],
    note: '税率与经纪费不按 Accounting / Broker Relations 技能与声望自动算，默认值取全站套利设置的 7.5% / 3%；每小时 ISK 按各任务耗时之和折算（每槽位小时）。',
  },
  {
    id: 'reaction.jobCost',
    status: 'verified',
    source: 'EVE University Wiki（Manufacturing 页，总任务费公式）；游戏工业窗口',
    fixtures: ['05-reaction-c3ftm-oijanen'],
    note: 'Athanor，设施税 2.5% 为界面读数；EIV 用基础材料数量（不受改装件影响）。无额外建筑费用系数。',
  },
  {
    id: 'reaction.rigKind',
    status: 'estimated',
    source: 'SDE（反应改装件 2713 / 2714，效果 6969–6975 按 Hyb / Comp / Bio 写入建筑属性 2715–2720）；Wiki Reactions 页（改装件只对对应类型的反应器生效）',
    fixtures: ['05-reaction-c3ftm-oijanen'],
    note: '蓝图组 → 反应类型的映射与官方 SDE 的 industryTargetFilters 16–18 一致（Polymer = Hybrid，Molecular-Forged = Biochemical，Intermediate Materials 和 Unrefined Mineral = Composite）。夹具 05 的配方（Polymer，Hybrid）不吃弹窗里的 Composite 改装件加成，与此推断一致。同类型多个改装件相乘（有无叠加惩罚未核对）。低安 ×1.0、零安 ×1.1、高安不能装（SDE 属性 2356 / 2357，disallowInHighSec）。',
  },
  {
    id: 'reaction.materialQuantity',
    status: 'estimated',
    source: '游戏工业窗口',
    fixtures: ['05-reaction-c3ftm-oijanen'],
    note: '取整沿用制造口径 max(流程数, ceil(round(流程数 × 基础量 × 各系数之积, 2)))，各系数先相乘、最后取整；反应无 ME。截图显示数量等于基础数量：该配方属 Hybrid（Polymer 配方组），弹窗的 -2.0% 是 Composite 改装件的加成（SDE 改装件按类型生效、Wiki 同）。有改装件的反应没有游戏数据核对，待一张 Composite 或 Hybrid 材料改装件的截图证实。',
  },
  {
    id: 'reaction.jobTimeSeconds',
    status: 'estimated',
    source: '游戏工业窗口',
    fixtures: ['05-reaction-c3ftm-oijanen'],
    note: '基础时间 × 流程数 × Reactions 技能（SDE 2660，每级 −4%）× 建筑（Tatara 2721 = 0.75）× 改装件（2713 × 安全系数），最后四舍五入到秒。截图的持续时间被弹窗遮住，最大流程数 240 = 30 天 ÷ 10800 秒与无加成一致；取整用 round 还是 ceil 无法区分（制造夹具两者都对得上）。',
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
    fixtures: ['06-copy-armageddon-otitoh', 'wiki-copy-time'],
    note: '基础时间 = 制造时间 × 80%（Armageddon 14400 ✓，SDE 的 copying.time 已含 80%）× 每份流程 × 份数，已用截图夹具 06 与 Wiki 文档夹具对上。技能系数 0.85 来源未定：Science III（Wiki：每级 −5%）或 Advanced Industry V（每级 −3%，Wiki 是否包含拷贝未证实）；建筑 / 拷贝改装件的叠加未核对，所以整体仍是估算。',
  },
  {
    id: 'research.levelSeconds',
    status: 'verified',
    source: 'EVE University Wiki /Research（CC BY-SA，2026-12-02 读取，只引用公式与数字）；SDE research_material / research_time 的 time = 105 × rank',
    fixtures: ['wiki-research-time'],
    note: '核对了累计时间表（rank 1：105 … 256000 秒）、Wiki 的 rank 200 例子（21000 秒）与 SDE Armageddon（6300 = 105 × 60）；这是 Wiki 文档数字交叉核对，不是游戏截图。技能（Metallurgy / Research 每级 5%，Advanced Industry 每级 3%）与建筑 / 改装件的叠乘方式没有游戏内数据核对。',
  },
  {
    id: 'research.jobCost',
    status: 'estimated',
    source: 'EVE University Wiki /Research（流程价值 = rank 1 累计秒差 × 0.02 / 105 × Σ材料调整价）；官方「Exploration & Industry Balance Rework」（2025-07-18，ME / TE 研究的 SCC 附加费减半为 2%）',
    fixtures: ['wiki-research-time'],
    note: '秒数用 rank 1 的，不乘蓝图 rank；0→1 级的基数正好是 EIV 的 2%，和拷贝、发明同一口径。缺：一张研究任务的游戏截图（同时能看到成本指数与设施税）。官方说明称 SCC 减半是暂时的，没有查到恢复的公告。',
  },
  {
    id: 'blueprints.structureBonus',
    status: 'estimated',
    source: 'EVE University Wiki /Upwell structure（Engineering complexes：Raitaru / Azbel / Sotiyo 对制造与科学任务时间 −15% / −20% / −30%、任务费 −3% / −4% / −5%）；SDE 建筑属性 2602 / 2601 与之一致',
    fixtures: [],
    note: 'Wiki 只给了“制造和科学任务”合并的数字，没有区分 ME / TE 研究、拷贝、发明；游戏内未核对。研究改装件（SDE 属性 2593 / 2595，按安等 ×1 / ×1.9 / ×2.1）在这些任务上的叠加方式也未核对。',
  },
  {
    id: 'invention.inventionProbability',
    status: 'estimated',
    source: 'EVE University Wiki /Invention（CC BY-SA，2026-12-02 读取，只引用公式与数字）；游戏发明窗口',
    fixtures: ['wiki-invention', '04-invention-kikimora-draugur'],
    note: '解码器部分已由截图夹具 04 核对（基础 0.3 × 1.2、技能 0 级 = 36.0%）；技能项的除数 30 / 40 是从 Wiki 页面渲染文字推读的（Wiki 没有数值例子），没有游戏内高技能数据核对，所以整体仍是估算。',
  },
  {
    id: 'invention.outputBlueprint',
    status: 'verified',
    source: 'EVE University Wiki /Invention；游戏发明窗口',
    fixtures: ['wiki-invention', '04-invention-kikimora-draugur'],
    note: '输出蓝图 ME = 2 + 解码器、TE = 4 + 解码器、流程 = SDE 产物数量 + 解码器；截图 04（ME4 / TE14 / 2 流程）与 Wiki 解码器表（8 种）核对。',
  },
  {
    id: 'invention.jobCost',
    status: 'verified',
    source: 'EVE Ref 工业计算器；任务费的形状同拷贝（EIV × 0.02 ×（成本指数 × 建筑系数 + 设施税 + SCC + Alpha 税））',
    fixtures: ['everef-industry-cost'],
    note: 'EIV 取要发明出的产物（T2）的制造材料（ME0）× adjusted_price，不是 T1 的。核对依据是第三方计算器，不是游戏截图。',
  },
  {
    id: 'invention.jobTime',
    status: 'estimated',
    source: 'SDE 发明基础时间；夹具 04（96000 秒无减少）',
    fixtures: ['04-invention-kikimora-draugur'],
    note: '基础时间有夹具核对；Advanced Industry 每级 −3% 与建筑时间加成对发明是否适用未在游戏内核对。',
  },
  {
    id: 'reverse.relicTable',
    status: 'verified',
    source: 'EVE University Wiki /Tech_3_Production 与 /Invention（CC BY-SA，2026-12-02 读取，只引用数字）；SDE 遗物类型',
    fixtures: ['wiki-reverse-engineering'],
    note: '完整 / 残缺 / 破损遗物：基础成功率 26% / 21% / 14%、产出 20 / 10 / 3 流程、基础耗时 1 小时、遗物与数据核心每次消耗，Wiki 与 SDE 一致；这是 Wiki 文档数字交叉核对，不是游戏截图。',
  },
  {
    id: 'reverse.probability',
    status: 'estimated',
    source: '沿用 T2 发明公式（(科学1 + 科学2)/30 + 加密/40，解码器按 T2 规则）',
    fixtures: ['wiki-reverse-engineering'],
    note: 'Wiki 只说 T3 发明与 T2“基本相同”，没有给 T3 的技能公式，也没有确认 T2 解码器表对 T3 同样生效。缺：一张逆向工程任务的游戏截图（成功率与技能等级）。',
  },
  {
    id: 'reverse.outputBlueprint',
    status: 'estimated',
    source: '沿用 T2 发明（ME 2 / TE 4 + 解码器修正）；流程数取 SDE 遗物产物数量',
    fixtures: ['wiki-reverse-engineering'],
    note: '流程数（20 / 10 / 3）有 Wiki 与 SDE 核对；T3 输出蓝图的 ME / TE 以及解码器对它们的修正没有来源。',
  },
  {
    id: 'reverse.outcomePick',
    status: 'estimated',
    source: '官方「Invention updates in Phoebe」（2014-10-30）：玩家直接选种族和子系统，不再随机抽',
    fixtures: ['wiki-reverse-engineering'],
    note: '所以期望成本不乘产物种类数。文章写在更新之前，还没有游戏截图核对。',
  },
  {
    id: 'reverse.jobCost',
    status: 'estimated',
    source: 'EVE Ref 工业计算器（EIV 取 T3 产物的制造材料）；成本指数缺 reverse_engineering 时退回 invention',
    fixtures: ['everef-industry-cost'],
    note: '基数与 EVE Ref 的 Tengu 一致；成本指数用发明的，没有游戏截图核对。遗物市价成交少，常不可靠，所以工具允许手填遗物价格。',
  },
  {
    id: 'reverse.jobTime',
    status: 'estimated',
    source: 'SDE 遗物基础时间（3600 秒）；Wiki：技能与建筑加成可缩短到约 25–30 分钟',
    fixtures: ['wiki-reverse-engineering'],
    note: '基础 1 小时有核对；技能与建筑对时间的具体系数沿用发明（Advanced Industry 每级 −3%、建筑时间系数），Wiki 只给了结果范围。',
  },
  {
    id: 'reprocess.yield',
    status: 'verified',
    source: 'EVE University Wiki /Reprocessing（CC BY-SA，2026-12-02 读取，只引用公式与数字）',
    fixtures: ['wiki-reprocess-yield', 'wiki-reprocess-batch'],
    note: '这是 Wiki 文档数字的交叉核对（NPC 乘算表、Upwell 公式与满配 90.628%、批量取整例子），不是游戏截图。Wiki 正文例子写 69.9% 是笔误，以表格 69.57% 为准。',
  },
  {
    id: 'reprocess.upwellModifiers',
    status: 'estimated',
    source: 'EVE University Wiki /Reprocessing 给出 Rm 0/1/3、Sec 0/0.06/0.12、Sm 0.02/0.055；游戏内属性值未核对',
    fixtures: [],
    note: '缺：建筑精炼改装件在 SDE 里的加成属性值（是否确为 1/3 个百分点、安全等级系数）与建筑自身加成的游戏实测。另外 Wiki 正文称 Tatara 基础 52%，公式给 52.75%，口径待游戏内确认。',
  },
  {
    id: 'reprocess.scrapYield',
    status: 'verified',
    source: 'EVE University Wiki /Reprocessing（CC BY-SA，2026-12-02 读取，只引用公式与数字）',
    fixtures: ['wiki-reprocess-scrap'],
    note: 'Wiki 文档数字交叉核对，不是游戏截图：只吃 Scrapmetal Processing，满技能 55%，不受植入体与改装件影响。',
  },
  {
    id: 'reprocess.npcTax',
    status: 'verified',
    source: 'EVE University Wiki /Reprocessing（CC BY-SA，2026-12-02 读取，只引用公式与数字）',
    fixtures: ['wiki-reprocess-tax'],
    note: '仅核对两个端点：0 声望 5%、6.67 声望 0%。Wiki 文档数字交叉核对，不是游戏截图。',
  },
  {
    id: 'reprocess.npcTaxCurve',
    status: 'estimated',
    source: '线性推算（Wiki 只给端点）；Connections 加成 Wiki 仅有文字描述（V 级约降 25% 税）',
    fixtures: [],
    note: '缺：声望在 0~6.67 之间的实际税率曲线，以及 Connections 对有效声望的具体换算。界面让用户直接填有效声望。建筑税率读取也未核对（手填）。',
  },
  {
    id: 'harvest.moduleYield',
    status: 'verified',
    source: 'EVE University Wiki /Gas cloud harvesting（CC BY-SA，2026-12-02 读取，只引用数字）；SDE 属性 77 / 73',
    fixtures: ['wiki-gas-scoops'],
    note: '核对了 5 种气云铲的周期、每周期采集量、每分钟量与残渣数字；这是 Wiki 文档数字交叉核对，不是游戏截图。气云采集器（Harvester）的 Wiki 表格与 SDE 当前数值对不上，以 SDE 为准、未核对。',
  },
  {
    id: 'harvest.shipBonuses',
    status: 'estimated',
    source: 'SDE 舰船属性与 effect 的 modifierInfo（全部是 postPercent，作用于需要 Gas Cloud Harvesting 的模块）；Wiki 只有文字描述',
    fixtures: [],
    note: '缺：游戏内带技能的舰船采集周期/采集量截图（例如 Venture + Scoop I，Mining Frigate 不同等级），用来确认加成相乘、无堆叠惩罚和取整方式。',
  },
  {
    id: 'harvest.implantAndBurst',
    status: 'estimated',
    source: 'SDE 植入体 durationBonus（-1/-3/-5%）与爆发弹药 warfareBuff 倍数（-15%）；爆发强度的舰船/技能放大未纳入',
    fixtures: [],
    note: '缺：带 Alchemist 植入体和 Mining Laser Optimization / Efficiency 爆发时的游戏内周期与残渣数字；爆发强度倍数目前由用户手填。',
  },
  {
    id: 'harvest.residue',
    status: 'estimated',
    source: 'SDE 属性 3153 / 3154；Wiki 只给出数值，没有解释残渣如何消耗云',
    fixtures: [],
    note: '假设：每周期有 p% 概率额外浪费 m 倍采集量，只加快云的消耗，不改变每小时采到的量。未用游戏内数据核对。',
  },
  {
    id: 'mining.stackingPenalty',
    status: 'verified',
    source: 'EVE University Wiki /Stacking penalties（CC BY-SA，2026-12-02 读取，只引用公式与数字）',
    fixtures: ['wiki-stacking-penalty'],
    note: '核对了公式 e^-(u/2.67)² 给出的 6 个有效率和叠 2~4 个 +10% 的总加成（Wiki 例子用取整的中间值，容差 0.4%）；这是 Wiki 文档数字交叉核对，不是游戏截图。采矿增幅器与指挥爆发各自同组受惩罚，按 Wiki 文字推断。',
  },
  {
    id: 'mining.crystalYield',
    status: 'verified',
    source: 'EVE University Wiki /Mining crystals（CC BY-SA，2026-12-02 读取，只引用数字）；SDE 属性 782 / 3161 / 3160',
    fixtures: ['wiki-mining-crystals'],
    note: '核对了 Simple Asteroid 晶体 A/B 型 I/II 的产量倍数、周期倍数与残渣概率加成；这是 Wiki 文档数字交叉核对，不是游戏截图。晶体生效的矿石来自 SDE typeLists，晶体磨损（volatility）未计入成本。',
  },
  {
    id: 'mining.moduleYield',
    status: 'estimated',
    source: 'SDE 矿机属性 77 / 73；EVE University Wiki /Mining 只有文字描述',
    fixtures: [],
    note: '缺：游戏内带技能、舰船、晶体的矿机周期与每周期采矿量截图，用来确认各项相乘、取整方式，以及没有装晶体的 Modulated 矿机的实际产量。暴击和无人机产量未纳入（用“额外 m³/小时”手填）。',
  },
  {
    id: 'mining.shipBonuses',
    status: 'estimated',
    source: 'SDE 舰船属性与 typeBonus 文本（全部是 postPercent）；Wiki 只有文字描述',
    fixtures: [],
    note: '缺：游戏内各采矿舰船在不同技能等级下的产量/周期截图。采矿驱逐舰的 shipBonusOreDestroyer1 在各舰船上含义不同，目前只对 Pioneer 系与 Outrider 当作产量加成。',
  },
  {
    id: 'mining.skillsAndImplants',
    status: 'estimated',
    source: 'SDE 技能属性（Mining / Astrogeology 每级 +5% 产量，Ice Harvesting 每级 −5% 周期）与植入体属性 434 / 780',
    fixtures: [],
    note: '缺：游戏内带植入体和技能的矿机数字。植入体与技能相乘、不受堆叠惩罚这一点来自 Wiki 的文字描述，没有游戏内数据核对。',
  },
  {
    id: 'mining.residue',
    status: 'estimated',
    source: 'SDE 属性 3153 / 3154 与晶体属性 3159 / 3160；Wiki 只给出数值',
    fixtures: [],
    note: '假设：每周期有 p% 概率额外浪费 m 倍采矿量，只加快矿体消耗，不改变每小时采到的量；晶体加成直接加在矿机的残渣概率上。未用游戏内数据核对。',
  },
  {
    id: 'mining.burst',
    status: 'estimated',
    source: 'SDE 爆发弹药 warfareBuff 倍数（Optimization −15% 周期）；舰船 / 技能对爆发强度的放大未纳入',
    fixtures: [],
    note: '缺：带 Mining Laser Optimization 爆发时的游戏内周期。强度倍数由用户手填（默认 1）。',
  },
  {
    id: 'mining.compression',
    status: 'estimated',
    source: 'SDE compressibleTypes、typeMaterials 与物品体积',
    fixtures: [],
    note: '压缩矿与原矿每份个数与产出相同，按 1:1 压缩；压缩手续费、压缩设备时间和压缩所需的结构没有纳入。',
  },
  {
    id: 'mining.trips',
    status: 'estimated',
    source: '本工具的推算：装满一舱的时间与手填的往返时间',
    fixtures: [],
    note: '假设装满就往返卸货一趟、卸货期间不采矿；运输船趟数 = 每小时运输体积 / 货舱容量。往返时间和运输船容量都由用户手填。',
  },
];

export const formulaSource = (id: string) => FORMULA_SOURCES.find((entry) => entry.id === id);

/** 界面用：这个公式的数字是否需要标“估算” */
export const isEstimated = (id: string) => formulaSource(id)?.status !== 'verified';
