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
