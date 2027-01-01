# spawns.json 和 escalations.json 的来源和授权

`spawns.json` 和 `escalations.json` 整理自 [EVE University Wiki](https://wiki.eveuniversity.org/) 的副本和任务页面，
按 [Creative Commons Attribution-ShareAlike 4.0](https://creativecommons.org/licenses/by-sa/4.0/)（CC BY-SA 4.0）使用。
这个目录里的这两个文件也按同一份授权提供，不随仓库其余部分的 GPL-3.0。

- **作者**：各页面的作者写在每页的历史里。用到的页面、网址、修订号和修订时间列在文件的 `pages` 里。
- **改动**：从页面原文里取出房间、波次、怪、数量、触发条件和掉落，去掉其余内容；怪名换成游戏的物品编号；
  触发条件归成几类；房间和刷新区与游戏客户端的数据配对，对不上的标“未核对”。
  `escalations.json` 只取出哪个站点可能触发哪个远征，只有一边的页面写了的标“未核对”。
- **怎么生成**：`scripts/dungeon-wiki/build.mjs` 和 `escalations.mjs`。原文在仓库的 `feature/dungeon-wiki-data` 分支。

---

`spawns.json` and `escalations.json` are adapted from the combat site and mission pages of the EVE University Wiki, licensed under
CC BY-SA 4.0, and are themselves available under CC BY-SA 4.0. Pages, URLs and revisions are listed in the files.
Rooms, waves, NPCs, counts, triggers and drops were extracted, names were mapped to type IDs, and the result was
matched against game client data;
`escalations.json` only records which site may escalate to which expedition. No endorsement by EVE University is implied.
