# P2 微信小游戏分包目录（2026-11-27 更新）

> **口径变更**：早期设想的「6 个场景分包」已作废。原因是 `webgray/nubby/assets/sprites/art.js:49`
> 的 `loadRest(prefix)` 会一次性加载**所有非 core 精灵**且**只从一个 prefix 取**，按场景把精灵拆到
> 6 个目录必然 404。现在的实际做法见下。

## 现在的分包结构（唯一方案）

**只有一个普通分包**，根目录 `subpackages/assets/`：

| 项目 | 内容 |
|---|---|
| 分包 `assets` | sprites（所有非 core 精灵）、audio（全部 m4a）、p2、items、perks、fonts（非 core） |
| 主包 | `game.js` / `shim.js` / `bundle.js` / `game.json` / `project.config.json` / `openDataContext/` + core 字体 8 个 + core 精灵 56 个 + eager 精灵 13 个 + 冻结冰贴图 12 张 |

实测体积：主包 **3,284,693 B（3.13 MiB / 4 MiB）**、分包 **27,083,262 B**、总计 **30,367,955 B（29.0 MiB / 30 MiB）**。

## 这个目录里为什么是空的

**分包内容由构建脚本生成，不在这里手工放素材。** `tools/p2_minigame_build.js` 会：

1. 实时读 `art.js` 的 `A.core` 与 `fonts.js` 的 `F.core` 决定哪些素材留主包；
2. 其余全部写进 `build/minigame/subpackages/assets/`；
3. 生成声明了 `subpackages` 的 `game.json`；
4. 自动写一个 326 B 的占位 `subpackages/assets/game.js`
   —— **每个分包 root 下必须有 `game.js`，否则开发者工具编译直接失败**：
   `game.json: 未找到 ["subpackages"][0]["root"] 对应的 /subpackages/assets/game.js 文件`。

源文件目录保持空即可，`.gitignore` / 空目录无关紧要。

## 运行时加载

- `p2LoadSubpackage(name)` 在 `wx.loadSubpackage` 存在时真调用（约 197 ms）；
- 构建期有 3 条 `TIMING_PATCHES`：`P2Assets.preload`、丹虎立绘 IIFE、`p2EnsureSceneAssets`
  三处都会先等分包就绪再取图（每条补丁必须恰好命中 1 次，否则构建 throw）；
- 资源路径由 10 条 `REWRITES` 在构建期改写成 `subpackages/assets/...`。

## 历史

- 2026-11-27 之前：`game.json` 声明 6 个空分包（`scene_bm` / `scene_boss` / `scene_cafe` / `fx` / `ui_rest` / `zone456`），
  目录只有 `.gitkeep`，运行时走 mock 分支。该方案因 `loadRest` 单 prefix 限制被放弃，目录与声明已删除。
