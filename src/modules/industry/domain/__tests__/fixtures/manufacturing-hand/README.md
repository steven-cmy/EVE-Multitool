# 制造手算夹具（改装件、T2）

这里的夹具不是游戏截图，而是**手算的黄金样本 + SDE 数据**：

- 输入：SDE 里读到的蓝图、改装件与建筑属性（版本与 typeID 写在每个 JSON 的 `source` 里）；
- 期望值：独立于应用代码、用明文算术（见各 JSON 的 `arithmetic`）算出来的，测试用应用的纯函数复算比对；
- 价格是构造的整数，不是市场数据。

它们核对的是“公式实现与手算一致”，不是“游戏里实测一致”：改装件对哪些产物生效的映射（`rigApplicability`）在 SDE 里没有表，
是按改装件组名推断的，所以在 formulaSources 里仍登记为估算。要升级为已核对，需要一张装了改装件的游戏工业窗口截图（放到 fixtures/industry，参照那里的 README）。

公式口径参考 EVE University Wiki（CC BY-SA，只引用公式与数字，不复制页面文字）。

复算测试：`src/modules/industry/domain/__tests__/rigs.spec.ts`。
