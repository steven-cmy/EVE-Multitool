# 制造手算夹具（改装件、T2）

这里的夹具不是游戏截图，而是**手算的黄金样本 + SDE 数据**：

- 输入：SDE 里读到的蓝图、改装件与建筑属性（版本与 typeID 写在每个 JSON 的 `source` 里）；
- 期望值：独立于应用代码、用明文算术（见各 JSON 的 `arithmetic`）算出来的，测试用应用的纯函数复算比对；
- 价格是构造的整数，不是市场数据。

它们核对的是“公式实现与手算一致”，不是“游戏里实测一致”。

另有两份不是手算的：

- `sde-rig-filters.json`：官方 SDE 里改装件对哪些产物生效的两张原表，用来核对 `rigs.ts`；
- `everef-industry-cost.json`：EVE Ref 工业计算器的结果，用来核对 T2 / T3 的制造时间和发明任务费基数。

公式口径参考 EVE University Wiki（CC BY-SA，只引用公式与数字，不复制页面文字）。

复算测试：`src/modules/industry/domain/__tests__/rigs.spec.ts`。
