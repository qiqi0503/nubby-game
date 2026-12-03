# game.json 说明（微信小游戏包配置）

> game.json 必须是**纯 JSON**（不允许注释），因此用途说明写在这里。
> 版本：2026-11-25 ｜ 维护：W8 真机前准备

## 1. 字段逐条解释

| 字段 | 值 | 依据 |
|---|---|---|
| `deviceOrientation` | `portrait` | 小游戏竖屏；P2 设计稿为 1080×2400（33 号文档 §0） |
| `showStatusBar` | `false` | 全屏沉浸，HUD 自绘；避免状态栏挤压安全区 |
| `networkTimeout.request` | 10000 | 预留（当前无网络请求） |
| `networkTimeout.downloadFile` | 30000 | 分包/资源下载走客户端，此值仅为占位 |
| `subpackages[]` | 6 条 | 与代码 `P2_SUBPKGS`（`index.html:6156`）**逐字一致** |

## 2. 六个分包

| name | root | 用途（对应 `p2SubpackageForScene`，`index.html:6158`） | 现状 |
|---|---|---|---|
| `scene_bm` | `subpackages/scene_bm/` | 黑市 `blackmarket` / 黑市门 `bmdoor` | 空（仅 `.gitkeep`） |
| `scene_boss` | `subpackages/scene_boss/` | Boss 预告 `bossteaser` + Boss 战素材 | 空 |
| `scene_cafe` | `subpackages/scene_cafe/` | 咖啡馆 `cafe` | 空 |
| `fx` | `subpackages/fx/` | 抓丹机 `claw` / 事件 `event` / 礼物 `gift` | 空 |
| `ui_rest` | `subpackages/ui_rest/` | 标题 `title` / 章末 `chapterend` / 每日 `daily` / 排行 `rank` / 丹市 `shop` | 空 |
| `zone456` | `subpackages/zone456/` | 第 4–6 章背景（P2 首版只有 3 章，预留） | 空 |

目录约定（见 `subpackages/README.md`）：`subpackages/<name>/sprites/`、`subpackages/<name>/audio/`。

## 3. 为什么是 `subpackages` 而不是 `subPackages`

两种写法在微信文档的不同页面都出现过（小游戏「分包加载 / 并行下载」页用 `subpackages`，试玩页与部分小程序文档用 `subPackages`，官方把后者称为前者的别名）。
本文件取 **`subpackages`**（小游戏侧主口径）。若微信开发者工具上传时提示未知字段或分包未生效，**改成 `subPackages`** 再试一次即可，其余字段不变。

## 4. 体积口径（来自 `docs/P2真机准备清单.md` §1）

- 主包（首包）≤ **4,000,000 B**（官方「首包大小限制不超过 4M」）
- 全部分包合计 ≤ **30,000,000 B**（官方「所有分包总大小限制不超过 30M」）
- 单包建议 ≤ 4 MB（官方未单列，但单包越大下载越慢）

当前实测（T2 后）：主包 2,746,379 B、三章分包合计 3.85 MiB、全量基线 ≈24.2 MiB ⇒ 两项均满足。

## 5. ⚠️ 上真机前的一个结构性前提（不是本文件能解决的）

`webgray/nubby_p2/index.html` 是**浏览器页面**（DOM + `<canvas id="cv">` + `<script src>` + `<base href>`）。
微信小游戏运行环境**没有 DOM、没有 HTML 入口**，入口固定为包根的 `game.js` + `game.json`，画布用 `wx.createCanvas()` 创建。

因此本 game.json 描述的是**目标包结构**；要让它在真机上真正跑起来，还需要：

1. 包根新增 `game.js`（小游戏入口，替代 index.html 的启动序列）
2. 接入 DOM 垫片（`window` / `document` / `Image` / `Audio` / `requestAnimationFrame` → `wx.*`），或用官方 `weapp-adapter`
3. 把 `<script src>` 链路改成小游戏模块加载（`require`），`<base href="../nubby/">` 的越界路径必须消除（小游戏包内不允许 `../` 出包）
4. `assets/`（P1 的 1083 张精灵 + 18 字体 + 237 音频）必须复制进包内或改走小游戏文件系统

详见 `docs/P2真机准备-实施报告.md` §0「P0 阻塞」。
