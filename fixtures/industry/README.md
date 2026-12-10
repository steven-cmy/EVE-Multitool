# 工业夹具（游戏截图核对）

每个夹具是一对文件：`<id>.json`（数值与来源）和 `<id>.png`（游戏工业窗口截图）。

## 新增夹具
1. 截图放在本目录，命名 `NN-<物品>-<场景>.png`；同名 `.json` 里至少要有：
   `id`（与文件名一致）、`source.screenshots`（截图文件名）、`activity`、`status`、`hardChecks`、`notes`。
2. `hardChecks.jobCost` 有 `total`、`eivAtFixtureDate`、`costIndexAtFixtureDate`、`tolerancePercent`，
   且 `facility.taxPercent` 是真实读到的设施税（不是反推的）时，测试会自动用 `jobCost()` 复算比对。
3. 用了某个夹具核对的公式，到 `src/modules/industry/domain/formulaSources.ts` 登记为 `verified` 并列出夹具 id；
   没有夹具核对的公式保持 `estimated`，界面会标“估算”。
4. 反推出来的数值（如隐含技能系数）只写在 `implied` 里，不作硬断言。

## 文档夹具（精炼）
截图拿不到的公式可以用“文档夹具”核对：放在 `fixtures/reprocess-wiki/<id>.json`，字段有 `id`（与文件名一致）、`formula`（登记的公式 id）、
`kind`（yield / scrap / tax / batch，决定用哪个函数复算）、`source.wikiPage`、`source.retrievedAt`、`licence`、`cases`（每条含输入、`expected` 与可选 `tolerance`）。
`formulaSources.ts` 里登记的夹具 id 可以是 industry 下的截图夹具，也可以是 reprocess-wiki 下的文档夹具；
文档夹具核对的是 Wiki 文档数字，不是游戏截图，登记时在 `note` 里写清楚，并写明还缺什么。

框架测试：`src/modules/industry/domain/__tests__/fixtures.spec.ts`（校验格式、截图存在、任务费复算、登记的夹具都存在）。

## 参考资料与许可
公式和口径的参考来源之一是 [EVE University Wiki](https://wiki.eveuniversity.org/Industry)（Manufacturing、Research、Reactions、Invention 等页面）。
该 Wiki 内容采用知识共享署名-相同方式共享许可（CC BY-SA）；这里只引用公式和数字作核对，没有复制页面文字或图片。
读取页面时放慢速度、只读需要的页面，不批量抓取。引用某个公式时，请在 `formulaSources.ts` 的 `source` 里写明是哪一页。

精炼页 [Reprocessing](https://wiki.eveuniversity.org/Reprocessing)（2026-12-02 读取一次，只引用公式与数字，同样遵循 CC BY-SA）：
NPC 站乘算表（R/Re/矿种技能）、Upwell 公式 (50+Rm)×(1+Sec)×(1+Sm)×技能×植入体 与满配 90.628%、残骸 yield = 基础 × (1+Scrapmetal×0.02)、
NPC 税两个端点（0 声望 5%、6.67 声望 0%）、120,000 斜长岩批量取整例子，已落成 `fixtures/reprocess-wiki/` 的文档夹具。
页面例子文字的 69.9% 与同页表格 69.57% 不一致（笔误），以表格为准。Wiki 没给足、仍标估算的：改装件与建筑加成的 SDE 属性值、声望中间税率曲线与 Connections 换算、建筑税率读取。

已用 Wiki 核对的口径（2026-12-02，页面最后编辑 2026-03-21 附近）：
- 制造总任务费：EIV × (系统成本指数 × 建筑加成 + 设施税 + SCC 附加费 + Alpha 税)；NPC 设施税 0.25%，SCC 4%，Alpha 税 0.25%。
- 拷贝任务费：指数 × 份数 × 每份流程数 × 0.02 × EIV（EIV 取最终物品的制造材料）；拷贝基础时间 = 制造时间 × 80% × 每份流程数 × 份数。
- 反应改装件只对各自的反应器类型生效；反应的系统成本指数按该星系所有反应任务计算。

## 手算夹具（改装件、T2）
没有截图的口径用手算夹具核对：放在 `fixtures/manufacturing-hand/`（SDE 数据 + 独立手算的期望值，说明见该目录的 README），
由 `src/modules/industry/domain/__tests__/rigs.spec.ts` 复算；`formulaSources.ts` 里可以登记它们的 id，但它们只证明“实现与手算一致”，不等于游戏实测，所以相关公式仍标估算。
