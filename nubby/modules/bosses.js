/* ============================================================================================
 * Nubby's Number Factory 1:1 — P1.4 Boss + 附魔模块
 * 文件：webgray/nubby/modules/bosses.js
 *
 * 范围（P1.4）：
 *   - 8 个普通 Boss（Bedrock Bash! / Pessimism! / Shell Shocked! / Ouch! You Prick! /
 *     Power Outage! / Holiday Cheer! / I've Been Robbed! / Empty boss name）
 *   - 19 个附魔 = 17 个按 facts 实装 + Electron(6)/Nucleus(11) 两条显式 stub（无事件脚本）
 *   - 3 个最终 Boss：Apocalypse/Tony 于 P1.6 实装；GoToHell 按 D15-5/D16 不做
 *
 * 依据（只读）：
 *   - docs/reference/nubby-p1-facts.md §3.1/§3.2/§3.3/§7、docs/reference/nubby-p1-facts.json bosses/enchants/finalBosses
 *   - docs/reference/boss-effects.md
 *   - docs/design/12-P1实施规格与验收.md §2.3（D12-4 附魔不可见）
 *   - docs/design/13-灰盒模块化接口.md §3.6/§4.3
 *   - docs/design/16-数据事实并入裁定.md §8.4
 *
 * 集成接入点（集成人只需一行，本模块不改 index.html）：
 *   enterRound() 中 TIMELINE 类型 3 → NNF.bosses.start(S.round)
 *                      类型 4 → NNF.bosses.startFinal(S.round)
 *   或统一调用：NNF.bosses.sync(type, S.round)（非 Boss 轮会自动清理残留附魔）
 *   建议插在 index.html enterRound() 的 `const type = TIMELINE[S.round] || 0;` 之后、
 *   `if (type === 1) { openShop(); return; }` 之前，这样商店轮也会清掉上一轮 Boss 附魔：
 *     if (window.NNF && NNF.bosses && NNF.bosses.sync) { try { NNF.bosses.sync(type, S.round); } catch (e) {} }
 *   当前 P1.0 宿主 enterRound 只对 type 1 分支，type 3/4 仍按普通轮处理；本模块提供
 *   纯 API + 幂等 install，不依赖宿主自动调用。
 *
 * 加载契约（P1.0 已落地 _framework.js，见 modules/_framework.js 头注释）：
 *   浏览器顺序：data.js → modules/_framework.js → modules/bosses.js → index.html 内联脚本
 *   本模块只调用 NNF.define("bosses", spec)，由框架在宿主 NNF.boot(NNF_HOST) 时统一
 *   setup(host) → install(host)；若框架不存在则退回自带的最小 define/boot 兼容层。
 *
 * 宿主契约（P1.0 现状，见 index.html）：
 *   window.NNF.host = { state, constants, rng, bus, prim, items, perks, counters,
 *                       ui, hooks: { enchants } , ... }
 *   - 宿主 popPeg() 只暴露一个「pop 前」钩子：hooks.enchants[p.ench].onPop(peg, source)
 *     返回 { preventPop, mul, preventHalve }；没有 afterPop / ballHit 钩子。
 *   - host.hooks.enchants 与 index.html 闭包内的 const ENCH_IMPL 是同一对象引用，
 *     所以写入即生效；其中 Bedrock/Negative/Husk 三条是宿主 P1.0 的 legacy 简化版
 *     （Bedrock 不销附魔、Husk 无 destroyOnly），本模块按 facts 精确版覆盖并在
 *     audit().legacyOverridden 留痕（teardown 会恢复原引用）。
 *   - p.ench 存对象名（如 "Bedrock"），与本模块的 ENCHANTS[i].obj 一致；
 *     attach 时同时写 p.enchId（数字），并同时把 adapter 注册到 hooks.enchants[id]
 *     与 hooks.enchants[obj]，兼容两种查表方式。
 *   - 因宿主只有 before 钩子，17 个附魔的 after 语义（HydroBomb/Nitro/SnowGlobe/...）
 *     在 onPop 内同步等价执行；唯一需要「本次 pop 分」的 Crazy 用
 *     (PotentialNum + 本次 baseNum) 作为基数，见 §7 风险。api.hooks(id) 显式暴露
 *     onAttach/onBeforePop/onAfterPop(=null)/onBallHit/onDetach 五个生命周期位。
 *   - 附魔挂上不可见（D12-4）：不写任何渲染字段，p.ench 只被逻辑读取；draw 段不读 ench。
 *
 * 未证实 / 风险（详见文件末尾 §UNVERIFIED 与测试输出）：
 *   - Electron(6) / Nucleus(11)：无任何事件脚本，只占数据位。
 *   - GoToHell：obj_FBoss_GoToHell 无脚本。
 *   - Boss 出现顺序（zone 过滤 + RecentSpEv 去重）只按 facts 的分配表实现，
 *     P1 不验收分布；8 个 Boss 的挂钉数用 forceStart 逐个验收。
 *   - 附魔 EnchTrigType 的 0/1/2 语义未证实：本模块按每个附魔的实际行为归类
 *     when="pop"|"hit"，trigType 仅照抄 doc12 数值。
 *   - Booger(17) 依赖 obj_SnotShot 投射物系统，灰盒无投射物：只记录触发，不生成弹体。
 *   - SnowGlobe 复制数量：doc12「所有其他活钉位置」与 doc13/facts「+1 个临时钉」冲突，
 *     本模块按 doc13 B4（钉数 +1）实现，标未证实。
 *   - Burglar 的 ItemLevel==2 卖价×2：灰盒升级体未接，按 item.level>=1 近似，标未证实。
 *   - 「其他活钉」口径（HydroBomb/Ghillie/Blowfish）只含 base>=1 的永久钉，与宿主
 *     livePegs() 一致；原版 TempPeg 是否计入未证实。
 *   - 宿主 installItem 固定写 augment:0（doc13 §2.2 schema 为 "none"/"corrupted"/"evil"），
 *     evil 道具在 P1.0 无法通过正常流程产生；Burglar 的 evil 分支按 schema 字符串判断。
 * ============================================================================================ */
