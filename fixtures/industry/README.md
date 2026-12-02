# 工业夹具（游戏截图核对）

每个夹具是一对文件：`<id>.json`（数值与来源）和 `<id>.png`（游戏工业窗口截图）。

## 新增夹具
1. 截图放在本目录，命名 `NN-<物品>-<场景>.png`；同名 `.json` 里至少要有：
   `id`（与文件名一致）、`source.screenshots`（截图文件名）、`activity`、`status`、`hardChecks`、`notes`。
2. `hardChecks.jobCost` 有 `total`、`eivAtFixtureDate`、`costIndexAtFixtureDate`、`tolerancePercent`，
   且 `facility.taxPercent` 是真实读到的设施税（不是反推的）时，测试会自动用 `jobCost()` 复算比对。
3. 用了某个夹具核对的公式，到 `src/tools/industry/formulaSources.ts` 登记为 `verified` 并列出夹具 id；
   没有夹具核对的公式保持 `estimated`，界面会标“估算”。
4. 反推出来的数值（如隐含技能系数）只写在 `implied` 里，不作硬断言。

框架测试：`src/tools/industry/__tests__/fixtures.spec.ts`（校验格式、截图存在、任务费复算、登记的夹具都存在）。

## 参考资料与许可
公式和口径的参考来源之一是 [EVE University Wiki](https://wiki.eveuniversity.org/Industry)（Manufacturing、Research、Reactions、Invention 等页面）。
该 Wiki 内容采用知识共享署名-相同方式共享许可（CC BY-SA）；这里只引用公式和数字作核对，没有复制页面文字或图片。
读取页面时放慢速度、只读需要的页面，不批量抓取。引用某个公式时，请在 `formulaSources.ts` 的 `source` 里写明是哪一页。

已用 Wiki 核对的口径（2026-12-02，页面最后编辑 2026-03-21 附近）：
- 制造总任务费：EIV × (系统成本指数 × 建筑加成 + 设施税 + SCC 附加费 + Alpha 税)；NPC 设施税 0.25%，SCC 4%，Alpha 税 0.25%。
- 拷贝任务费：指数 × 份数 × 每份流程数 × 0.02 × EIV（EIV 取最终物品的制造材料）；拷贝基础时间 = 制造时间 × 80% × 每份流程数 × 份数。
- 反应改装件只对各自的反应器类型生效；反应的系统成本指数按该星系所有反应任务计算。