(function (NNF) {
  "use strict";

  if (!NNF) {
    if (typeof console !== "undefined") console.error("[nnf] bosses: window.NNF 缺失（宿主脚本未执行）");
    return;
  }

  var MOD = "bosses";
  var VERSION = "1.0.0";
  var DATA_VERSION = 1;

  /* ==========================================================================================
   * 1. 内联数据表（来源：docs/reference/nubby-p1-facts.json bosses / enchants / finalBosses）
   * ========================================================================================== */

  // 8 个普通 Boss；id 按 BossEvPegID 顺序（1..8）。
  // evRoundType 是原版事件类型；zone/endless 来自 BossEvZone / BossEvEndless。
  var BOSSES = [
    { id: 1, name: "Bedrock Bash!",    evRoundType: "_BE1", pegCount: 5, enchantId: 2,  zone: 3, endless: true  },
    { id: 2, name: "Pessimism!",       evRoundType: "_BE2", pegCount: 4, enchantId: 5,  zone: 3, endless: true  },
    { id: 3, name: "Shell Shocked!",   evRoundType: "_BE3", pegCount: 3, enchantId: 8,  zone: 2, endless: true  },
    { id: 4, name: "Ouch! You Prick!", evRoundType: "_BE4", pegCount: 2, enchantId: 12, zone: 1, endless: true  },
    { id: 5, name: "Power Outage!",    evRoundType: "_BE5", pegCount: 4, enchantId: 13, zone: 1, endless: true  },
    { id: 6, name: "Holiday Cheer!",   evRoundType: "_BE6", pegCount: 1, enchantId: 18, zone: 2, endless: true  },
    { id: 7, name: "I've Been Robbed!", evRoundType: "_BE7", pegCount: 1, enchantId: 19, zone: 3, endless: true },
    { id: 8, name: "Empty boss name",  evRoundType: "_BE8", pegCount: 0, enchantId: -1, zone: 4, endless: false }
  ];

  // 3 个最终 Boss：P1.6 实装 Apocalypse / Tony；GoToHell 无脚本，保留 stub。
  var FINAL_BOSSES = [
    {
      id: 1, name: "Apocalypse!", evRoundType: "_FBE1", obj: "obj_FBoss_Apocalypse",
      implemented: true,
      mechanic: "每 4 帧在 x∈[749,1145] 落 1 滴血雨，命中第一颗活钉时 halvePeg 并自毁"
    },
    {
      id: 2, name: "Go To Hell!", evRoundType: "_FBE2", obj: "obj_FBoss_GoToHell",
      implemented: false, stub: true,
      reason: "obj_FBoss_GoToHell 无任何事件脚本（facts 未证实 #3；D15-5/D16 裁定不做）"
    },
    {
      id: 3, name: "Tony!?!?", evRoundType: "_FBE3", obj: "obj_FBoss_Tony",
      implemented: true,
      mechanic: "每 choose(15,32) 帧朝 6 个方向之一发射激光；命中活钉时把数字变 1"
    }
  ];

  // 19 个附魔。when：触发语义（本模块按实际行为归类，非 EnchTrigType 的未证实编码）。
  //   "pop" = 钉子被 pop 时触发；"hit" = 球撞上时触发；once=true 表示 Alarm_1 的
  //   EnchTrigCount==0 守卫（只生效一次）；Bedrock/Negative/Husk 走 scr_PopPeg 主干，每次生效。
  // trigType 照抄 docs/design/12 §2.3.4 的 EnchTrigType 列，仅作事实记录。
  var ENCHANTS = [
    { id: 1,  obj: "GNugget",   name: "Golden Nugget",     align: "good",  trigType: 2, when: "pop", once: true,
      effect: "被 pop 时生成 1 个 obj_GhostCoin（+1 金币），一次性",
      source: "gml_Object_obj_Enchant_GNugget_Alarm_1.gml:1-8" },
    { id: 2,  obj: "Bedrock",   name: "Bedrock Peg",       align: "bad",   trigType: 0, when: "pop", once: false,
      effect: "需 pop 3 次才消失：EnchTrigCount<2 时不 pop，仅换裂纹；第 3 次销毁附魔并允许 pop",
      source: "scr_PopPeg.gml:22-59 + obj_Enchant_Bedrock_Alarm_1" },
    { id: 3,  obj: "HydroBomb", name: "Hydrogen Bomb Peg", align: "good",  trigType: 2, when: "pop", once: true,
      effect: "首次 pop → 对全场其他活钉各 scr_PopPeg 一次",
      source: "gml_Object_obj_Enchant_HydroBomb_Alarm_1.gml:1-10" },
    { id: 4,  obj: "Ghillie",   name: "Ghillie Peg",       align: "good",  trigType: 0, when: "pop", once: true,
      effect: "被 pop → 找 PegNum 最高的其他活钉并 pop 它",
      source: "gml_Object_obj_Enchant_Ghillie_Alarm_1.gml:1-20" },
    { id: 5,  obj: "Negative",  name: "Negative Peg",      align: "bad",   trigType: 0, when: "pop", once: false,
      effect: "每次被 pop 置 _NegativePop=1 → 该钉分数按 PegNum*-1 扣（PotentialNum clamp 0..∞）",
      source: "scr_PopPeg.gml:63-71" },
    { id: 6,  obj: "Electron",  name: "Electron Peg",      align: "good",  trigType: 1, when: "none", once: true,
      stub: true, reason: "obj_Enchant_Electron 无任何事件脚本（facts 未证实 #1）",
      effect: "【未证实】文本称被 pop 时强制触发指定槽道具；无脚本，不实装",
      source: "obj_EnchantMGMT_Create_0.gml:78 + text peg_name6" },
    { id: 7,  obj: "Crazy",     name: "Crazy Peg",         align: "good",  trigType: 2, when: "pop", once: true,
      effect: "被 pop 时 scr_AddNumber(PotentialNum*0.5)（含本次 pop 分估算）",
      source: "gml_Object_obj_Enchant_Crazy_Alarm_1.gml:1-6" },
    { id: 8,  obj: "Husk",      name: "Husk Peg",          align: "bad",   trigType: 1, when: "pop", once: false,
      effect: "被 pop 时彻底摧毁：不生成减半钉、不走 Half 逻辑",
      source: "obj_ParPeg_Alarm_2.gml" },
    { id: 9,  obj: "Nitro",     name: "Nitro Peg",         align: "good",  trigType: 2, when: "pop", once: true,
      effect: "首次 pop → 8 个固定偏移（±110/±220 上下左右）各 pop 该处钉",
      source: "gml_Object_obj_Enchant_Nitro_Alarm_1.gml:1-36" },
    { id: 10, obj: "Blowfish",  name: "Blowfish Peg",      align: "mixed", trigType: 2, when: "pop", once: true,
      effect: "首次 pop → 其他每个活钉 3/4 概率 double、1/4 概率 halve",
      source: "gml_Object_obj_Enchant_Blowfish_Alarm_1.gml:1-26" },
    { id: 11, obj: "Nucleus",   name: "Nucleus Peg",       align: "good",  trigType: 1, when: "none", once: true,
      stub: true, reason: "obj_Enchant_Nucleus 无任何事件脚本（facts 未证实 #2）",
      effect: "【未证实】文本称完全 pop 时总分乘 x；无脚本，不实装",
      source: "obj_EnchantMGMT_Create_0.gml:83 + text peg_name11" },
    { id: 12, obj: "Spikey",    name: "Spikey Peg",        align: "bad",   trigType: 1, when: "hit", once: true,
      effect: "球撞上 → ForceKillNubby=true + 球销毁（该钉本身不 pop）",
      source: "gml_Object_obj_Enchant_Spikey_Alarm_1.gml:1-6" },
    { id: 13, obj: "Circuit",   name: "Circuit",           align: "bad",   trigType: 1, when: "hit", once: true,
      effect: "球撞上 → 收集 DisableItem==0 的道具，随机禁用一件（永久）",
      source: "gml_Object_obj_Enchant_Circuit_Alarm_1.gml:1-6" },
    { id: 14, obj: "Smiley",    name: "Smiley Peg",        align: "good",  trigType: 0, when: "pop", once: true,
      effect: "被 pop → 额外加该格 PegNum 分（Alarm_2 版固定 +1，P1 不涉及）",
      source: "gml_Object_obj_Enchant_Smiley_Alarm_1.gml:1-6" },
    { id: 15, obj: "Mutant",    name: "Mutant Peg",        align: "good",  trigType: 0, when: "pop", once: true,
      effect: "与 Smiley 逐行同构：被 pop → 额外加该格 PegNum 分",
      source: "gml_Object_obj_Enchant_Mutant_Alarm_1.gml:1-6" },
    { id: 16, obj: "Psychic",   name: "Psychic Peg",       align: "good",  trigType: 0, when: "pop", once: true,
      effect: "被 pop → 对每个 Psychic 附魔所在格各加一次该格 PegNum 分（N 个叠加 N 倍）",
      source: "gml_Object_obj_Enchant_Psychic_Alarm_1.gml:1-12" },
    { id: 17, obj: "Booger",    name: "Booger Peg",        align: "bad",   trigType: 0, when: "pop", once: true,
      effect: "被 pop → 朝 2 个随机方向各生成 1 个 obj_SnotShot（speed 30）；灰盒无投射物系统",
      unverified: "obj_SnotShot 的命中/伤害规则未提取，灰盒只记录触发不生成弹体",
      source: "gml_Object_obj_Enchant_Booger_Alarm_1.gml:1-13" },
    { id: 18, obj: "SnowGlobe", name: "Snow Globe Peg",    align: "good",  trigType: 0, when: "pop", once: true,
      effect: "被 pop → scr_SpawnPeg(1,id,目标格) 复制（临时钉，回合结束消失，不带附魔）",
      unverified: "复制数量：doc12 写「所有其他活钉位置」，doc13/facts 写 +1；按 +1 实现",
      source: "gml_Object_obj_Enchant_SnowGlobe_Alarm_1.gml:1-9" },
    { id: 19, obj: "Burglar",   name: "Burglar",           align: "bad",   trigType: 1, when: "hit", once: true,
      effect: "球撞上 → 卖掉 ItemInst[2]（第 3 槽），卖价=价格/2，Lv2 ×2，augment==evil 不卖",
      unverified: "灰盒 ItemLevel 未接升级体，卖价×2 按 item.level>=1 近似",
      source: "gml_Object_obj_Enchant_Burglar_Alarm_1.gml:1-15" }
  ];

  /* ==========================================================================================
   * 1b. Tony 表情表（obj_TonyMGMT_Create_0.gml:1-144 的 12 组表情，索引 = SVID）
   *     灰盒没有 SVID（Supervisor 皮肤）系统 → 固定取 0 = spr_TonyXxx 本体。
   *     frames = sprite_get_number(spr_TonyXxx)，由 assets/original/Sprites 的帧文件数实测。
   * ========================================================================================== */
  var TONY_EMOTES = {
    IdleNeutral: { frames: 2, file: "tony_idle_neutral", fps: 12 },
    IdleHappy: { frames: 2, file: "tony_idle_happy", fps: 12 },
    IdleWeird: { frames: 2, file: "tony_idle_weird", fps: 12 },
    IdleSad: { frames: 2, file: "tony_idle_sad", fps: 12 },
    IdleGrimace: { frames: 5, file: "tony_idle_grimace", fps: 12 },
    Talk: { frames: 2, file: "tony_talk", fps: 12 },
    Angry: { frames: 9, file: "tony_angry", fps: 12 },
    Happy: { frames: 4, file: "tony_happy", fps: 12 },
    HeadSwivel: { frames: 11, file: "tony_head_swivel", fps: 12 },
    Sad: { frames: 4, file: "tony_sad", fps: 12 },
    Scream: { frames: 9, file: "tony_scream", fps: 12 },
    Evil: { frames: 9, file: "tony_evil", fps: 12 }
  };
  var TONY_DEFAULT = "IdleNeutral";
  var TONY_DEFAULT_ITER = 5;                 // obj_TonyMGMT_Alarm_0.gml:1 scr_TonyEmote("IdleNeutral", 5, 0)
  var TONY_EMOTE_FPS = 12;                   // spr_Tony*（12 个表情）GMS2PlaybackSpeed，data.win 实测
  var TONY_GAME_FPS = 60;                    // Data.GeneralInfo.GMS2FPS，data.win 实测
  // GM 语义：image_index 每步 += image_speed(1) × sprite_get_speed(12) / GMS2FPS(60) = 0.2 帧
  var TONY_STEPS_PER_FRAME = TONY_GAME_FPS / TONY_EMOTE_FPS;   // = 5 步/帧
  // 注：obj_TonyExplodeFX 用的 spr_TonyExplode 是 30fps（alarm_set(0,22) = 11 帧 × 60/30，交叉验证同一公式）
  var TONY_W = 123, TONY_H = 143;            // spr_Tony* 尺寸（assets/original/Sprites 实测）

  /* ==========================================================================================
   * 1c. 矮人宝石钉（Supervisor SVID=11 的每回合附魔）—— 数据层
   *
   * 事实来源（全部反编译脚本）：
   *   obj_LvlMGMT_Other_4.gml:41-84       SVID==11 → 建 obj_SV11Manager
   *   obj_SV11Manager_Create_0.gml:1-96   DwarfTonyEvRoundTimeline 建表（[82..1499] 随机 13..33）
   *   obj_SV11Manager_Alarm_0.gml:1-86    覆盖 Timeline[1..81] 为固定表（80=3 → 最终 Boss，81=4 → 通关）
   *   obj_LvlMGMT_Alarm_3.gml:59          每回合 scr_TriggerGemRockPegSpawn(50)
   *   scr_TriggerGemRockPegSpawn.gml:1-9  有 obj_SV11Manager → alarm_set(1, 50)
   *   obj_SV11Manager_Alarm_1.gml:1       scr_SetDwarfTonySpecPegs()
   *   scr_SetDwarfTonySpecPegs.gml:1-247  收集 22 格（无附魔）→ 洗牌 → 按 type 调生成
   *   scr_CreateDwarfTonySpecPeg.gml:1-101 gem → EnchID 21..43，逐次随机取格（不消耗列表）
   *   obj_EnchantMGMT_Create_0.gml:155-417 EnchantObj/EnchantSpr/DTEnchantType[21..43]
   *   scr_CalcWinRound.gml:306-320        _NextRnd 时清空 EnchantGrid + 销毁所有 obj_ParEnchant
   * ========================================================================================== */

  // 23 种宝石。id = EnchID（21..43）；dtType = DTEnchantType（0 宝石/lime、1 岩石/red）。
  var DWARF_GEMS = [
    { id: 21, obj: "DwarfRuby", name: "Ruby", key: "ruby", snake: "ruby", frames: 24, dtType: 0 },
    { id: 22, obj: "DwarfGarnet", name: "Garnet", key: "garnet", snake: "garnet", frames: 24, dtType: 0 },
    { id: 23, obj: "DwarfSapphire", name: "Sapphire", key: "sapphire", snake: "sapphire", frames: 24, dtType: 0, stub: true, reason: "灰盒单球模型，无 obj_NubbyDupe 分身球系统" },
    { id: 24, obj: "DwarfEmerald", name: "Emerald", key: "emerald", snake: "emerald", frames: 24, dtType: 0 },
    { id: 25, obj: "DwarfAmethyst", name: "Amethyst", key: "amethyst", snake: "amethyst", frames: 24, dtType: 0 },
    { id: 26, obj: "DwarfCitrine", name: "Citrine", key: "citrine", snake: "citrine", frames: 24, dtType: 0 },
    { id: 27, obj: "DwarfTopaz", name: "Topaz", key: "topaz", snake: "topaz", frames: 24, dtType: 0, stub: true, reason: "灰盒无 obj_Smn_* 召唤物系统（scr_SummonEntity）" },
    { id: 28, obj: "DwarfOpal", name: "Opal", key: "opal", snake: "opal", frames: 24, dtType: 0 },
    { id: 29, obj: "DwarfAventurine", name: "Aventurine", key: "aventurine", snake: "aventurine", frames: 24, dtType: 0 },
    { id: 30, obj: "DwarfDiamond", name: "Diamond", key: "diamond", snake: "diamond", frames: 24, dtType: 0 },
    { id: 31, obj: "DwarfBlackDiamond", name: "Black Diamond", key: "blackdiamond", snake: "black_diamond", frames: 1, dtType: 0 },
    { id: 32, obj: "DwarfGoldenDiamond", name: "Golden Diamond", key: "goldendiamond", snake: "golden_diamond", frames: 24, dtType: 0 },
    { id: 33, obj: "DwarfMalachite", name: "Malachite", key: "malachite", snake: "malachite", frames: 24, dtType: 0 },
    { id: 34, obj: "DwarfTourmaline", name: "Tourmaline", key: "tourmaline", snake: "tourmaline", frames: 24, dtType: 0 },
    { id: 35, obj: "DwarfZircon", name: "Zircon", key: "zircon", snake: "zircon", frames: 24, dtType: 0 },
    { id: 36, obj: "DwarfPeridot", name: "Peridot", key: "peridot", snake: "peridot", frames: 24, dtType: 0, stub: true, reason: "灰盒无 obj_Smn_* 召唤物系统（scr_SummonEntity）" },
    { id: 37, obj: "DwarfAmber", name: "Amber", key: "amber", snake: "amber", frames: 24, dtType: 0 },
    { id: 38, obj: "DwarfCoal", name: "Coal", key: "coal", snake: "coal", frames: 24, dtType: 1 },
    { id: 39, obj: "DwarfSlate", name: "Slate", key: "slate", snake: "slate", frames: 24, dtType: 1 },
    { id: 40, obj: "DwarfFoolsGold", name: "Fools Gold", key: "foolsgold", snake: "fools_gold", frames: 24, dtType: 1 },
    { id: 41, obj: "DwarfChalk", name: "Chalk", key: "chalk", snake: "chalk", frames: 24, dtType: 1 },
    { id: 42, obj: "DwarfSulfur", name: "Sulfur", key: "sulfur", snake: "sulfur", frames: 24, dtType: 1 },
    { id: 43, obj: "DwarfSandstone", name: "Sandstone", key: "sandstone", snake: "sandstone", frames: 24, dtType: 1 }
  ];

  // scr_SetDwarfTonySpecPegs.gml:27-243 的 42 个 case，逐条 = [数量, 宝石 key]，按脚本原顺序。
  // 注意 11 型是两次 sulfur 1（独立随机取格，可能同格 → 第二次自然失败），不合并成 sulfur 2。
  var DWARF_TYPES = {
    1: [[1, "ruby"], [1, "sapphire"], [1, "sandstone"]],
    2: [[1, "ruby"], [3, "emerald"], [1, "sandstone"]],
    3: [[1, "garnet"], [2, "ruby"], [1, "foolsgold"]],
    4: [[3, "sapphire"], [1, "sulfur"]],
    5: [[1, "opal"], [1, "emerald"], [1, "sulfur"]],
    6: [[3, "sapphire"], [2, "emerald"], [1, "foolsgold"], [1, "sulfur"]],
    7: [[4, "opal"], [2, "emerald"], [1, "sandstone"], [1, "sulfur"]],
    8: [[4, "ruby"], [1, "emerald"], [1, "foolsgold"], [1, "sulfur"]],
    9: [[2, "sapphire"], [2, "amethyst"], [1, "coal"]],
    10: [[4, "emerald"], [2, "opal"], [1, "diamond"], [2, "sandstone"]],
    11: [[2, "diamond"], [1, "sulfur"], [1, "sulfur"]],
    12: [[4, "garnet"], [1, "foolsgold"], [1, "sulfur"]],
    13: [[4, "amethyst"], [1, "coal"], [1, "slate"]],
    14: [[3, "emerald"], [3, "opal"], [3, "sulfur"]],
    15: [[3, "ruby"], [2, "foolsgold"], [1, "sulfur"]],
    16: [[3, "diamond"], [2, "emerald"], [3, "sandstone"]],
    17: [[2, "topaz"], [2, "opal"], [1, "sandstone"]],
    18: [[4, "amethyst"], [1, "topaz"], [1, "coal"]],
    19: [[3, "garnet"], [2, "foolsgold"]],
    20: [[1, "topaz"], [1, "malachite"], [1, "sandstone"]],
    21: [[2, "malachite"], [2, "sulfur"]],
    22: [[2, "diamond"], [1, "aventurine"], [2, "sulfur"]],
    23: [[2, "topaz"], [1, "aventurine"], [1, "slate"]],
    24: [[3, "amethyst"], [1, "diamond"], [1, "slate"]],
    25: [[2, "sapphire"], [2, "topaz"], [2, "coal"]],
    26: [[4, "opal"], [3, "diamond"], [3, "sulfur"]],
    27: [[3, "malachite"], [1, "diamond"], [1, "coal"], [3, "sulfur"]],
    28: [[2, "topaz"], [3, "amethyst"], [2, "sulfur"]],
    29: [[4, "sapphire"], [1, "aventurine"], [2, "sulfur"]],
    30: [[2, "goldendiamond"], [1, "malachite"], [1, "slate"], [2, "sulfur"]],
    31: [[3, "topaz"], [2, "amethyst"], [1, "tourmaline"], [2, "sandstone"]],
    32: [[3, "diamond"], [1, "opal"], [1, "slate"], [3, "sulfur"]],
    33: [[3, "goldendiamond"], [1, "amethyst"], [2, "coal"]],
    34: [[3, "sapphire"], [2, "topaz"], [1, "peridot"], [3, "sandstone"]],
    35: [[3, "peridot"], [1, "amber"], [1, "slate"], [1, "sulfur"]],
    36: [[3, "amber"], [3, "opal"], [3, "sandstone"]],
    37: [[4, "tourmaline"], [4, "sulfur"]],
    38: [[3, "amber"], [3, "malachite"], [2, "sulfur"]],
    39: [[4, "goldendiamond"], [1, "sulfur"], [1, "coal"]],
    40: [[2, "malachite"], [1, "amber"], [2, "sandstone"], [2, "sulfur"]],
    41: [[4, "amethyst"], [2, "topaz"], [3, "sandstone"]],
    42: [[5, "topaz"], [2, "peridot"], [2, "sulfur"]]
  };

  // obj_SV11Manager_Alarm_0.gml:5-85 覆盖后的 TimeLine[1..81]（未列出的索引 = 0）。
  // 这是矮人 supervisor 的轮次表：80 = 最终 Boss、81 = 通关轮。
  var DWARF_TIMELINE = {
    5: 1, 9: 5, 10: 1, 15: 6, 19: 1, 21: 5, 25: 1, 29: 5, 30: 1,
    35: 1, 39: 1, 41: 5, 45: 1, 49: 5, 50: 1, 55: 6, 59: 1,
    61: 5, 65: 1, 69: 5, 70: 1, 75: 1, 79: 1, 80: 3, 81: 4
  };
  var DWARF_SPAWN_DELAY = 50;              // scr_TriggerGemRockPegSpawn(50)
  var DWARF_ROUND_MAX = 81;                // 原版时间线内置到 1499（Endless），灰盒只到 81

  /* ==========================================================================================
   * 2. 运行时句柄
   * ========================================================================================== */

  var host = null;     // NNF.host（NNF_HOST）
  var G = null;        // host.state（宿主 S）；用 G 而非 S 以遵守模块 lint 约定
  var depth = 0;       // 递归 pop 深度保护（HydroBomb/Nitro/Blast 链）
  var originals = {};  // 安装前宿主 hooks.enchants 的原始引用（teardown 用）
  var adapters = {};   // obj -> adapter（hooks() 生命周期自省用）
  var installedVersion = "";

  function hasHost() { return !!(host && G); }

  function rnd() {
    if (host && host.rng && typeof host.rng.next === "function") return host.rng.next();
    return 0.5;
  }

  function baseNumOf(id) {
    // 与 index.html baseNum() 同构：BaseNum[id] = 2^(id-1)，>30 走 1e9 段
    if (id <= 0) return -1;
    if (id <= 30) return Math.pow(2, id - 1);
    return 1e9 * Math.pow(2, id - 31);
  }

  function maxMoney() {
    return (host && host.constants && host.constants.MAX_MONEY) || 99;
  }

  function idxOf(peg) { return (G && G.pegs) ? G.pegs.indexOf(peg) : -1; }

  function livePegs(includeTemp) {
    var out = [];
    if (!G || !G.pegs) return out;
    for (var i = 0; i < G.pegs.length; i++) {
      var p = G.pegs[i];
      if (!p || p.pop) continue;
      if (p.base >= 1 || (includeTemp && p.temp && p.id >= 1)) out.push(p);
    }
    return out;
  }

  function pushTrace(o) {
    if (!G || !G.trace) return;
    if (G.trace.length >= (G.traceLimit || 6000)) G.trace.shift();
    G.trace.push(o);
  }

  function logEvent(ev, data) {
    if (!G) return;
    G.log = G.log || [];
    var rec = { t: G.frame, ev: ev };
    if (data) for (var k in data) if (Object.prototype.hasOwnProperty.call(data, k)) rec[k] = data[k];
    G.log.push(rec);
    if (G.log.length > 800) G.log.shift();
  }

  function addNumber(v, peg, src) {
    if (!host || !host.prim || !peg) return 0;
    return host.prim.addNumber(v, peg.x, peg.y, src || "Nubby");
  }

  function gainMoney(n) {
    if (!G) return 0;
    var before = G.money;
    G.money = Math.min(maxMoney(), G.money + n);
    return G.money - before;
  }

  function doPop(peg, src) {
    if (!peg || peg.pop || !host || !host.prim) return false;
    if (depth > 8) {
      logEvent("ENCH_RECURSION_GUARD", { peg: idxOf(peg) });
      return false;
    }
    depth += 1;
    try { return host.prim.popPeg(peg, src || "Explosion", 0); }
    finally { depth -= 1; }
  }

  function resolvePeg(x) {
    if (x == null) return null;
    if (typeof x === "number") return (G && G.pegs[x]) || null;
    return x;
  }

  function byId(list, id) {
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }
  function bossById(id) { return byId(BOSSES, id); }
  function enchById(id) { return byId(ENCHANTS, id) || gemById(id); }
  function enchByObj(obj) {
    for (var i = 0; i < ENCHANTS.length; i++) if (ENCHANTS[i].obj === obj) return ENCHANTS[i];
    return gemByObj(obj);
  }
  function finalById(id) { return byId(FINAL_BOSSES, id); }

  /* ==========================================================================================
   * 3. 17 个附魔实现（第 2 个参数 st = peg.enchState；返回 {cancel,mul,preventHalve,detach}）
   *    所有副作用都在这里同步执行——宿主只给了 pop 前钩子，after 语义只能等价前置。
   * ========================================================================================== */

  var IMPL = {
    // 1 GNugget：+1 金币（一次性）
    1: function (peg, st) {
      st.coins = (st.coins || 0) + 1;
      gainMoney(1);
      return {};
    },

    // 2 Bedrock：前 2 次不 pop（只记裂纹），第 3 次放行并清附魔
    2: function (peg, st) {
      st.blocks = st.blocks || 0;
      if (st.blocks < 2) {
        st.blocks += 1;
        st.crack = st.blocks;                 // 第 1 次 obj_BedrockCrack / 第 2 次 spr_BedrockCrack2
        return { cancel: true };
      }
      st.blocks = 0;
      return { detach: true };                // 第 3 次：销毁附魔并允许 pop
    },

    // 3 HydroBomb：首次 pop → 全场其他活钉各 pop 一次
    3: function (peg) {
      var list = livePegs().slice();
      for (var i = 0; i < list.length; i++) if (list[i] !== peg) doPop(list[i], "Explosion");
      return {};
    },

    // 4 Ghillie：找除自己外 PegNum 最高的活钉并 pop
    4: function (peg) {
      var best = null;
      var a = livePegs();
      for (var i = 0; i < a.length; i++) {
        if (a[i] === peg) continue;
        if (!best || a[i].id > best.id) best = a[i];
      }
      if (best) doPop(best, "Explosion");
      return {};
    },

    // 5 Negative：每次 pop 该钉分数乘 -1（宿主 addNumber 会把 potential clamp 到 0）
    5: function () { return { mul: -1 }; },

    // 6 Electron：占位（无脚本，不实装）
    6: function (peg, st) { st.stubTriggered = (st.stubTriggered || 0) + 1; return {}; },

    // 7 Crazy：加 (PotentialNum + 本次 pop 分) * 0.5
    7: function (peg) {
      var base = (G.counters.PotentialNum || 0) + baseNumOf(peg.id);
      addNumber(base * 0.5, peg, "Nubby");
      return {};
    },

    // 8 Husk：彻底摧毁，不生成减半钉
    8: function () { return { preventHalve: true, detach: true }; },

    // 9 Nitro：8 个固定偏移各 pop 该处钉
    9: function (peg) {
      var OFF = [
        [110, 0], [-110, 0], [220, 0], [-220, 0],
        [0, 110], [0, -110], [0, 220], [0, -220]
      ];
      for (var i = 0; i < OFF.length; i++) {
        var tx = peg.x + OFF[i][0];
        var ty = peg.y + OFF[i][1];
        var hit = null;
        for (var j = 0; j < G.pegs.length; j++) {
          var q = G.pegs[j];
          if (!q || q.pop || q === peg) continue;
          if (Math.abs(q.x - tx) < 1 && Math.abs(q.y - ty) < 1) { hit = q; break; }
        }
        if (hit) doPop(hit, "Explosion");
      }
      return {};
    },

    // 10 Blowfish：其他每个活钉 choose(1,1,1,0) → 3/4 double、1/4 halve
    10: function (peg) {
      var a = livePegs().slice();
      for (var i = 0; i < a.length; i++) {
        if (a[i] === peg || a[i].pop) continue;
        if (rnd() < 0.75) host.prim.doublePeg(a[i]);
        else host.prim.halvePeg(a[i]);
      }
      return {};
    },

    // 11 Nucleus：占位（无脚本，不实装）
    11: function (peg, st) { st.stubTriggered = (st.stubTriggered || 0) + 1; return {}; },

    // 12 Spikey：球撞 → 该钉不 pop，球瞬移出界使本帧 stepBall 末尾走正常 endShot（等效 ForceKillNubby）
    12: function (peg) {
      if (G.ball) {
        G.ball.y = 1e9;
        G.ball.vy = 0;
        G.ball.vx = 0;
        return { cancel: true, detach: true };
      }
      // 无球时（道具触发的 pop）：无法区分触发源，退化为允许正常 pop，不猜
      logEvent("ENCH_SPIKEY_NO_BALL", { peg: idxOf(peg) });
      return {};
    },

    // 13 Circuit：随机禁用一件未禁用道具（永久）
    13: function () {
      var cand = [];
      for (var i = 0; i < G.items.length; i++) {
        var it = G.items[i];
        if (it && !it.disabled) cand.push(it);
      }
      if (!cand.length) return {};
      var pick = cand[Math.floor(rnd() * cand.length)];
      pick.disabled = true;
      logEvent("ITEM_DISABLED", { slot: pick.slot, defId: pick.defId, by: "Circuit" });
      return {};
    },

    // 14 Smiley：额外加该格 PegNum
    14: function (peg) { addNumber(baseNumOf(peg.id), peg, "Nubby"); return {}; },

    // 15 Mutant：与 Smiley 同构
    15: function (peg) { addNumber(baseNumOf(peg.id), peg, "Nubby"); return {}; },

    // 16 Psychic：对每个 Psychic 附魔所在格各加一次该格 PegNum
    16: function (peg) {
      var sum = 0;
      for (var i = 0; i < G.pegs.length; i++) {
        var q = G.pegs[i];
        if (!q || q.pop || q.ench !== "Psychic") continue;
        sum += baseNumOf(q.id);
      }
      addNumber(sum, peg, "Nubby");
      return {};
    },

    // 17 Booger：2 发随机方向鼻涕弹（灰盒无投射物系统，只记录触发）
    17: function (peg, st) {
      st.shots = st.shots || 0;
      st.shots += 2;
      st.lastAngles = [Math.floor(rnd() * 360), Math.floor(rnd() * 360)];
      logEvent("ENCH_BOOGER_NO_PROJECTILE", { peg: idxOf(peg), angles: st.lastAngles });
      return {};
    },

    // 18 SnowGlobe：复制该钉到随机空位（临时钉，不带附魔）
    18: function (peg) {
      var empties = [];
      for (var i = 0; i < G.pegs.length; i++) {
        var q = G.pegs[i];
        if (q && q.base < 1 && q.pop) empties.push(i);
      }
      if (!empties.length) { logEvent("ENCH_SNOWGLOBE_NO_SLOT", { peg: idxOf(peg) }); return {}; }
      var idx = empties[Math.floor(rnd() * empties.length)];
      host.prim.spawnPeg(idx, peg.id, 1);      // mode 1 = 临时钉（base 不变）
      return {};
    },

    // 19 Burglar：卖掉第 3 槽（ItemInst[2]），卖价 = 价格/2（Lv>=1 ×2），evil 不卖
    19: function (peg) {
      var it = G.items[2];
      if (!it || it.augment === "evil") {
        logEvent("ENCH_BURGLAR_SKIP", { peg: idxOf(peg), hasItem: !!it });
        return {};
      }
      var price = host.items.priceOf(it.def);
      var sell = price / 2;
      if (it.level >= 1) sell *= 2;            // 原版 ItemLevel==2 卖价×2（灰盒近似）
      sell = Math.max(0, Math.round(sell));
      var got = gainMoney(sell);
      logEvent("ITEM_SOLD", { slot: 2, defId: it.defId, price: price, sell: sell, got: got, by: "Burglar" });
      G.items[2] = null;                       // 空槽（不清数组，避免槽索引错位）
      return {};
    }
  };

  /* ==========================================================================================
   * 4. 附魔生命周期（attach / detach / trigger）
   * ========================================================================================== */

  function detach(peg) {
    peg = resolvePeg(peg);                                // 接受索引/对象两种入参（与 attach 对齐）
    if (!peg || !peg.ench) return false;
    var def = enchByObj(peg.ench);
    if (def && IMPL[def.id]) {
      // 目前 17 个实现都没有 onDetach 副作用；预留签名
      try { /* onDetach hook 预留 */ } catch (e) { /* noop */ }
    }
    delete peg.ench;
    delete peg.enchId;
    delete peg.enchState;
    if (G && G.mods && G.mods.bosses && G.mods.bosses.enchants) {
      var i = idxOf(peg);
      if (i >= 0) delete G.mods.bosses.enchants[i];
    }
    return true;
  }

  function attach(x, enchId, opts) {
    var peg = resolvePeg(x);
    var def = enchById(enchId);
    if (!peg) return { ok: false, reason: "BAD_PEG" };
    if (!def) return { ok: false, reason: "UNKNOWN_ENCHANT" };
    if (peg.pop) return { ok: false, reason: "PEG_DEAD" };
    if (peg.ench) return { ok: false, reason: "ALREADY_ENCHANTED" };
    var arg2 = (opts && opts.arg2) || 0;             // Boss 挂附魔固定 arg2=0（不可见）
    peg.ench = def.obj;
    peg.enchId = def.id;
    peg.enchState = {
      trigCount: 0,
      visible: !!arg2,                               // D12-4：Boss 挂附魔不可见
      attachedRound: G.round,
      stub: !!def.stub
    };
    G.mods.bosses.enchants[idxOf(peg)] = def.id;
    pushTrace({ k: "ench-attach", id: def.id, obj: def.obj, peg: idxOf(peg), visible: !!arg2, f: G.frame });
    return { ok: true, id: def.id, obj: def.obj, peg: idxOf(peg), visible: !!arg2, stub: !!def.stub };
  }

  function detachAll() {
    if (!G || !G.pegs) return 0;
    var n = 0;
    for (var i = 0; i < G.pegs.length; i++) if (detach(G.pegs[i])) n += 1;
    if (G.mods && G.mods.bosses) G.mods.bosses.enchants = {};
    return n;
  }

  // runBefore：既被宿主 onPop 调用，也被 API trigger / onBallHit 复用
  function runBefore(def, peg, source) {
    var ctx = {
      ok: true, enchId: def.id, obj: def.obj, peg: peg,
      cancel: false, gainedMul: 1, preventHalve: false, detach: false,
      fired: false, skipped: "", error: ""
    };
    if (!hasHost() || !peg || peg.pop) { ctx.ok = false; return ctx; }
    var st = peg.enchState || (peg.enchState = {});
    st.trigCount = st.trigCount || 0;
    if (def.once && st.trigCount >= 1) { ctx.skipped = "once-used"; return ctx; }
    st.trigCount += 1;
    var r = null;
    try {
      var fn = IMPL[def.id] || GEM_IMPL[def.id];
      r = fn ? fn(peg, st, source) : null;
    } catch (err) {
      ctx.error = String((err && err.message) || err);
      logEvent("ENCH_ERROR", { id: def.id, peg: idxOf(peg), msg: ctx.error });
    }
    if (r) {
      if (r.cancel) ctx.cancel = true;
      if (r.mul !== undefined) ctx.gainedMul = r.mul;
      if (r.preventHalve) ctx.preventHalve = true;
      if (r.detach) ctx.detach = true;
    }
    ctx.fired = true;
    pushTrace({
      k: "ench-trigger", id: def.id, obj: def.obj, peg: idxOf(peg),
      once: !!def.once, cancel: ctx.cancel, mul: ctx.gainedMul, ph: ctx.preventHalve, f: G.frame
    });
    if (ctx.detach) detach(peg);
    return ctx;
  }

  function makeAdapter(def) {
    return {
      id: def.id, obj: def.obj, name: def.name, stub: !!def.stub,
      onPop: function (peg, source) {
        var ctx = runBefore(def, peg, source || "Nubby");
        if (ctx.cancel) return { preventPop: true };
        return { mul: ctx.gainedMul, preventHalve: ctx.preventHalve };
      }
    };
  }

  function trigger(x, source) {
    var peg = resolvePeg(x);
    if (!peg || !peg.ench) return { ok: false, reason: "NO_ENCHANT" };
    var def = enchByObj(peg.ench);
    if (!def) return { ok: false, reason: "UNKNOWN_ENCHANT" };
    return runBefore(def, peg, source || "Nubby");
  }

  function onBallHit(x, source) {
    var peg = resolvePeg(x);
    if (!peg || !peg.ench) return { ok: false, reason: "NO_ENCHANT" };
    var def = enchByObj(peg.ench);
    if (!def) return { ok: false, reason: "UNKNOWN_ENCHANT" };
    if (def.when !== "hit") return { ok: false, reason: "NOT_HIT_ENCHANT", enchId: def.id };
    return runBefore(def, peg, source || "Nubby");
  }

  /* ==========================================================================================
   * 5. Boss 选择与挂载
   * ========================================================================================== */

  function zoneOf(round) {
    return Math.floor(((round || 1) - 1) / 20) + 1;
  }

  function roundType(round) {
    var tl = (host && host.constants && host.constants.TIMELINE) || [];
    return tl[round] || 0;
  }

  function pickBoss(round) {
    var zone = zoneOf(round);
    var pool = [];
    for (var i = 0; i < BOSSES.length; i++) {
      var b = BOSSES[i];
      if (b.zone !== zone) continue;
      if (zone >= 5 && !b.endless) continue;
      pool.push(b);
    }
    if (!pool.length) {                       // 兜底：zone 无专属时取同 zone（原版按 Zone 过滤）
      for (var j = 0; j < BOSSES.length; j++) if (BOSSES[j].zone === zone) pool.push(BOSSES[j]);
    }
    if (!pool.length) pool = BOSSES.slice();
    var last = (G && G.mods && G.mods.bosses) ? (G.mods.bosses.lastBossId || 0) : 0;
    var alt = [];
    for (var k = 0; k < pool.length; k++) if (pool[k].id !== last) alt.push(pool[k]);
    var use = alt.length ? alt : pool;
    return use[Math.floor(rnd() * use.length)];
  }

  function choosePegs(count) {
    var cand = [];
    for (var i = 0; i < G.pegs.length; i++) {
      var p = G.pegs[i];
      if (!p || p.pop) continue;
      if (p.base < 1) continue;               // 只挂永久活钉；临时钉不参与（E6 见风险）
      if (p.ench) continue;                   // 该格必须没有已有附魔
      cand.push(p);
    }
    // Fisher-Yates（用宿主 RNG）
    for (var j = cand.length - 1; j > 0; j--) {
      var t = Math.floor(rnd() * (j + 1));
      var tmp = cand[j]; cand[j] = cand[t]; cand[t] = tmp;
    }
    return cand.slice(0, Math.min(count, cand.length));
  }

  function start(round, bossId) {
    if (!hasHost()) return { ok: false, reason: "NOT_INSTALLED" };
    round = (round == null) ? G.round : round;
    var boss = null;
    var forced = (bossId != null);
    if (forced) {
      boss = bossById(bossId);
      if (!boss) return { ok: false, reason: "UNKNOWN_BOSS", bossId: bossId };
    } else {
      var type = roundType(round);
      if (type !== 3) return { ok: false, reason: "NOT_BOSS_ROUND", round: round, type: type };
      boss = pickBoss(round);
      if (!boss) return { ok: false, reason: "NO_BOSS_FOR_ZONE", round: round, zone: zoneOf(round) };
    }
    var cleared = end(true);                  // 清上一轮残留（保留 defeated 记录）
    var pegs = (boss.pegCount > 0) ? choosePegs(boss.pegCount) : [];
    var attached = 0;
    for (var i = 0; i < pegs.length; i++) {
      if (attach(pegs[i], boss.enchantId, { arg2: 0 }).ok) attached += 1;
    }
    var st = G.mods.bosses;
    st.activeBoss = boss.id;
    st.startedRound = round;
    st.lastBossId = boss.id;
    st.banner = {
      text: boss.name, layer: 40, round: round, bossId: boss.id,
      pegCount: attached, requested: boss.pegCount, final: false
    };
    pushTrace({ k: "boss-start", bossId: boss.id, round: round, attached: attached, f: G.frame });
    logEvent("BOSS_START", { bossId: boss.id, round: round, zone: zoneOf(round), attached: attached, cleared: cleared });
    return {
      ok: true, bossId: boss.id, boss: boss, round: round, zone: zoneOf(round),
      attached: attached, requested: boss.pegCount, forced: forced,
      pegs: pegs.map(function (p) { return idxOf(p); })
    };
  }

  function startFinal(round, finalId) {
    if (!hasHost()) return { ok: false, reason: "NOT_INSTALLED" };
    round = (round == null) ? G.round : round;
    // Zone 4 最终 Boss 事件在 Apocalypse / Tony 间随机；GoToHell 不可达
    var def = (finalId != null) ? finalById(finalId)
      : (rnd() < 0.5 ? finalById(1) : finalById(3));
    if (!def) return { ok: false, reason: "UNKNOWN_FINAL_BOSS", finalId: finalId };
    end(true);
    var st = G.mods.bosses;
    st.activeFinal = def.id;
    st.banner = { text: def.name, layer: 40, round: round, finalId: def.id, final: true };
    pushTrace({ k: "boss-final", finalId: def.id, round: round, stub: !!def.stub, f: G.frame });
    logEvent("FINAL_BOSS_START", { finalId: def.id, round: round, stub: !!def.stub });
    if (def.stub || !def.implemented) {
      return { ok: false, reason: "FINAL_BOSS_NOT_IMPLEMENTED", finalId: def.id, final: def, placeholder: false };
    }
    st.final = {
      id: def.id, nextAt: G.frame + (def.id === 1 ? 4 : 15 + Math.floor(rnd() * 18)),
      drops: [], beams: []
    };
    if (def.id === 3) tonyFinalStart();          // obj_FBoss_Tony_Create_0.gml:1-3 锁 Evil
    return { ok: true, finalId: def.id, final: def, implemented: true, placeholder: false };
  }

  // 最终 Boss 每帧驱动（宿主 stepFrame 调用；P1.6）
  function tickFinal() {
    if (!hasHost()) return 0;
    var st = (G.mods && G.mods.bosses) || {};
    var fs = st.final;
    if (!fs) return 0;
    var applied = 0;
    if (fs.id === 1) {
      // obj_FBoss_Apocalypse_Step_0：每 4 帧从 y=-50 生成一滴，x∈[749,1145]
      if (G.frame >= fs.nextAt) {
        fs.nextAt = G.frame + 4;
        fs.drops.push({ x: 749 + Math.floor(rnd() * 397), y: -50, vy: 12, dead: false, f: G.frame });
      }
      for (var di = 0; di < fs.drops.length; di++) {
        var d = fs.drops[di];
        if (d.dead) continue;
        d.y += d.vy;
        var hits = livePegs();
        for (var hi = 0; hi < hits.length; hi++) {
          var hp = hits[hi];
          if (Math.abs(hp.x - d.x) < 40 && Math.abs(hp.y - d.y) < 40) {
            d.dead = true;
            if (host.prim && host.prim.halvePeg) { host.prim.halvePeg(hp); applied += 1; }
            pushTrace({ k: "final-bloodrain", pegs: idxOf(hp), x: d.x, f: G.frame });
            break;
          }
        }
        if (d.y > 1100) d.dead = true;
      }
      while (fs.drops.length > 40) fs.drops.shift();
    } else if (fs.id === 3 && G.frame >= fs.nextAt) {
      fs.nextAt = G.frame + 15 + Math.floor(rnd() * 18); // choose(15,32)
      var dirs = [315, 330, 345, 0, 15, 30];
      var dir = dirs[Math.floor(rnd() * dirs.length)];
      var rad = dir * Math.PI / 180, dx = Math.cos(rad), dy = Math.sin(rad);
      var ox = 519, oy = 685;                              // obj_TonyLazerEmitter
      var list = livePegs(), best = null, bestT = 1e9;
      for (var pi = 0; pi < list.length; pi++) {
        var pp = list[pi];
        var vx = pp.x - ox, vy = pp.y - oy;
        var t = vx * dx + vy * dy;
        var perp = Math.abs(-vx * dy + vy * dx);
        if (t > 0 && t < 2000 && perp < 40 && t < bestT) { best = pp; bestT = t; }
      }
      var bx = ox + dx * 2000, by = oy + dy * 2000;
      if (best) { bx = best.x; by = best.y; }
      fs.beams.push({ x1: ox, y1: oy, x2: bx, y2: by, f: G.frame });
      while (fs.beams.length > 20) fs.beams.shift();
      if (best) {
        var idx = idxOf(best);
        if (idx >= 0 && host.prim && host.prim.spawnPeg) {
          host.prim.spawnPeg(idx, 1, 1);                   // 数字变 1
          applied = 1;
        }
        pushTrace({ k: "final-tony-lazer", dir: dir, pegs: idx, f: G.frame });
      } else {
        pushTrace({ k: "final-tony-lazer", dir: dir, miss: true, f: G.frame });
      }
    }
    return applied;
  }

  function end(silent) {
    if (!hasHost()) return 0;
    var n = detachAll();
    var st = G.mods.bosses;
    // obj_FBoss_Tony_Destroy_0.gml:1-15：先解 TonyOverride，再播 IdleHappy 100
    if (st.activeFinal === 3) tonyFinalEnd(!!silent);
    if (st.activeBoss) {
      st.defeated = st.defeated || [];
      if (st.defeated.indexOf(st.activeBoss) < 0) st.defeated.push(st.activeBoss);
    }
    st.activeBoss = 0;
    st.activeFinal = 0;
    st.final = null;
    st.banner = null;
    if (!silent) pushTrace({ k: "boss-end", cleared: n, f: G.frame });
    return n;
  }

  // 集成接入点：type 3 → 普通 Boss；type 4 → 最终 Boss；其他类型清理残留
  function sync(type, round) {
    if (!hasHost()) return { ok: false, reason: "NOT_INSTALLED" };
    // 原版：Zone 4 的 type 3 轮 = 最终 Boss（Apocalypse/Tony 随机），不是普通 Boss
    if (type === 3 && zoneOf(round) === 4) return startFinal(round);
    if (type === 3) return start(round);
    if (type === 4) { end(true); return { ok: true, action: "win-round" }; }  // 通关轮不建 Boss
    var had = (G.mods.bosses.activeBoss || G.mods.bosses.activeFinal);
    if (had) { var n = end(); return { ok: true, action: "cleared", cleared: n }; }
    return { ok: true, action: "none" };
  }

  /* ==========================================================================================
   * 5b. Tony 表情状态机（scr_TonyEmote 的 1:1 语义）
   *
   * 原版没有「随激光/受击切表情」——obj_FBoss_Tony_Create_0.gml:1-3 在战斗开始就
   * scr_TonyEmote("Evil", 99999, 1)：99999 次循环 ≈ 永久，且 arg2=1 把
   * obj_LvlMGMT.TonyOverride 置 true，scr_TonyEmote.gml:3 的守卫会让之后任何表情调用
   * 直接 return。战斗结束 obj_FBoss_Tony_Destroy_0.gml:1-15 先 TonyOverride=false，
   * 再 scr_TonyEmote("IdleHappy", 100, 0)。
   * ========================================================================================== */

  function tonyState0() {
    var st = G.mods.bosses;
    if (!st.tony) {
      st.tony = {
        name: TONY_DEFAULT, iterations: TONY_DEFAULT_ITER,
        start: G.frame, until: G.frame + TONY_EMOTES[TONY_DEFAULT].frames * 5 * TONY_DEFAULT_ITER,
        override: false, lastShotUntil: 0
      };
    }
    return st.tony;
  }

  // scr_TonyEmote(arg0=表情名, arg1=AnimIterations, arg2=override)
  function tonyEmote(name, iterations, override) {
    if (!hasHost()) return { ok: false, reason: "NOT_INSTALLED" };
    var st = tonyState0();
    if (st.override) {                                  // scr_TonyEmote.gml:3-6 的 TonyOverride 守卫
      pushTrace({ k: "tony-blocked", name: name, locked: st.name, f: G.frame });
      return { ok: false, reason: "OVERRIDDEN", name: name, locked: st.name };
    }
    var def = TONY_EMOTES[name];
    if (!def) return { ok: false, reason: "UNKNOWN_EMOTE", name: name };   // switch 无 default → sprite 不变
    var iters = (iterations == null) ? TONY_DEFAULT_ITER : Math.max(0, iterations | 0);
    st.name = name;
    st.iterations = iters;
    st.start = G.frame;
    // obj_Tony_Alarm_0.gml:7 alarm_set(1, sprite_get_number(spr_X) * 5 * AnimIterations)
    st.until = G.frame + def.frames * 5 * iters;
    if (override === true) st.override = true;          // 本次仍生效后才上锁（原版顺序）
    G.tonyEmote = name;                                 // 宿主镜像字段（test_tony_mood 契约）
    G.tonyUntil = st.until;
    pushTrace({ k: "tony-emote", name: name, iters: iters, until: st.until, override: !!st.override, f: G.frame });
    return { ok: true, name: name, iterations: iters, until: st.until, frames: def.frames, override: !!st.override };
  }

  // obj_Tony_Alarm_1.gml → obj_TonyMGMT_Alarm_0.gml:1 → scr_TonyEmote("IdleNeutral", 5, 0)
  function tonyTick() {
    if (!hasHost()) return 0;
    var st = tonyState0();
    if (G.frame < st.until) { G.tonyEmote = st.name; G.tonyUntil = st.until; return 0; }
    var r = tonyEmote(TONY_DEFAULT, TONY_DEFAULT_ITER, false);
    return r.ok ? 1 : 0;
  }

  function tonyState() {
    if (!hasHost()) {
      return { name: TONY_DEFAULT, frameIndex: 0, frames: TONY_EMOTES[TONY_DEFAULT].frames, fps: TONY_EMOTE_FPS, file: TONY_EMOTES[TONY_DEFAULT].file + "_0.png", w: TONY_W, h: TONY_H, override: false, until: 0, remaining: 0 };
    }
    var st = tonyState0();
    var def = TONY_EMOTES[st.name] || TONY_EMOTES[TONY_DEFAULT];
    var elapsed = Math.max(0, G.frame - st.start);
    // GM 语义：image_index 每步 += image_speed(1) × sprite_get_speed(12) / GMS2FPS(60) = 0.2 帧，
    // 即每 5 步才换一帧；故 alarm 时长 frames*5*iterations 步 = iterations 遍（不是每步一帧）。
    var idx = def.frames > 0 ? (Math.floor(elapsed / TONY_STEPS_PER_FRAME) % def.frames) : 0;
    return {
      name: st.name, frameIndex: idx, frames: def.frames, fps: def.fps || TONY_EMOTE_FPS,
      file: def.file + "_" + idx + ".png", w: TONY_W, h: TONY_H,
      override: !!st.override, until: st.until, remaining: Math.max(0, st.until - G.frame),
      iterations: st.iterations
    };
  }

  function tonyOverride(flag) {
    if (!hasHost()) return false;
    var st = tonyState0();
    if (flag === undefined) return !!st.override;
    st.override = !!flag;
    return st.override;
  }

  function tonyReset() {
    if (!hasHost()) return false;
    var st = tonyState0();
    st.name = TONY_DEFAULT;
    st.iterations = TONY_DEFAULT_ITER;
    st.start = G.frame;
    st.until = G.frame + TONY_EMOTES[TONY_DEFAULT].frames * 5 * TONY_DEFAULT_ITER;
    st.override = false;
    st.lastShotUntil = 0;
    G.tonyEmote = TONY_DEFAULT;
    G.tonyUntil = st.until;
    return true;
  }

  // obj_FBoss_Tony_Create_0.gml:1-3
  function tonyFinalStart() {
    tonyOverride(false);                       // 前置保证可设（原版由新局 TonyOverride=0）
    tonyEmote("Evil", 99999, true);
  }

  // obj_FBoss_Tony_Destroy_0.gml:1-15
  function tonyFinalEnd(silent) {
    tonyOverride(false);
    if (!silent) tonyEmote("IdleHappy", 100, false);
    return true;
  }

  // scr_CalcWinRound.gml:80-114 的结算表情
  function tonyMoodFromBonus(bonus) {
    if (!hasHost()) return { ok: false, reason: "NOT_INSTALLED" };
    var br = (bonus == null) ? (G.bonusRestocks | 0) : (bonus | 0);
    var name = "Scream", iters = 4;
    if (br === 0) { name = "IdleSad"; iters = 10; }
    else if (br === 1) { name = "IdleHappy"; iters = 10; }
    else if (br === 2) { name = "HeadSwivel"; iters = 1; }
    else if (br === 3) { name = "HeadSwivel"; iters = 2; }
    else if (br === 4) { name = "HeadSwivel"; iters = 3; }
    var r = tonyEmote(name, iters, false);
    var st = tonyState0();
    var angry = false;
    // scr_CalcWinRound.gml:104-114：!instance_exists(obj_LastShotIndic) 时，
    // (Lives==1 或 有 obj_SV3Manager 且 Lives==2) 且 BonusRestocks==0 → Angry 3 + lastShot 指示 80 帧
    if (!(st.lastShotUntil > G.frame) && G.lives === 1 && br === 0) {
      var a = tonyEmote("Angry", 3, false);
      if (a.ok) { angry = true; st.lastShotUntil = G.frame + 80; }
    }
    return { ok: r.ok, name: name, iterations: iters, angry: angry, lastShotUntil: st.lastShotUntil };
  }

  function tonyGameOver() { return tonyEmote("Scream", 3, false); }   // scr_CalcWinRound.gml:23-25

  /* ==========================================================================================
   * 5c. 矮人宝石钉 —— 运行时（SVID=11 supervisor 专属）
   * ========================================================================================== */

  function gemById(id) {
    for (var i = 0; i < DWARF_GEMS.length; i++) if (DWARF_GEMS[i].id === id) return DWARF_GEMS[i];
    return null;
  }
  function gemByKey(key) {
    for (var i = 0; i < DWARF_GEMS.length; i++) if (DWARF_GEMS[i].key === key) return DWARF_GEMS[i];
    return null;
  }
  function gemByObj(obj) {
    for (var i = 0; i < DWARF_GEMS.length; i++) if (DWARF_GEMS[i].obj === obj) return DWARF_GEMS[i];
    return null;
  }

  function dwarfState0() {
    var st = G.mods.bosses;
    if (!st.dwarf) {
      st.dwarf = { enabled: false, typeCache: {}, pendingAt: 0, lastSpawn: null, spawns: 0 };
    }
    return st.dwarf;
  }

  // obj_SV11Manager_Alarm_0.gml 覆盖后的 TimeLine[round]（1..81 固定表；82+ 随机 13..33）
  function dwarfRoundType(round) {
    var ds = dwarfState0();
    var r = round | 0;
    if (ds.typeCache[r] !== undefined) return ds.typeCache[r];
    var t;
    if (r >= 1 && r <= DWARF_ROUND_MAX) t = DWARF_TIMELINE[r] || 0;
    else if (r > DWARF_ROUND_MAX) t = 13 + Math.floor(rnd() * 21);        // irandom_range(13,33)
    else t = 0;
    ds.typeCache[r] = t;
    return t;
  }

  function setDwarfEnabled(on) {
    if (!hasHost()) return false;
    var ds = dwarfState0();
    ds.enabled = !!on;
    if (!ds.enabled) { ds.pendingAt = 0; }
    pushTrace({ k: "dwarf-enabled", on: !!on, f: G.frame });
    return ds.enabled;
  }
  function dwarfEnabled() { return !!(G && hasHost() && dwarfState0().enabled); }

  function shuffleIdx(a) {
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(rnd() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  // scr_SetDwarfTonySpecPegs.gml:3-22：收集有活钉且无附魔的格
  function dwarfValidCells() {
    var out = [];
    for (var i = 0; i < G.pegs.length; i++) {
      var p = G.pegs[i];
      if (!p || p.pop) continue;
      if (!(p.base >= 1)) continue;
      if (p.ench) continue;
      out.push(i);
    }
    return out;
  }

  // scr_CreateDwarfTonySpecPeg.gml:76-99：每次独立随机取格，不消耗列表
  function dwarfAttachOne(gem, cells) {
    if (!gem) return { ok: false, reason: "UNKNOWN_GEM" };
    var idx = -1;
    for (var tries = 0; tries < 200; tries++) {
      var c = cells[Math.floor(rnd() * cells.length)];
      var p = G.pegs[c];
      if (p && !p.ench && !p.pop) { idx = c; break; }
    }
    if (idx < 0) return { ok: false, reason: "NO_FREE_CELL" };
    var r = attach(idx, gem.id, { arg2: 0 });     // scr_EnchantPeg(pegs, id, 0) → arg2=0 不可见
    if (!r.ok) return { ok: false, reason: r.reason };
    var peg = G.pegs[idx];
    // scr_EnchantPeg 里 obj_SV11Manager 存在时生成 spr_DTPegAppearFx（blend: dtType 0=lime / 1=red）
    if (peg) peg.dwarfFx = { f: G.frame, frames: 4, dtType: gem.dtType };
    return { ok: true, cell: idx, id: gem.id, obj: gem.obj };
  }

  // scr_SetDwarfTonySpecPegs.gml:24-246
  function dwarfSpawnNow() {
    var ds = dwarfState0();
    var round = G.round | 0;
    var type = dwarfRoundType(round);
    var cells = dwarfValidCells();
    if (!cells.length) {
      logEvent("DWARF_NO_VALID_CELL", { round: round, type: type });
      ds.lastSpawn = { round: round, type: type, at: G.frame, attached: 0, skipped: 0, byGem: {} };
      return { ok: true, round: round, type: type, attached: 0, skipped: 0, noCell: true };
    }
    shuffleIdx(cells);
    var calls = DWARF_TYPES[type] || [];
    var attached = 0, skipped = 0, byGem = {};
    for (var i = 0; i < calls.length; i++) {
      var count = calls[i][0], key = calls[i][1];
      var gem = gemByKey(key);
      for (var n = 0; n < count; n++) {
        var r = dwarfAttachOne(gem, cells);
        if (r.ok) { attached += 1; byGem[key] = (byGem[key] || 0) + 1; }
        else skipped += 1;
      }
    }
    ds.spawns += 1;
    ds.lastSpawn = { round: round, type: type, at: G.frame, attached: attached, skipped: skipped, byGem: byGem };
    logEvent("DWARF_SPAWN", { round: round, type: type, attached: attached, skipped: skipped });
    pushTrace({ k: "dwarf-spawn", round: round, type: type, attached: attached, skipped: skipped, f: G.frame });
    return { ok: true, round: round, type: type, attached: attached, skipped: skipped, byGem: byGem };
  }

  // scr_TriggerGemRockPegSpawn.gml:1-9 → obj_SV11Manager alarm_set(1, delay)
  function dwarfRoundStart(delay) {
    if (!hasHost()) return { ok: false, reason: "NOT_INSTALLED" };
    var ds = dwarfState0();
    if (!ds.enabled) return { ok: false, reason: "DISABLED" };
    ds.pendingAt = G.frame + (delay == null ? DWARF_SPAWN_DELAY : (delay | 0));
    pushTrace({ k: "dwarf-schedule", at: ds.pendingAt, f: G.frame });
    return { ok: true, at: ds.pendingAt };
  }

  function dwarfTick() {
    if (!hasHost()) return 0;
    var ds = dwarfState0();
    if (!ds.enabled || !ds.pendingAt) return 0;
    if (G.frame < ds.pendingAt) return 0;
    ds.pendingAt = 0;
    var r = dwarfSpawnNow();
    return r.attached | 0;
  }

  // 回合开始统一入口（宿主 enterRound 调用）：先按原版清空附魔，再排 50 帧后的生成
  function onRoundStart() {
    if (!hasHost()) return { ok: false, reason: "NOT_INSTALLED" };
    // scr_CalcWinRound.gml:306-320：_NextRnd → EnchantGrid 全 -1 + 销毁所有 obj_ParEnchant + 销毁 obj_EnchQueue
    var cleared = detachAll();
    var ds = dwarfState0();
    ds.pendingAt = 0;
    if (ds.enabled) dwarfRoundStart(DWARF_SPAWN_DELAY);
    return { ok: true, cleared: cleared, dwarf: ds.enabled, at: ds.pendingAt };
  }

  /* ==========================================================================================
   * 5d. 23 种宝石的触发效果（obj_Enchant_Dwarf_<Gem>_Alarm_1.gml 逐条）
   *     未实装项显式标 stub 并在 audit().gemStubs 里列出，不静默吞掉。
   * ========================================================================================== */

  function potentialNum() {
    return (G && G.counters && isFinite(G.counters.PotentialNum)) ? G.counters.PotentialNum : (G.potential || 0);
  }

  function coinBurst(peg, n) {
    if (!G || !G.coinFx || !peg) return;
    var k = Math.min(24, Math.max(0, n | 0));       // 只做视觉上限，钱单独结算
    for (var i = 0; i < k; i++) {
      G.coinFx.push({ x: peg.x + (Math.floor(rnd() * 12) - 6), y: peg.y + (Math.floor(rnd() * 12) - 6), t: 0 });
    }
  }

  function livePegsShuffled() { return shuffleIdx(livePegs(true)); }

  function itemSlots() {
    var out = [];
    if (!G || !G.items) return out;
    for (var i = 0; i < G.items.length; i++) if (G.items[i]) out.push(i);
    return out;
  }

  function mutateItemAt(slot, def) {
    var it = G.items[slot];
    if (!it || !def) return false;
    if (it.augment === "evil") return false;          // 原版：ItemAugment=="evil" 跳过
    var from = it.defId;
    it.defId = def.id; it.def = def; it.name = def.name; it.trig = def.trig || "";
    it.level = 0; it.augment = 0; it.counters = {}; it.charges = 0;
    logEvent("ITEM_MUTATED", { slot: slot, from: from, to: def.id, by: "DwarfGem" });
    return true;
  }

  var GEM_IMPL = {
    // Ruby：生成 global.CurrentRnd 个 obj_GhostCoin（各 +1 金币）
    21: function (peg) {
      var n = Math.max(0, G.round | 0);
      coinBurst(peg, n);
      gainMoney(n);
      return {};
    },
    // Garnet：round(global.Money*0.5) clamp(1,MaxMoney) 个 GhostCoin
    22: function (peg) {
      var amt = Math.max(1, Math.min(maxMoney(), Math.round((G.money || 0) * 0.5)));
      coinBurst(peg, amt);
      gainMoney(amt);
      return {};
    },
    // Sapphire：在 Nubby 位置生成 obj_NubbyDupe（灰盒单球模型，无分身系统）
    23: function (peg) {
      logEvent("DWARF_GEM_STUB", { id: 23, gem: "Sapphire", reason: "NO_MULTIBALL", peg: idxOf(peg) });
      return {};
    },
    // Emerald：洗牌活钉 → 取 4 个 scr_DoublePeg
    24: function () {
      var a = livePegsShuffled();
      var n = Math.min(4, a.length);
      for (var i = 0; i < n; i++) host.prim.doublePeg(a[i]);
      return {};
    },
    // Amethyst：所有 Perk 各入队一次；无 Perk 时强制触发所有道具
    25: function () {
      var perks = (host && host.perks && host.perks.inst) || [];
      if (perks.length) {
        for (var i = 0; i < perks.length; i++) {
          try { host.perks.fire(i, "DwarfAmethyst"); } catch (e) { logEvent("GEM_PERK_FIRE_ERROR", { slot: i }); }
        }
      } else {
        var slots = itemSlots();
        for (var s = 0; s < slots.length; s++) {
          try { host.items.fire(slots[s], "DwarfAmethyst"); } catch (e2) { logEvent("GEM_ITEM_FIRE_ERROR", { slot: slots[s] }); }
        }
      }
      return {};
    },
    // Citrine：找第一个空槽，从普通池随机装一件道具
    26: function () {
      // 宿主 S.items 初始为短数组（length 0），空槽要按原版 7 槽遍历，不能只看 length
      var slot = -1;
      for (var i = 0; i < 7; i++) if (!(G.items && G.items[i])) { slot = i; break; }
      if (slot < 0) { logEvent("GEM_CITRINE_NO_SLOT"); return {}; }
      var items = (host.data && host.data.ITEMS) || [];
      var pool = [];
      for (var j = 0; j < items.length; j++) if (items[j].pool && items[j].tier === 0) pool.push(items[j]);
      if (!pool.length) { logEvent("GEM_CITRINE_NO_POOL"); return {}; }
      var def = pool[Math.floor(rnd() * pool.length)];
      host.items.install(def);
      return {};
    },
    // Topaz：16 次 scr_SummonEntity（1/3/4/5/6/7/8/9/10/11/12/15/16 各 2 次）—— 灰盒无召唤物系统
    27: function (peg) {
      logEvent("DWARF_GEM_STUB", { id: 27, gem: "Topaz", reason: "NO_SUMMON_SYSTEM", peg: idxOf(peg) });
      return {};
    },
    // Opal：全场 scr_DoubleDoublePeg（= 2 次 double）+ 扣 PotentialNum*0.5
    28: function (peg) {
      var a = livePegs(true);
      for (var i = 0; i < a.length; i++) { host.prim.doublePeg(a[i]); host.prim.doublePeg(a[i]); }
      addNumber(-potentialNum() * 0.5, peg, "Enchant");
      return {};
    },
    // Aventurine：随机强制触发一件 summoner 类道具（scr_ForceTrigger(slot, 50)）
    29: function () {
      var items = (host.data && host.data.ITEMS) || [];
      var cand = [];
      var slots = itemSlots();
      for (var i = 0; i < slots.length; i++) {
        var it = G.items[slots[i]];
        var def = it && (it.def || items[it.defId]);
        if (def && def.eff === "summoner") cand.push(slots[i]);
      }
      if (!cand.length) { logEvent("GEM_AVENTURINE_NO_SUMMONER"); return {}; }
      var slot = cand[Math.floor(rnd() * cand.length)];
      try { host.items.fire(slot, "DwarfAventurine"); } catch (e) { logEvent("GEM_ITEM_FIRE_ERROR", { slot: slot }); }
      return {};
    },
    // Diamond：ItemInst[4]（灰盒第 4 槽 = 索引 3）存在则 ForceTrigger(4,20)
    30: function () {
      if (!G.items[3]) { logEvent("GEM_DIAMOND_EMPTY_SLOT4"); return {}; }
      try { host.items.fire(3, "DwarfDiamond"); } catch (e) { logEvent("GEM_ITEM_FIRE_ERROR", { slot: 3 }); }
      return {};
    },
    // BlackDiamond：只有音效 + 粒子
    31: function () { return {}; },
    // GoldenDiamond：所有道具各 ForceTrigger 一次
    32: function () {
      var slots = itemSlots();
      for (var i = 0; i < slots.length; i++) {
        try { host.items.fire(slots[i], "DwarfGoldenDiamond"); } catch (e) { logEvent("GEM_ITEM_FIRE_ERROR", { slot: slots[i] }); }
      }
      return {};
    },
    // Malachite：找 PegNum 最高的其他活钉 → 连升 4 档（PegSpawn[MyPegID+5] = +4）
    33: function (peg) {
      var a = livePegs(true), best = null;
      for (var i = 0; i < a.length; i++) {
        if (a[i] === peg) continue;
        if (!best || a[i].id > best.id) best = a[i];
      }
      if (!best) { logEvent("GEM_MALACHITE_NO_TARGET"); return {}; }
      var n = Math.min(4, Math.max(0, 111 - best.id));
      for (var k = 0; k < n; k++) host.prim.doublePeg(best);
      if (n < 4) logEvent("GEM_MALACHITE_PEG_MAX", { pegs: idxOf(best) });
      return {};
    },
    // Tourmaline：全场 scr_DoubleDoublePeg（= 2 次 double）
    34: function () {
      var a = livePegs(true);
      for (var i = 0; i < a.length; i++) { host.prim.doublePeg(a[i]); host.prim.doublePeg(a[i]); }
      return {};
    },
    // Zircon：所有非 evil 道具变异为随机 Tier2 池道具（scr_MutateItem(0, ItemPair[newId])）
    35: function () {
      var items = (host.data && host.data.ITEMS) || [];
      var pool = [];
      for (var i = 0; i < items.length; i++) if (items[i].pool && items[i].tier === 2) pool.push(items[i]);
      if (!pool.length) { logEvent("GEM_ZIRCON_NO_POOL"); return {}; }
      var slots = itemSlots(), n = 0;
      for (var s = 0; s < slots.length; s++) {
        var it = G.items[slots[s]];
        if (!it || it.augment === "evil") continue;
        var def = null, guard = 0;
        do { def = pool[Math.floor(rnd() * pool.length)]; guard += 1; } while (def && def.id === it.defId && guard < 40);
        if (def && mutateItemAt(slots[s], def)) n += 1;
      }
      logEvent("GEM_ZIRCON_MUTATED", { n: n });
      return {};
    },
    // Peridot：100 次 scr_SummonEntity(9) —— 灰盒无召唤物系统
    36: function (peg) {
      logEvent("DWARF_GEM_STUB", { id: 36, gem: "Peridot", reason: "NO_SUMMON_SYSTEM", peg: idxOf(peg) });
      return {};
    },
    // Amber：scr_AddNumber(PotentialNum*3) + 分数乘算特效
    37: function (peg) {
      addNumber(potentialNum() * 3, peg, "Enchant");
      return {};
    },
    // Coal：scr_AddNumber(-PotentialNum)
    38: function (peg) {
      addNumber(-potentialNum(), peg, "Enchant");
      return {};
    },
    // Slate：禁用第 3/4/5 槽道具（scr_DisableItem(inst, slot)）
    39: function () {
      var n = 0;
      for (var s = 2; s <= 4; s++) {
        var it = G.items[s];
        if (it && !it.disabled) { it.disabled = true; n += 1; }
      }
      logEvent("GEM_SLATE_DISABLED", { n: n });
      return {};
    },
    // FoolsGold：global.Money -= 20，clamp(0, MaxMoney)
    40: function () {
      gainMoney(-20);
      if (G.money < 0) G.money = 0;                   // 原版 clamp(0, MaxMoney)，gainMoney 只 clamp 上限
      return {};
    },
    // Chalk：所有非 evil 道具变异为普通池道具（scr_MutateItem(1, newId)）
    41: function () {
      var items = (host.data && host.data.ITEMS) || [];
      var pool = [];
      for (var i = 0; i < items.length; i++) if (items[i].pool) pool.push(items[i]);
      if (!pool.length) { logEvent("GEM_CHALK_NO_POOL"); return {}; }
      var slots = itemSlots(), n = 0;
      for (var s = 0; s < slots.length; s++) {
        var it = G.items[slots[s]];
        if (!it || it.augment === "evil") continue;
        var def = null, guard = 0;
        do { def = pool[Math.floor(rnd() * pool.length)]; guard += 1; } while (def && def.id === it.defId && guard < 40);
        if (def && mutateItemAt(slots[s], def)) n += 1;
      }
      logEvent("GEM_CHALK_MUTATED", { n: n });
      return {};
    },
    // Sulfur：洗牌活钉 → 取 3 个 scr_SpawnPeg(1,id,1)（数字变 1）
    42: function () {
      var a = livePegsShuffled();
      var n = Math.min(3, a.length);
      for (var i = 0; i < n; i++) {
        var idx = idxOf(a[i]);
        if (idx >= 0) host.prim.spawnPeg(idx, 1, 1);
      }
      return {};
    },
    // Sandstone：全场 scr_HalvePeg
    43: function () {
      var a = livePegs(true);
      for (var i = 0; i < a.length; i++) host.prim.halvePeg(a[i]);
      return {};
    }
  };

  /* ==========================================================================================
   * 6. 注册 / 安装 / 审计
   * ========================================================================================== */

  /* 生命周期自省：把 doc12 的 onAttach/onBeforePop/onAfterPop/onBallHit/onDetach
     映射到本模块的实际能力。宿主只有 pop 前钩子（index.html ENCH_IMPL.onPop），因此：
       - onBeforePop 承载 before 语义；after 型效果（HydroBomb/Crazy 等）在 before 内同步执行
       - onAfterPop 恒为 null（宿主无调用点），显式标注 unsupported 而不是假装实现
       - onBallHit 已实现，但宿主 P1.0 无球体碰撞回调点；P1.5 接碰撞后启用 */
  function hooks(x) {
    var def = (typeof x === "number") ? enchById(x) : enchByObj(x);
    if (!def) return null;
    var a = adapters[def.obj] || null;
    return {
      id: def.id, obj: def.obj, when: def.when, once: !!def.once, stub: !!def.stub,
      onAttach: function (peg, opts) { return attach(peg, def.id, opts); },
      onBeforePop: function (peg, source) {
        return a ? a.onPop(peg, source) : { preventPop: false, mul: 1 };
      },
      onAfterPop: null,
      onAfterPopUnsupported: "宿主 popPeg 无 after 调用点（P1.0 只有 ENCH_IMPL 前置钩子）",
      onBallHit: function (peg, source) { return onBallHit(peg, source); },
      onDetach: function (peg) { return detach(peg); }
    };
  }

  function audit() {
    var impl = 0, stubs = [];
    for (var i = 0; i < ENCHANTS.length; i++) {
      if (ENCHANTS[i].stub) stubs.push({ id: ENCHANTS[i].id, obj: ENCHANTS[i].obj, reason: ENCHANTS[i].reason });
      else impl += 1;
    }
    var gemStubs = DWARF_GEMS.filter(function (g) { return !!g.stub; })
      .map(function (g) { return { id: g.id, obj: g.obj, reason: g.reason }; });
    return {
      version: VERSION, dataVersion: DATA_VERSION,
      bosses: BOSSES.length,
      finals: FINAL_BOSSES.length,
      finalsImplemented: FINAL_BOSSES.filter(function (b) { return !!b.implemented; }).length,
      finalStubs: FINAL_BOSSES.filter(function (b) { return !!b.stub; }).map(function (b) { return b.id; }),
      enchants: ENCHANTS.length,
      implemented: impl,
      stubs: stubs,
      dwarfGems: DWARF_GEMS.length,
      dwarfGemStubs: gemStubs.map(function (g) { return g.id; }),
      dwarfGemStubDetail: gemStubs,
      dwarfTypes: Object.keys(DWARF_TYPES).length,
      tonyEmotes: Object.keys(TONY_EMOTES).length,
      installed: !!(host && host.__nnfBossInstalled === VERSION),
      hostHooks: !!(host && host.hooks && host.hooks.enchants),
      legacyOverridden: (G && G.mods && G.mods.bosses && G.mods.bosses.legacyOverridden) || [],
      errors: []
    };
  }

  function install(h) {
    if (!h) h = NNF.host;
    if (!h) return false;
    if (h.__nnfBossInstalled === VERSION) { host = h; G = h.state; return true; }
    host = h;
    G = h.state;
    if (!G) return false;
    G.mods = G.mods || {};
    var st = G.mods.bosses = G.mods.bosses || {};
    st.activeBoss = st.activeBoss || 0;
    st.activeFinal = st.activeFinal || 0;
    st.enchants = st.enchants || {};
    st.defeated = st.defeated || [];
    st.banner = st.banner || null;

    h.hooks = h.hooks || {};
    h.hooks.enchants = h.hooks.enchants || {};
    st.legacyOverridden = [];
    for (var i = 0; i < ENCHANTS.length; i++) {
      var def = ENCHANTS[i];
      var adapter = makeAdapter(def);
      if (originals[def.obj] === undefined) originals[def.obj] = h.hooks.enchants[def.obj] || null;
      // 宿主 P1.0 的 ENCH_IMPL 是 const 对象且 hooks.enchants 与它同一引用：
      // Bedrock/Negative/Husk 已有 legacy 实现。legacy 只是简化版（Bedrock 不销附魔、
      // Husk 无 destroyOnly 语义），P1.4 必须按 facts 精确实现，故覆盖并在审计里留痕。
      if (typeof h.hooks.enchants[def.obj] === "function" ||
        (h.hooks.enchants[def.obj] && typeof h.hooks.enchants[def.obj].onPop === "function")) {
        st.legacyOverridden.push(def.obj);
      }
      h.hooks.enchants[def.id] = adapter;       // 数字 id（doc13 §4.3 约定）
      h.hooks.enchants[def.obj] = adapter;      // 对象名（宿主 p.ench 的查表键）
      adapters[def.obj] = adapter;
      if (NNF.modules && NNF.modules.enchants) NNF.modules.enchants[def.obj] = adapter;
    }
    // 23 种矮人宝石：只注册对象名键（宿主 p.ench 用对象名查），不占 ENCHANTS 的数字 id 空间，
    // 这样 listEnchants()/audit().enchants 仍是原版 19 个常规附魔（test_bosses 冻结断言）。
    for (var gi = 0; gi < DWARF_GEMS.length; gi++) {
      var gem = DWARF_GEMS[gi];
      var gAdapter = makeAdapter(gem);
      adapters[gem.obj] = gAdapter;
      h.hooks.enchants[gem.obj] = gAdapter;
      if (NNF.modules && NNF.modules.enchants) NNF.modules.enchants[gem.obj] = gAdapter;
      st.gemAdapters = true;
    }
    h.__nnfBossInstalled = VERSION;
    installedVersion = VERSION;
    pushTrace({ k: "boss-install", version: VERSION, f: G.frame });
    return true;
  }

  function teardown() {
    if (!host) return false;
    detachAll();
    var hooks = host.hooks && host.hooks.enchants;
    if (hooks) {
      for (var i = 0; i < ENCHANTS.length; i++) {
        var def = ENCHANTS[i];
        if (originals[def.obj]) hooks[def.obj] = originals[def.obj];
        else delete hooks[def.obj];
        delete hooks[def.id];
      }
      for (var gi = 0; gi < DWARF_GEMS.length; gi++) {
        var gem = DWARF_GEMS[gi];
        if (originals[gem.obj]) hooks[gem.obj] = originals[gem.obj];
        else delete hooks[gem.obj];
        if (NNF.modules && NNF.modules.enchants) delete NNF.modules.enchants[gem.obj];
      }
    }
    delete host.__nnfBossInstalled;
    host = null;
    G = null;
    return true;
  }

  var api = {
    version: VERSION,
    DATA_VERSION: DATA_VERSION,
    MOD: MOD,
    BOSSES: BOSSES,
    ENCHANTS: ENCHANTS,
    FINAL_BOSSES: FINAL_BOSSES,
    IMPL: IMPL,

    install: install,
    teardown: teardown,
    isInstalled: function () { return !!(host && host.__nnfBossInstalled === VERSION); },

    listBosses: function () { return BOSSES.map(function (b) { return { id: b.id, name: b.name, zone: b.zone, pegCount: b.pegCount, enchantId: b.enchantId, endless: b.endless }; }); },
    listEnchants: function () { return ENCHANTS.map(function (e) { return { id: e.id, obj: e.obj, name: e.name, when: e.when, once: e.once, stub: !!e.stub }; }); },
    listFinals: function () { return FINAL_BOSSES.map(function (b) { return { id: b.id, name: b.name, stub: !!b.stub, implemented: !!b.implemented }; }); },
    bossById: bossById,
    enchantById: enchById,
    finalById: finalById,

    attach: attach,
    detach: detach,
    detachAll: detachAll,
    trigger: trigger,
    onBallHit: onBallHit,
    hooks: hooks,

    zoneOf: zoneOf,
    roundType: roundType,
    pickBoss: pickBoss,
    start: start,
    startFinal: startFinal,
    tickFinal: tickFinal,
    end: end,
    sync: sync,

    // —— Tony 表情（scr_TonyEmote 语义）——
    tonyEmote: tonyEmote,
    tonyTick: tonyTick,
    tonyState: tonyState,
    tonyReset: tonyReset,
    tonyOverride: tonyOverride,
    tonyMoodFromBonus: tonyMoodFromBonus,
    tonyGameOver: tonyGameOver,
    listTonyEmotes: function () {
      return Object.keys(TONY_EMOTES).map(function (k) {
        return { name: k, frames: TONY_EMOTES[k].frames, fps: TONY_EMOTES[k].fps, file: TONY_EMOTES[k].file };
      });
    },

    // —— 矮人宝石钉（SVID=11 supervisor）——
    DWARF_GEMS: DWARF_GEMS,
    DWARF_TYPES: DWARF_TYPES,
    DWARF_TIMELINE: DWARF_TIMELINE,
    gemById: gemById,
    gemByKey: gemByKey,
    gemByObj: gemByObj,
    dwarfRoundType: dwarfRoundType,
    dwarfEnabled: dwarfEnabled,
    setDwarfEnabled: setDwarfEnabled,
    dwarfRoundStart: dwarfRoundStart,
    dwarfSpawnNow: dwarfSpawnNow,
    dwarfTick: dwarfTick,
    dwarfValidCells: dwarfValidCells,
    onRoundStart: onRoundStart,
    listDwarfGems: function () {
      return DWARF_GEMS.map(function (g) {
        return { id: g.id, obj: g.obj, name: g.name, dtType: g.dtType, stub: !!g.stub, reason: g.reason || "" };
      });
    },

    state: function () { return (G && G.mods) ? G.mods.bosses : null; },
    audit: audit,
    _originals: originals
  };

  NNF.bosses = api;
  NNF.enchants = api;                          // doc13 §3.6 的命名空间子对象

  // —— NNF.define 注册（宿主 P1.0 未带 core.js，缺少 NNF.define 时提供最小兼容层）——
  var spec = {
    name: MOD,
    version: VERSION,
    requires: "core>=1.0.0 <2.0.0",
    data: DATA_VERSION,
    setup: function (h) { return install(h || NNF.host); },
    teardown: teardown,
    api: api
  };
  var fwPresent = !!(NNF.modules && NNF.modules.defs);   // _framework.js 已接管生命周期
  if (typeof NNF.define !== "function") {
    NNF.define = function (name, s) {
      NNF.modules = NNF.modules || {};
      NNF.modules[name] = s;
      if (NNF.ready && s && typeof s.setup === "function") {
        try { s.setup(NNF); } catch (err) { if (G) logEvent("MODULE_SETUP_ERROR", { name: name, msg: String((err && err.message) || err) }); }
      }
      return s;
    };
  }
  NNF.define(MOD, spec);
  if (!fwPresent) {
    NNF.modules = NNF.modules || {};
    NNF.modules[MOD] = spec;
  }

  // —— 无框架时的自举：宿主已 boot 立即装，否则包一层 boot ——
  // 有框架时不要包：框架已在 bootProxy 内统一 setup，重复包裹会让 install 跑两次。
  if (NNF.host) install(NNF.host);
  else if (!fwPresent && typeof NNF.boot === "function") {
    var _boot = NNF.boot;
    NNF.boot = function () {
      var r = _boot.apply(NNF, arguments);
      install(NNF.host || arguments[0]);
      return r;
    };
  }

  /* §UNVERIFIED（模块级，测试输出会打印）：
   *  - 6 Electron / 11 Nucleus：无事件脚本，仅数据占位。
   *  - 2 Go To Hell：无脚本，startFinal(_, 2) 返回 FINAL_BOSS_NOT_IMPLEMENTED。
   *  - EnchTrigType 0/1/2 的编码语义未证实；本模块按 when="pop"|"hit" 归类实现。
   *  - Boss 出现分布（zone 过滤 + RecentSpEv 去重）按 facts 分配表实现，P1 不验收分布。
   *  - Booger(17)：obj_SnotShot 命中规则未提取，灰盒只记录触发、不生成弹体。
   *  - SnowGlobe(18)：复制数量在两份文档间冲突，按 +1 临时钉实现。
   *  - Burglar(19)：ItemLevel 语义在灰盒未接升级体，卖价×2 用 level>=1 近似。
   *  - 「其他活钉」口径只含 base>=1 永久钉（与宿主 livePegs 一致）；TempPeg 是否计入未证实。
   *  - 宿主 installItem 固定 augment:0，evil 道具无法经正常流程产生；Burglar 的 evil 分支按 schema 字符串判断。
   *  - 宿主无 ballHit 调用点：Spikey/Circuit/Burglar 的 hit 语义在灰盒由 popPeg 前置触发（P1.5 接球体碰撞后启用 onBallHit）。
   *  - 附魔 EnchLife（被 halve 递减、归零消失）未在灰盒实现：Boss 附魔持续整轮，回合结束清理。
   *  - 宿主只有 pop 前钩子：after 型效果在 onPop 内同步执行；Crazy 用「含本次 pop」的基数估算。
   */
})(window.NNF);
