/* ============================================================================================
 * Nubby's Number Factory 1:1 — P1.1 Perk 模块
 * 文件：webgray/nubby/modules/perks.js
 * 版本：1.3.0
 *
 * 范围（P1，共 27 个 Perk）：
 *   P1.1 既有 12 个：1,3,4,6,7,8,9,13,16,19,23 + 2（不可达，历史遗留实现）
 *   A 段新增 9 个：12,14,17,18,24,25,27,28,29
 *   B 段新增 6 个（帧类 trig，宿主全部未按原版语义派发）：5,15,20,21,22,26
 *   —— 全部多实例（PerkInst）逐实例独立触发。
 *
 * 不实现 4 个不可达 Perk：11,30,31,32
 *   （另 id 2 已有实现但同样不可达）。依据 obj_PerkMGMT_Create_0.gml:36-68：
 *   它们注册时 scr_Init_Perk 第 6 参 InPerkItemPool = 0，商店 / 宝箱 / Perk 赠礼都抽不到
 *   （抽取入口 obj_Chest_Alarm_1 先过 InPerkItemPool 闸门，且 33 条里只有它们为 0）。
 *   见 docs/design/23-Perk范围裁定.md 逐条表。
 *
 * 依据（只读）：
 *   - docs/reference/datawin/all_scripts/gml_Object_obj_Perk_*_Alarm_0.gml（逐字实现）
 *   - docs/reference/datawin/all_scripts/scr_ForceTrigger.gml / scr_DisableItem.gml /
 *     scr_TrackFire.gml / scr_ItemQueue.gml / scr_Init_Item（ItemMGMT Create 调用）
 *   - docs/design/12-P1实施规格与验收.md §2.1.3（12 Perk 表）、§2.0.1/§2.0.2（队列/计数器）
 *   - docs/design/13-灰盒模块化接口.md（NNF.define / hooks.perks 契约）
 *   - docs/design/16-数据事实并入裁定.md D16-2（多实例）、§7.3（数字复核）、§8.2
 *   - docs/reference/nubby-p1-facts.md §1.2 / §2 Perk 段
 *
 * 关键语义（与 facts 对齐）：
 *   1) 叠加 = 多实例，不是数值叠加。宿主 gameEv 已按 PerkInst 顺序给每个匹配实例
 *      delay = 3*i+1（1,4,7…）；本模块每个实例收到回调后各自执行一次效果。
 *   2) CountAsDispUp 只影响 UI：同 ID 第 2 个实例起 countAsDispUp=false，显示为堆叠图标，
 *      角标=数量-1；不同 ID 第 9 个起只是压缩排布，不折叠。提供 dispView()/syncDisp()。
 *   3) ForceTrigger(slot,n) 原版语义：先看 obj_ItemParent 是否存在；目标槽空则不入队；
 *      augment=="corrupted" 只播 FX 不入队；队列空闲 → 首条 1 帧后执行，非空 → 追加到
 *      队尾（后续每 3 帧一条）。本模块写入宿主 S.queues.items，等价实现。
 *   4) DisableItem 永久：宿主用 it.disabled 作为唯一效果闸门（fireItem 检查），
 *      本模块只置该字段，并同步到 S.disabled（UI 标记，回合开始会被宿主清空，符合 D12-1）。
 *
 * 宿主缺口与适配（P1.0 现状，见 index.html；本模块不改宿主）：
 *   a) 宿主未派发 S2Trigger1 / 1Second / 3Second —— 分别由 Perk1 / Perk8 / Perk6 消费。
 *      适配：模块在 setup 时装一个「帧计数器 tap」（把 S.frame 改成访问器，配置可关），
 *      - 每帧比较槽 2 道具实例的 rndFireNum 增量 → 等价 scr_TrackFire 的 S2Trigger1；
 *      - 仅在 scene=="ball" 时按 60/180 帧累计 1Second/3Second，阈值命中后下一帧派发。
 *      帧 tap 只入 Perk 队列（不调用 gameEv），避免时间事件误触时间类道具造成双发。
 *      teardown 会还原 S.frame 为普通数据属性。
 *   b) 宿主未实现 forceTrigger/disableItem —— 本模块内部实现（写 S.queues.items /
 *      it.disabled），语义见上；若未来宿主提供 host.prim.forceTrigger/disableItem，
 *      可在 api.configure({useHostPrim:true}) 前手动接线（默认不用，避免猜接口）。
 *   c) 宿主 installItem 丢弃 def.mutantTrig，data.js 也只有 trig 字段。
 *      Perk9（Zombie）的 EvTypeAlt 判定用回退表 ALT_FIRSTPOP（scr_Init_Item 第 12 参
 *      == "FirstPop" 的 12 个 id），并优先读 it.altTrig / it.evTypeAlt / it.def.mutantTrig。
 *   d) 宿主 gameEv 对 disabled 道具既不入队也不执行；原版只有效果入口拦。两者对
 *      「已禁用道具不再产生效果/不再 TrackFire」等价，本模块不修改宿主行为。
 *
 * 宿主缺口（A 段 / P1.2 新增，均在本模块内适配，未改 index.html）：
 *   e) Perk12 需要「建充能条」，而宿主只把 makeChargeBar 用于自身 gameEv 分支，未通过
 *      NNF_HOST 暴露给模块。适配：按宿主 bar 的字段表（index.html:556-568）、槽坐标公式
 *      （index.html:4045 invSlots：x = 614+115*i, y = 116）、上限 64 直接写 S.chargeBars。
 *      宿主 itemChargeTick（:570-580）按 slot 查父实例并校验 defId，父实例失效即自删，
 *      所以临时道具销毁后条会自动消失，无需模块清理。
 *      ★ 仍需宿主提供：au_ItemSpawn 音效（Alarm_0:139）与 scr_Part_Fireworks(scr_PartAmt(25))
 *      粒子（:140）—— 模块 env 只有 hook()，无 sfx / 粒子通道，这两项目前**未接**。
 *   f) Perk28 需要 obj_LvlMGMT.CounterFoodsEaten（原版唯一增量点
 *      obj_FakeFoodItem_Destroy_0.gml:1，初值 obj_LvlMGMT_Create_0.gml:66=0，全局累计不清零）。
 *      灰盒无该计数器，S.fakeFood 是单实例动画（index.html:4380 建 / :2340 销毁）。
 *      适配：帧 tap 检测「上一帧有、本帧置 null 或换成另一对象」即 +1。
 *      ★ 差异：原版在 Destroy 瞬间计数，灰盒延后 ≤1 帧；连续两次吃在同一帧内发生会漏计
 *      （灰盒一次点击只能吃一个，实际不可达）。
 *   g) Perk12 的 ItemTemporary 清理与 MysteryBoxInstID 归位，原版在
 *      scr_PrepareRound:190-196 / :49（回合开始）。宿主 resetRoundCounters 不清理临时道具、
 *      也没有该字段，且 host.resetRound 只是别名（宿主内部直调同名函数，包不住）。
 *      适配：帧 tap 比较 S.counters.CurrentRnd 变化触发。★ 已知偏差：Boss 赠礼后的
 *      enterRound（index.html:1708，不经 setRound）不再触发第二次清理。
 *
 * 宿主缺口（B 段 / P1.3 新增，均在本模块内适配，未改 index.html）：
 *   h) 宿主对 "<k>Popped" 的派发语义与原版不同：index.html:874 派发的是
 *      S.popCount + "Popped"，S.popCount 在**每次发射**开始时（resetShotCounters，
 *      index.html:1271-1278）归零 ⇒ 它是「本发内第 k 个钉子」的一次性事件；
 *      而原版 scr_PopPeg.gml:87-146 / :258-317 的 PegsN 是**回合累计**、达 N 派发并归零，
 *      且每回合 scr_PrepareRound.gml:7-16 清零。两者语义不同，宿主事件会误触发/漏触发。
 *      适配：帧 tap 用 S.counters.PegsHit（宿主唯一增量点 index.html:869，整局累计）
 *      的帧增量自建 Pegs{10,15,20,30}，回合切换（CurrentRnd 变）时归零，
 *      再以 pending「下一帧派发」对齐 A 段时钟口径。
 *      ★ 同时把这 6 个 Perk 实例的 trig 改写成 "@frame:<原生 trig>"（syncFrameTrigs），
 *      使宿主 gameEv 永远不可能命中它们（原 trig 存 _origTrig，teardown 还原）。
 *      道具侧的 Popped 触发仍走宿主既有事件（属宿主缺口，不在 Perk 模块范围）。
 *   i) 宿主不派发 S5Trigger10 / 1andHalfSecond：
 *      - S5Trigger10 原版在 scr_TrackFire.gml:116-142 case 5，槽 5 每触发 10 次派发；
 *        灰盒 fireItem（index.html:751-770）只累加 it.rndFireNum，不派发任何 gameEv
 *        ⇒ 帧 tap 比较槽 5（S.items[4]）的 rndFireNum 增量，回合内累计到 10 派发。
 *      - 1andHalfSecond 原版在 obj_LvlMGMT_Alarm_5.gml:19-23（每 30 步 +0.5，累计 1.5
 *        派发并归零）；与 A 段 1Second/3Second 同口径用 ballFrames % 90 适配。
 *      - 两者均为「帧末登记、下一帧派发」，比原版同步派发晚 1 帧（与 A 段已知偏差同类）。
 *   j) 6 个 Perk 末尾的 scr_FX_PerkFire()（Alarm_0 末行）与 Battery 的 scr_PerkQueue()
 *      无宿主通道：模块 env 只有 hook()，没有 sfx / 粒子通道 ⇒ 未接（与 A 段缺口 e 同类）。
 *
 * 未证实 / 风险（详见文件末尾）：
 *   - 1Second/3Second 的原版派发时钟是否也在非球场景（商店等）走，未证实；本模块只在
 *     scene=="ball" 累计（与 RoundTime 口径一致），非球场景不派发。
 *   - EvTypeAlt 仅在 SV4 supervisor 局激活（obj_GONewGameBtn_Step_0.gml:88 的 case 4），
 *     普通局 SVID 默认值未证实；本模块按 doc12 X4 要求「必须覆盖 alt」实现。
 *   - corrupted 判定只认字符串 "corrupted"（宿主 P1.0 installItem 写 augment:0，尚无
 *     corrupted 生成点；道具模块实装后若用别的编码，需要接 api.setCorruptedPredicate）。
 *   - B 段：1andHalfSecond 沿用 A 段口径「仅 scene=="ball" 累计」。原版
 *     obj_LvlMGMT_Alarm_5.gml:1 的条件是 global.GameMode == 1 && instance_exists(obj_ParNubby)，
 *     ParNubby 是场上发射器，商店场景可能仍存在 ⇒ 原版或许在商店也走 1.5s 时钟，未证实；
 *     灰盒按球场景口径，非球场景不派发。
 *   - B 段：10/15/20/30Popped 的回合累计依赖 S.counters.PegsHit 单调递增。若将来宿主改成
 *     每发清零，本模块 onFrame 的「delta < 0 ⇒ delta = cur」分支会把它当作清零后重新计数，
 *     累计语义仍成立（只是清零那一帧的旧值丢失，边界不可达）。
 * ========================================================================================== */

(function (root) {
  "use strict";

  var NNF = root.NNF;
  if (!NNF) {
    try {
      console.error("[perks] 未找到 NNF：请在 index.html 内联脚本之后加载，或先加载 modules/_framework.js");
    } catch (e) { /* ignore */ }
    return;
  }

  var MODULE_NAME = "perks";
  var VERSION = "1.3.1";
  var CORE_REQUIRES = "core>=1.0.0 <2.0.0";
  var FIRST_POP = "FirstPop";

  /* ------------------------------------------------------------------------------------------
   * EvTypeAlt 回退表：scr_Init_Item(... arg12 == "FirstPop") 的 12 个道具 id
   * 来源：gml_Object_obj_ItemMGMT_Create_0.gml 184 条 scr_Init_Item 调用逐条解析。
   * data.js 只保留 trig（EvType），mutantTrig 全为 null，故需内置。
   * ---------------------------------------------------------------------------------------- */
  var ALT_FIRSTPOP = { 3: 1, 4: 1, 8: 1, 9: 1, 11: 1, 42: 1, 44: 1, 54: 1, 56: 1, 57: 1, 67: 1, 149: 1 };

  /* EvTypeAlt 回退表 2：scr_Init_Item(... arg12 == "NubbyDies") 的 8 个道具 id
   * 来源：gml_Object_obj_ItemMGMT_Create_0.gml 的 184 条 scr_Init_Item 逐条解析
   * （arg11 = EvType，arg12 = MutantTrig）。同一解析法先用 "FirstPop" 交叉验证过：
   * 它复现出与 P1.1 实现完全一致的 12 个 id（即 ALT_FIRSTPOP），故本表可信。
   * Perk 27（Warlock）判定需要它；data.js 的 mutantTrig 全为 null，故内置。 */
  var ALT_NUBBYDIES = { 6: 1, 15: 1, 29: 1, 32: 1, 47: 1, 51: 1, 52: 1, 65: 1 };
  var NUBBY_DIES = "NubbyDies";

  /* B 段（P1.3）帧类 trig —— 宿主对这 6 个 trig 全部未按原版语义派发（缺口 h/i），
   * 由本模块帧 tap 自建派发源，并把 Perk 实例的 trig 改写为 FRAME_PREFIX + 原生 trig。
   * 依据：obj_PerkMGMT_Create_0.gml:41/51/56/57/58/62 的 scr_Init_Perk 第 4 参。 */
  var FRAME_PREFIX = "@frame:";
  var FRAME_TRIGS = {
    "10Popped": 1, "15Popped": 1, "20Popped": 1, "30Popped": 1,
    "S5Trigger10": 1, "1andHalfSecond": 1
  };
  /* 回合累计档位（scr_PopPeg.gml:87-146 与 :258-317 两处同构，Pegs{10,15,20,30} 达 N 归零） */
  var PEG_TIERS = [10, 15, 20, 30];
  /* House'O'Cards 的 9 个 EvType 字面量（obj_Perk_CardTower_Alarm_0.gml:10-45 与 :53-79） */
  var CARD_POPPED = {
    "2Popped": 1, "3Popped": 1, "5Popped": 1, "8Popped": 1, "10Popped": 1,
    "12Popped": 1, "15Popped": 1, "20Popped": 1, "30Popped": 1
  };
  var SUMMONER = "summoner";          // scr_Init_Item 第 8 参 GeneralEffect

  /* MystBoxPool：gml_Object_obj_Perk_MysteryBox_Create_0.gml:9-46，共 31 条（index 0..30）。
   * :13-20 第 5 项（index 4）按 obj_CH7Manager 是否存在二选一：不存在 → 5，存在 → 25。
   * 灰盒等价：S.chapter === 7。依据 index.html:438 的
   *   CHAPTER_OVERRIDE[7] = { zero: [49, 5], set1: [25] }
   * 它逐项复刻 obj_CH7Manager_Create_0.gml:5-9 的 InItemPool[49]=0 / [5]=0 / [25]=1。
   * ★ 纠正：docs/design/23-Perk范围裁定.md 写「约 20 条」，实测 31 条，以本表为准。 */
  var MYSTBOX_POOL = [
    0, 2, 3, 4, 5, 9, 8, 10, 11, 12, 14, 16, 17, 20, 21, 22, 23, 24, 28, 29, 30,
    32, 33, 37, 40, 41, 52, 59, 35, 55, 65
  ];
  var MYSTBOX_POOL_CH7_SLOT = 4;      // 被章节替换的下标（Create_0:13-20）
  var MYSTBOX_POOL_CH7_VALUE = 25;    // CH7 时的取值
  var MYSTBOX_SPEC_SLOT = 1;          // Alarm_0:4 _SpecifySlot = 1

  /* 充能条 9 档（EvType）→ 秒。原版 obj_ItemChargeBar 的 ChargeTime 以帧计 = 秒 × 60。
   * 逐档出处 obj_Perk_MysteryBox_Alarm_0.gml:38/49/60/71/82/93/104/115/126
   * （30/60/90/120/150/180/210/240/300 帧，步长 30）。
   * 宿主 TICK_EV（index.html:232）用同一 9 档、同一换算（makeChargeBar:558 round(step*60)）。 */
  var TICK_SEC = {
    "HalfSecond": 0.5, "1Second": 1, "1andHalfSecond": 1.5, "2Second": 2, "2andHalfSecond": 2.5,
    "3Second": 3, "3andHalfSecond": 3.5, "4Second": 4, "5Second": 5
  };
  var SLOT_TOTAL = 7;                 // obj_ItemMGMT.ItemInst[1..7] 固定 7 槽

  /* GML 数值语义的逐位等价（不拿 JS 默认行为顶替） */
  function gmlDiv(a, b) {              // GML div：整除，向零截断
    var q = (a || 0) / (b || 1);
    return q < 0 ? Math.ceil(q) : Math.floor(q);
  }
  function gmlRound(x) {               // GML round：恰在 .5 时取偶（banker's rounding）
    var f = Math.floor(x), d = x - f;
    if (d > 0.5) return f + 1;
    if (d < 0.5) return f;
    return (f % 2 === 0) ? f : f + 1;
  }

  /* ------------------------------------------------------------------------------------------
   * 12 个 Perk 的逐字实现（gml_Object_obj_Perk_<Name>_Alarm_0.gml）
   * 外层条件 if (DisablePerk == false && global.GameMode == 1) 由宿主/模块层承担：
   *   - 宿主 firePerk 已跳过 pk.disabled；
   *   - GameMode 在灰盒不存在（P1 恒为正式局）。
   * 末尾 scr_PerkQueue() 由宿主队列承担，handler 不再入 Perk 队列。
   * ---------------------------------------------------------------------------------------- */

  function runSnakeEyes(c) {
    // ① 所有非空槽各 ForceTrigger(i,1)
    var its = c.items();
    for (var i = 0; i < its.length; i++) {
      if (its[i]) c.forceTrigger(i + 1, 1);
    }
    // ② 槽 2 非空则永久禁用（槽 2 = S.items[1]）
    if (its[1]) c.disableItem(2);
  }

  function runKebab(c) {
    // if (choose(0,1) == 1) → 最右非空槽 ForceTrigger(WhatSlot,1)
    if (c.roll(2) !== 1) return;
    var idx = c.rightmost();
    if (idx >= 0) c.forceTrigger(idx + 1, 1);
  }

  function runRayGun(c) {
    // choose(0,0,0,0,0,0,1,1,1,1) == 1 → 40%，槽 3 空转也照发
    if (c.roll(10) >= 6) c.forceTrigger(3, 1);
  }

  function runSpeedy(c) {
    // obj_DrawHUD.RoundTime <= 90（帧）→ 槽 1/2/3 各一次，不判空
    if (c.counters().RoundTime <= 90) {
      c.forceTrigger(1, 1);
      c.forceTrigger(2, 1);
      c.forceTrigger(3, 1);
    }
  }

  function runCheesy(c) {
    // 3Second：所有非空槽各一次
    var its = c.items();
    for (var i = 0; i < its.length; i++) {
      if (its[i]) c.forceTrigger(i + 1, 1);
    }
  }

  function runWaffle(c) {
    // FirstPop：硬编码 1/3/5/7 四槽，不判空
    c.forceTrigger(1, 1);
    c.forceTrigger(3, 1);
    c.forceTrigger(5, 1);
    c.forceTrigger(7, 1);
  }

  function runChaotic(c) {
    // 1Second：若 obj_ItemParent 实例数 > 0 → irandom(n-1) 选一个实例 → ForceTrigger(WhatSlot,1)
    var its = c.items();
    var n = c.countItems();
    if (n <= 0) return;
    var pick = c.roll(n);          // irandom(n-1) ∈ [0,n-1]
    var k = 0;
    for (var i = 0; i < its.length; i++) {
      if (!its[i]) continue;
      if (k === pick) { c.forceTrigger(i + 1, 1); return; }
      k += 1;
    }
  }

  function runZombie(c) {
    // NubbyDies：EvType=="FirstPop" 或 EvTypeAlt=="FirstPop" 的每个道具各一次
    var its = c.items();
    for (var i = 0; i < its.length; i++) {
      var it = its[i];
      if (!it) continue;
      if (it.trig === FIRST_POP || c.altTrigOf(it) === FIRST_POP) c.forceTrigger(i + 1, 1);
    }
  }

  /** id 10 The Springy Perk —— gml_Object_obj_Perk_Springy_Alarm_0.gml:1-6
   *  :1  if (DisablePerk == false && global.GameMode == 1)
   *  :3  scr_ForceTrigger(5, 1)   —— 槽号 5（1 起）强制触发 1 次
   *  :4  scr_FX_PerkFire()        —— 宿主 firePerk 末尾统一调（本模块不管）
   *  触发概率不在这里：宿主 scr_GameEv:191-200 在 case "NubbyBounce" 里掷 irandom_range(1,20)==2。 */
  function runSpringy(c) {
    c.forceTrigger(5, 1);
  }

  function runTrophy(c) {
    // PassGoalOnce：槽 3 ×3 次（宿主队列按 3 帧间隔排）
    c.forceTrigger(3, 3);
  }

  function runCubey(c) {
    // FirstPop：实例数（含禁用）<= 4 → 槽 4 ×4 次
    if (c.countItems() <= 4) c.forceTrigger(4, 4);
  }

  function runTornado(c) {
    // FirstPop：JumbleCountRound > 0 → 最左非空槽 ForceTrigger(slot, JumbleCountRound*2)
    var times = (c.counters().JumbleCountRound || 0) * 2;
    if (times <= 0) return;
    var idx = c.leftmost();
    if (idx >= 0) c.forceTrigger(idx + 1, times);
  }

  function runBuckshot(c) {
    // FirstPop：Initial_HighPegNum != -1 且 Initial_FirstPegNum == Initial_HighPegNum
    var ct = c.counters();
    if (ct.Initial_HighPegNum !== -1 && ct.Initial_FirstPegNum === ct.Initial_HighPegNum) {
      c.forceTrigger(1, 2);
      c.forceTrigger(2, 2);
    }
  }

  /* ==========================================================================================
   * A 段（P1.2）新增 9 个 Perk —— 逐字照 gml_Object_obj_Perk_<Name>_Alarm_0.gml
   * 外层 if (DisablePerk == false && global.GameMode == 1) 由宿主 firePerk 跳过 disabled 承担；
   * GameMode 灰盒 P1 恒为正式局（=1），不额外判断。
   * 末尾 scr_PerkQueue() 由宿主队列承担（与 P1.1 一致），scr_FX_PerkFire() 无宿主通道（见文件末尾）。
   * ========================================================================================== */

  /** id 12 The Mystery Box Perk —— gml_Object_obj_Perk_MysteryBox_Alarm_0.gml:1-152
   *  :4  _SpecifySlot = 1（固定槽 1，不随机）
   *  :5  if (MysteryBoxInstID == -1)   —— 单例：场上已有盒子就只复触发
   *  :7    if (ItemInst[1] == -1)      —— 槽 1 必须空
   *  :10-14 do { 随机取 MystBoxPool 一项 } until (InItemPool[该项] != 0)
   *  :17-22 建临时道具：WhatSlot=1、Item[1]=目标、ItemInst[1]=新实例、ItemTemporary=true、
   *         MysteryBoxInstID=新实例
   *  :28-136 if (!position_meeting(x, y, obj_ItemChargeBar) && DisableItem == false)
   *         按 EvType 建 obj_ItemChargeBar（9 档，ChargeTime = 秒×60）
   *  :138-140 _MadeNew=true；au_ItemSpawn；scr_Part_Fireworks(scr_PartAmt(25))
   *  :143-146 if (_MadeNew) scr_ForceTrigger(1, 3)
   *  :148-151 else if (instance_exists(MysteryBoxInstID)) scr_ForceTrigger(该实例.WhatSlot, 3)
   *          ★ 注意：instID != -1 但实例已销毁时，什么都不做（不是重建）
   *  :152 scr_FX_PerkFire() —— 无条件，在 if 之外
   */
  function runMysteryBox(c) {
    var mb = c.mysteryBox();
    if (!mb.inst) {                                           // :5
      if (!c.slotItem(MYSTBOX_SPEC_SLOT)) {                   // :7
        var defId = c.rollMysteryBoxItem();                   // :10-14
        if (defId != null) {
          var it = c.createTemporaryItem(defId, MYSTBOX_SPEC_SLOT);   // :17-22
          if (it) {
            // :28 槽位坐标上已有 obj_ItemChargeBar → 不重复建
            if (!c.chargeBarAt(MYSTBOX_SPEC_SLOT) && !it.disabled) {
              var sec = TICK_SEC[it.trig];
              if (sec !== undefined) c.makeChargeBar(it, sec);        // :32-133
            }
            c.forceTrigger(MYSTBOX_SPEC_SLOT, 3);                     // :143-146（_MadeNew）
          }
        }
      }
    } else if (c.tempAlive(mb.inst)) {                        // :148 instance_exists
      c.forceTrigger(mb.inst.slot + 1, 3);                    // :150
    }
  }

  /** id 14 The Penny Perk —— gml_Object_obj_Perk_Penny_Alarm_0.gml:3-7
   *  :3 _Triggers = global.Money div 7
   *  :5 if (_Triggers > 0) scr_ForceTrigger(4, _Triggers)
   *  ★ 整除：余数丢弃（金钱 6 → 不触发）
   */
  function runPenny(c) {
    var n = gmlDiv(c.money(), 7);
    if (n > 0) c.forceTrigger(4, n);
  }

  /** id 17 The Charity Perk —— gml_Object_obj_Perk_Charity_Alarm_0.gml:4-22
   *  :4  if (obj_LvlMGMT.PotentialNum >= global.Goal * 2)
   *  :6-11 每个非空槽 scr_ForceTrigger(i, 1)
   *  :13-17 _AmtToSubtract = PotentialNum * 0.25
   *         clamp(_AmtToSubtract, 1, 1e108)
   *         _AmtToSubtract *= -1
   *         scr_AddNumber(_AmtToSubtract, MyPerkID, -1)
   *  :22 scr_FX_PerkFire() 在 if 之外（无条件；无宿主通道，未接）
   */
  function runCharity(c) {
    var pot = c.potential();
    if (pot < c.goal() * 2) return;                           // :4
    var its = c.items();
    for (var i = 0; i < SLOT_TOTAL; i++) {
      if (its[i]) c.forceTrigger(i + 1, 1);                   // :8
    }
    var amt = pot * 0.25;                                     // :13
    amt = amt < 1 ? 1 : (amt > 1e108 ? 1e108 : amt);          // :14 clamp(1, 1e108)
    amt = -amt;                                               // :16
    // 灰盒 addNumber 内部用 Math.round；GML round 在 .5 处取偶，故先按 GML 口径取整再交宿主，
    // 否则 -x.5 会差 1 分。
    c.addNumber(gmlRound(amt));                               // :17
  }

  /** id 18 The Candle Perk —— gml_Object_obj_Perk_Candle_Alarm_0.gml:3-7
   *  :3 if (obj_LvlMGMT.PotentialNum >= global.Goal)
   *  :5 scr_ForceTrigger(5, 2)
   */
  function runCandle(c) {
    if (c.potential() >= c.goal()) c.forceTrigger(5, 2);
  }

  /** id 24 The Void Perk —— gml_Object_obj_Perk_Void_Alarm_0.gml:4-14
   *  :4-10 数 ItemInst[i] == -1（i = 1..7）→ _EmptyTtl = 空槽数 * 2
   *  :12-14 if (_EmptyTtl > 0) scr_ForceTrigger(7, _EmptyTtl)
   */
  function runVoid(c) {
    var empty = SLOT_TOTAL - c.countItems();
    var n = empty * 2;
    if (n > 0) c.forceTrigger(7, n);
  }

  /** id 25 The Enlightened Perk —— gml_Object_obj_Perk_Enlightened_Alarm_0.gml:3-6
   *  :3 if (ItemInst[3] 存在 && ItemInst[3] != -1)
   *  :5 _Amt = ds_list_size(obj_PerkMGMT.PerkInst)  → scr_ForceTrigger(3, _Amt)
   *  ★ 数的是「Perk 实例总数」（含自身、含禁用实例），不是不同 ID 数。
   */
  function runEnlightened(c) {
    if (!c.slotItem(3)) return;
    c.forceTrigger(3, c.perkCount());
  }

  /** id 27 The Warlock Perk —— gml_Object_obj_Perk_Warlock_Alarm_0.gml:5-28
   *  遍历 instance_find(obj_ItemParent, i)，若 EvType == "NubbyDies"
   *  或 EvTypeAlt == "NubbyDies" → scr_ForceTrigger(该实例.WhatSlot, 1)
   *  ★ EvTypeAlt 用 ALT_NUBBYDIES 回退表（data.js 的 mutantTrig 全为 null）。
   */
  function runWarlock(c) {
    var its = c.items();
    for (var i = 0; i < SLOT_TOTAL; i++) {
      var it = its[i];
      if (!it) continue;
      if (it.trig === NUBBY_DIES || c.altTrigOf(it) === NUBBY_DIES) c.forceTrigger(i + 1, 1);
    }
  }

  /** id 28 The Gourmet Perk —— gml_Object_obj_Perk_Gourmet_Alarm_0.gml:3-6
   *  :3 _Amt = obj_LvlMGMT.CounterFoodsEaten div 10
   *  :5 if (_Amt > 0) scr_ForceTrigger(7, _Amt)
   *  CounterFoodsEaten 原版唯一增量点 obj_FakeFoodItem_Destroy_0.gml:1（每次食物图标销毁 +1），
   *  初值 obj_LvlMGMT_Create_0.gml:66 = 0，且**全局累计不清零**。
   *  灰盒没有该计数器 —— 本模块在帧 tap 里用 S.fakeFood 的销毁检测适配（见文件末尾宿主缺口 f）。
   */
  function runGourmet(c) {
    var n = gmlDiv(c.foodEaten(), 10);
    if (n > 0) c.forceTrigger(7, n);
  }

  /** id 29 The Lunar Perk —— gml_Object_obj_Perk_Lunar_Alarm_0.gml:3-6
   *  :3 _Amt = global.CurrentRnd div 7
   *  :5 if (_Amt > 0) scr_ForceTrigger(6, _Amt)
   */
  function runLunar(c) {
    var n = gmlDiv(c.currentRnd(), 7);
    if (n > 0) c.forceTrigger(6, n);
  }

  /* ==========================================================================================
   * B 段（P1.3）新增 6 个 Perk —— 逐字照 gml_Object_obj_Perk_<Name>_Alarm_0.gml
   * 外层 if (DisablePerk == false && global.GameMode == 1) 由宿主 firePerk 跳过 disabled 承担；
   * trig 派发由本模块帧 tap 自建（见文件头缺口 h/i），handler 内部不再判 trig。
   * 各 Perk 末尾的 scr_FX_PerkFire() / scr_PerkQueue() 无宿主通道（缺口 j），未接。
   * ========================================================================================== */

  /** id 5 The Battery Perk —— gml_Object_obj_Perk_Battery_Alarm_0.gml:1-6
   *  :3 固定 scr_ForceTrigger(4, 1)；目标槽空由 scr_ForceTrigger 内部拦（不入队）。
   *  trig "S5Trigger10"：scr_TrackFire.gml:116-142 case 5 —— 槽 5 每触发 10 次派发一次。
   */
  function runBattery(c) {
    c.forceTrigger(4, 1);                                   // :3
  }

  /** id 15 The Meaty Perk —— gml_Object_obj_Perk_Meaty_Alarm_0.gml:1-8
   *  :3-5 槽 5/6/7 各 scr_ForceTrigger(slot, 2)
   */
  function runMeaty(c) {
    c.forceTrigger(5, 2);                                   // :3
    c.forceTrigger(6, 2);                                   // :4
    c.forceTrigger(7, 2);                                   // :5
  }

  /** id 20 The Drainer Perk —— gml_Object_obj_Perk_Drainer_Alarm_0.gml:1-22
   *  :3-11 从槽 1 起找最左非空实例（_LeftMost）；:12 无道具则整段跳过
   *  :14 scr_ForceTrigger(_LeftMost.WhatSlot, 1)
   *  :15-18 _Amt = PotentialNum * 0.03 → clamp(1, 1e99) → ×(-1) → scr_AddNumber(_Amt, id, -1)
   *  ★ 顺序：先 ForceTrigger 再扣分（同一帧内）。
   */
  function runDrainer(c) {
    var idx = c.leftmost();                                 // :3-11（1-based 循环，槽 1 起）
    if (idx < 0) return;                                    // :12
    c.forceTrigger(idx + 1, 1);                             // :14
    var amt = c.potential() * 0.03;                         // :15
    amt = amt < 1 ? 1 : (amt > 1e99 ? 1e99 : amt);          // :16 clamp(1, 1e99)
    amt = -amt;                                             // :17
    // 与 Perk17 Charity 同口径：灰盒 addNumber 内部 Math.round，GML round 在 .5 处取偶，
    // 故先按 GML 口径取整再交宿主（-x.5 时两者差 1 分）。
    c.addNumber(gmlRound(amt));                             // :18
  }

  /** id 21 The House'O'Cards Perk —— gml_Object_obj_Perk_CardTower_Alarm_0.gml:1-87
   *  :3 _TriggeredOnce = 0（在循环**外**，一旦为 true 后续道具都不再查 EvTypeAlt）
   *  :8-46 按 ItemInst[i].EvType 匹配 9 个字面量 → scr_ForceTrigger(i, 1); _TriggeredOnce = true
   *  :47-82 若 _TriggeredOnce == false 且 obj_SV4Manager 存在 → 按 EvTypeAlt 再匹配同一 9 个
   *         ★ alt 命中**不置** _TriggeredOnce（原版怪癖，逐字复刻：多个 alt 命中都会触发）
   *  :49 instance_exists(obj_SV4Manager) 的灰盒等价：SVID == 4。
   *     依据 obj_GONewGameBtn_Step_0.gml:88-105 —— 开局按 SVID 的 case 建 obj_SVNManager，
   *     只有 case 4 建 obj_SV4Manager，之后不再变 ⇒ svId === 4 等价。
   */
  function runCardTower(c) {
    var its = c.items();
    var triggeredOnce = false;                              // :3
    var sv4 = (c.svId() === 4);                             // :49
    for (var i = 0; i < SLOT_TOTAL; i++) {
      var it = its[i];
      if (!it) continue;
      if (CARD_POPPED[it.trig]) {                           // :8-46
        c.forceTrigger(i + 1, 1);
        triggeredOnce = true;                               // :12
      }
      if (!triggeredOnce && sv4) {                          // :47-50
        if (CARD_POPPED[c.altTrigOf(it)]) c.forceTrigger(i + 1, 1);   // :51-80
      }
    }
  }

  /** id 22 The Eggy Perk —— gml_Object_obj_Perk_Eggy_Alarm_0.gml:1-15
   *  :7 if (obj_ItemMGMT.GeneralEffect[ItemInst[i].MyItemID] == "summoner")
   *  :9 scr_ForceTrigger(i, 1)
   *  ★ MyItemID 是**基础 id**（升级后仍是基础 id），灰盒 it.defId 保留基础 id（items_core
   *    makeFn 约定，S_ 形态记在 upDefId）⇒ 用 it.defId 查 data.js 的 eff 字段。
   */
  function runEggy(c) {
    var its = c.items();
    for (var i = 0; i < SLOT_TOTAL; i++) {
      var it = its[i];
      if (!it) continue;
      var d = c.itemDef(it.defId);                          // :7
      if (d && d.eff === SUMMONER) c.forceTrigger(i + 1, 1); // :9
    }
  }

  /** id 26 The Archaic Perk —— gml_Object_obj_Perk_Archaic_Alarm_0.gml:1-32
   *  :5 if (instance_number(obj_ItemParent) > 0) 才收集（无道具则跳过收集）
   *  :9-16 遍历非空槽，ItemLevel == 0 的收进 _ValidItems
   *  :19-28 列表非空时逐个 scr_ForceTrigger(WhatSlot, 1)
   *  ★ ItemLevel：原版实例变量，基础道具 0 / 升级（S_）道具 1。灰盒 items_core 的 itemLevel
   *    字段同义；宿主 installItemAt 建的实例没有该字段（undefined）—— 按基础态 0 处理，
   *    用 (itemLevel | 0) === 0 同时对两种来源成立。
   */
  function runArchaic(c) {
    if (c.countItems() <= 0) return;                        // :5
    var its = c.items(), valid = [];
    for (var i = 0; i < SLOT_TOTAL; i++) {
      var it = its[i];
      if (!it) continue;
      if ((it.itemLevel | 0) === 0) valid.push(i + 1);      // :12
    }
    for (var k = 0; k < valid.length; k++) c.forceTrigger(valid[k], 1);   // :25
  }

  var DEFS = [
    {
      id: 1, name: "The Snakey Perk", obj: "obj_Perk_SnakeEyes", trig: "S2Trigger1",
      tier: 1, inPool: true, run: runSnakeEyes,
      effect: "对所有非空槽 ForceTrigger(i,1)；若槽 2 非空则永久禁用槽 2",
      edge: "槽 2 空则只触发不禁用；禁用永久（scr_EnableItem 全库零调用）",
      source: "gml_Object_obj_Perk_SnakeEyes_Alarm_0.gml"
    },
    {
      id: 2, name: "The Kebab Perk", obj: "obj_Perk_Kebab", trig: "NubbyDies",
      tier: 0, inPool: false, run: runKebab,
      effect: "choose(0,1)==1（50%）→ 最右非空槽 ForceTrigger(slot,1)",
      edge: "不在池：商店/赠礼抽不到，只能 Shish Kebab(45)/Donut(19) 复制获得，验收需注入",
      source: "gml_Object_obj_Perk_Kebab_Alarm_0.gml"
    },
    {
      id: 3, name: "The Ray-Gun Perk", obj: "obj_Perk_RayGun", trig: "PegFullPop",
      tier: 0, inPool: true, run: runRayGun,
      effect: "choose(0×6,1×4)==1（40%）→ 槽 3 ForceTrigger(3,1)",
      edge: "槽 3 空则空转（事件照消耗）",
      source: "gml_Object_obj_Perk_RayGun_Alarm_0.gml"
    },
    {
      id: 4, name: "The Speedy Perk", obj: "obj_Perk_Speedy", trig: "NubbyDies",
      tier: 0, inPool: true, run: runSpeedy,
      effect: "RoundTime <= 90（1.5s@60fps）→ 槽 1/2/3 各 ForceTrigger(i,1)",
      edge: "三个槽都发，不判空",
      source: "gml_Object_obj_Perk_Speedy_Alarm_0.gml"
    },
    {
      id: 6, name: "The Cheesy Perk", obj: "obj_Perk_Cheesy", trig: "3Second",
      tier: 0, inPool: true, run: runCheesy,
      effect: "所有非空槽 ForceTrigger(i,1)",
      edge: "时间事件；宿主未派发 3Second，由模块帧 tap 适配",
      source: "gml_Object_obj_Perk_Cheesy_Alarm_0.gml"
    },
    {
      id: 7, name: "The Waffle Perk", obj: "obj_Perk_Waffle", trig: "FirstPop",
      tier: 0, inPool: true, run: runWaffle,
      effect: "槽 1/3/5/7 各 ForceTrigger(i,1)",
      edge: "硬编码 4 槽，不判空",
      source: "gml_Object_obj_Perk_Waffle_Alarm_0.gml"
    },
    {
      id: 8, name: "The Chaotic Perk", obj: "obj_Perk_Chaotic", trig: "1Second",
      tier: 0, inPool: true, run: runChaotic,
      effect: "随机取 1 个道具实例 → ForceTrigger(其 WhatSlot,1)",
      edge: "用实例数随机（不是槽数）；含禁用道具；空槽无实例",
      source: "gml_Object_obj_Perk_Chaotic_Alarm_0.gml"
    },
    {
      id: 9, name: "The Zombie Perk", obj: "obj_Perk_Zombie", trig: "NubbyDies",
      tier: 0, inPool: true, run: runZombie,
      effect: "所有 EvType==FirstPop 或 EvTypeAlt==FirstPop 的道具各 ForceTrigger(i,1)",
      edge: "双重匹配；EvTypeAlt 用 ALT_FIRSTPOP 回退表（data.js 丢字段）",
      source: "gml_Object_obj_Perk_Zombie_Alarm_0.gml"
    },
    {
      id: 10, name: "The Springy Perk", obj: "obj_Perk_Springy", trig: "NubbyBounceOdds5",
      tier: 0, inPool: true, run: runSpringy,
      effect: "scr_ForceTrigger(5, 1)：第 5 槽道具强制触发一次（槽号 1 起）",
      edge: "5% 是触发概率（宿主 scr_GameEv:191-200 在 NubbyBounce 里掷 1..20==2）；" +
            "scr_ForceTrigger 第 1 参是槽号（1 起，obj_ItemMGMT.ItemInst[arg0] 直取下标），第 2 参是次数（for i<arg1 循环）",
      source: "gml_Object_obj_Perk_Springy_Alarm_0.gml:1-6 / obj_PerkMGMT_Create_0.gml:46 / scr_GameEv.gml:191-200 / scr_ForceTrigger.gml:1-57"
    },
    {
      id: 13, name: "The Trophy Perk", obj: "obj_Perk_Trophy", trig: "PassGoalOnce",
      tier: 1, inPool: true, run: runTrophy,
      effect: "槽 3 ForceTrigger(3,3)",
      edge: "3 条队列记录，宿主按 3 帧间隔执行",
      source: "gml_Object_obj_Perk_Trophy_Alarm_0.gml"
    },
    {
      id: 16, name: "The Cubey Perk", obj: "obj_Perk_Cubey", trig: "FirstPop",
      tier: 1, inPool: true, run: runCubey,
      effect: "instance_number(obj_ItemParent) <= 4 → 槽 4 ForceTrigger(4,4)",
      edge: "判定是实例数（含禁用道具），不是空格数",
      source: "gml_Object_obj_Perk_Cubey_Alarm_0.gml"
    },
    {
      id: 19, name: "The Tornado Perk", obj: "obj_Perk_Tornado", trig: "FirstPop",
      tier: 1, inPool: true, run: runTornado,
      effect: "JumbleCountRound > 0 → 最左非空槽 ForceTrigger(slot, JumbleCountRound*2)",
      edge: "未抖动完全不触发（desc 的 x times 无基础值）",
      source: "gml_Object_obj_Perk_Tornado_Alarm_0.gml"
    },
    {
      id: 23, name: "The Buckshot Perk", obj: "obj_Perk_Buckshot", trig: "FirstPop",
      tier: 0, inPool: true, run: runBuckshot,
      effect: "Initial_HighPegNum != -1 且 Initial_FirstPegNum == Initial_HighPegNum → 槽 1 ×2 + 槽 2 ×2",
      edge: "要求本回合第一个 pop 的钉就是最高钉；否则完全不触发",
      source: "gml_Object_obj_Perk_Buckshot_Alarm_0.gml"
    },

    /* ------------------------------------------------------------------------------------------
     * A 段（P1.2）：9 个。tier 取自 obj_PerkMGMT_Create_0.gml:36-68 的 scr_Init_Perk 第 4 参；
     * data.js 的 rarity 字段不是 tier（这 9 个 rarity 全为 0），故在此手写。
     * ---------------------------------------------------------------------------------------- */
    {
      id: 12, name: "The Mystery Box Perk", obj: "obj_Perk_MysteryBox", trig: "NubbyLaunchPerk",
      tier: 0, inPool: true, run: runMysteryBox,
      effect: "槽 1 空且场上无盒子 → 从 MystBoxPool(31 条) 抽一个 InItemPool!=0 的道具装入槽 1（临时，ItemTemporary），按 EvType 建充能条，再 ForceTrigger(1,3)；已有盒子 → ForceTrigger(盒子槽,3)",
      edge: "盒子单例（MysteryBoxInstID）；槽 1 被占则不建也不触发；盒子实例已销毁但 ID 未清时什么都不做；临时道具在回合开始被清（scr_PrepareRound:190-196）",
      source: "gml_Object_obj_Perk_MysteryBox_Alarm_0.gml:1-152"
    },
    {
      id: 14, name: "The Penny Perk", obj: "obj_Perk_Penny", trig: "FirstPop",
      tier: 2, inPool: true, run: runPenny,
      effect: "global.Money div 7 → 槽 4 ForceTrigger(4,n)",
      edge: "整除，余数丢弃；金钱 <7 完全不触发",
      source: "gml_Object_obj_Perk_Penny_Alarm_0.gml:3-7"
    },
    {
      id: 17, name: "The Charity Perk", obj: "obj_Perk_Charity", trig: "NubbyDies",
      tier: 1, inPool: true, run: runCharity,
      effect: "PotentialNum >= Goal*2 时：所有非空槽各 ForceTrigger(i,1)，然后扣 PotentialNum*0.25（clamp 1..1e108，取负）",
      edge: "扣分用 GML round（.5 取偶）先取整；PotentialNum 不足时宿主 clamp 到 0",
      source: "gml_Object_obj_Perk_Charity_Alarm_0.gml:4-22"
    },
    {
      id: 18, name: "The Candle Perk", obj: "obj_Perk_Candle", trig: "NubbyDies",
      tier: 0, inPool: true, run: runCandle,
      effect: "PotentialNum >= Goal → 槽 5 ForceTrigger(5,2)",
      edge: "阈值是 >=（不是 >）",
      source: "gml_Object_obj_Perk_Candle_Alarm_0.gml:3-7"
    },
    {
      id: 24, name: "The Void Perk", obj: "obj_Perk_Void", trig: "NubbyDies",
      tier: 0, inPool: true, run: runVoid,
      effect: "空槽数 × 2 → 槽 7 ForceTrigger(7, n)",
      edge: "7 格全满则不触发",
      source: "gml_Object_obj_Perk_Void_Alarm_0.gml:4-14"
    },
    {
      id: 25, name: "The Enlightened Perk", obj: "obj_Perk_Enlightened", trig: "FirstPop",
      tier: 2, inPool: true, run: runEnlightened,
      effect: "槽 3 非空时，按 Perk 实例总数 n → 槽 3 ForceTrigger(3,n)",
      edge: "槽 3 空则完全不触发；n 含自身与禁用实例",
      source: "gml_Object_obj_Perk_Enlightened_Alarm_0.gml:3-6"
    },
    {
      id: 27, name: "The Warlock Perk", obj: "obj_Perk_Warlock", trig: "NubbyDies",
      tier: 0, inPool: true, run: runWarlock,
      effect: "所有 EvType==NubbyDies 或 EvTypeAlt==NubbyDies 的道具各 ForceTrigger(i,1)",
      edge: "双重匹配；EvTypeAlt 用 ALT_NUBBYDIES 回退表（data.js 丢字段）",
      source: "gml_Object_obj_Perk_Warlock_Alarm_0.gml:5-28"
    },
    {
      id: 28, name: "The Gourmet Perk", obj: "obj_Perk_Gourmet", trig: "FirstPop",
      tier: 0, inPool: true, run: runGourmet,
      effect: "CounterFoodsEaten div 10 → 槽 7 ForceTrigger(7,n)",
      edge: "累计不清零；灰盒无该计数器，用 S.fakeFood 销毁检测适配（推导）",
      source: "gml_Object_obj_Perk_Gourmet_Alarm_0.gml:3-6"
    },
    {
      id: 29, name: "The Lunar Perk", obj: "obj_Perk_Lunar", trig: "NubbyDies",
      tier: 0, inPool: true, run: runLunar,
      effect: "global.CurrentRnd div 7 → 槽 6 ForceTrigger(6,n)",
      edge: "回合 1..6 不触发；整除",
      source: "gml_Object_obj_Perk_Lunar_Alarm_0.gml:3-6"
    },
    {
      id: 5, name: "The Battery Perk", obj: "obj_Perk_Battery", trig: "S5Trigger10",
      tier: 2, inPool: true, run: runBattery,
      effect: "槽 4 ForceTrigger(4,1)（固定槽，不判空）",
      edge: "trig 由帧 tap 自建：槽 5 道具每触发 10 次派发一次；宿主不派发 S5Trigger10",
      source: "gml_Object_obj_Perk_Battery_Alarm_0.gml:1-6 + scr_TrackFire.gml:116-142"
    },
    {
      id: 15, name: "The Meaty Perk", obj: "obj_Perk_Meaty", trig: "30Popped",
      tier: 1, inPool: true, run: runMeaty,
      effect: "槽 5/6/7 各 ForceTrigger(slot,2)",
      edge: "trig 由帧 tap 自建：回合累计每 30 个钉子；宿主 Popped 是「本发第 k 个」语义，已隔离",
      source: "gml_Object_obj_Perk_Meaty_Alarm_0.gml:1-8 + scr_PopPeg.gml:87-146"
    },
    {
      id: 20, name: "The Drainer Perk", obj: "obj_Perk_Drainer", trig: "10Popped",
      tier: 0, inPool: true, run: runDrainer,
      effect: "最左非空槽 ForceTrigger(slot,1)，然后扣 PotentialNum*0.03（clamp 1..1e99 取负）",
      edge: "无道具整段跳过；先 ForceTrigger 再扣分；trig 由帧 tap 自建（回合累计每 10 个钉子）",
      source: "gml_Object_obj_Perk_Drainer_Alarm_0.gml:1-22 + scr_PopPeg.gml:87-146"
    },
    {
      id: 21, name: "The House'O'Cards Perk", obj: "obj_Perk_CardTower", trig: "15Popped",
      tier: 0, inPool: true, run: runCardTower,
      effect: "EvType 命中 9 个 Popped 字面量的道具各 ForceTrigger(i,1)；首个命中后不再查 alt",
      edge: "_TriggeredOnce 一旦为真永不清零；EvTypeAlt 命中不置真；alt 分支需 svId==4（obj_SV4Manager）",
      source: "gml_Object_obj_Perk_CardTower_Alarm_0.gml:1-87 + obj_GONewGameBtn_Step_0.gml:102-105"
    },
    {
      id: 22, name: "The Eggy Perk", obj: "obj_Perk_Eggy", trig: "20Popped",
      tier: 0, inPool: true, run: runEggy,
      effect: "GeneralEffect[MyItemID]==\"summoner\" 的道具各 ForceTrigger(i,1)",
      edge: "MyItemID 是基础 id（升级后不变）；trig 由帧 tap 自建（回合累计每 20 个钉子）",
      source: "gml_Object_obj_Perk_Eggy_Alarm_0.gml:1-15"
    },
    {
      id: 26, name: "The Archaic Perk", obj: "obj_Perk_Archaic", trig: "1andHalfSecond",
      tier: 0, inPool: true, run: runArchaic,
      effect: "ItemLevel==0（未升级）的道具各 ForceTrigger(WhatSlot,1)",
      edge: "无道具则不触发；trig 由帧 tap 自建（ballFrames % 90，仅球在场累计）",
      source: "gml_Object_obj_Perk_Archaic_Alarm_0.gml:1-32 + obj_LvlMGMT_Alarm_5.gml:19-23"
    }
  ];

  var DEF_BY_ID = {};
  for (var _d = 0; _d < DEFS.length; _d++) DEF_BY_ID[DEFS[_d].id] = DEFS[_d];

  /* ------------------------------------------------------------------------------------------
   * 帧 tap（宿主缺口 a 的适配）
   * ---------------------------------------------------------------------------------------- */
  function createClock(host, api) {
    var diag = api._diag;
    var tap = null;
    var opts = { periodic: true };

    function baseline() {
      var s = host.state;
      var its = (s && s.items) || [];
      tap.seen = new WeakMap();          // 按实例对象身份记 rndFireNum，换局/复用下标不会串
      for (var i = 0; i < its.length; i++) {
        if (its[i]) tap.seen.set(its[i], its[i].rndFireNum || 0);
      }
    }

    /** B 段：回合累计量归零（原版 scr_PrepareRound.gml:7-16 清 PegsN、:38-44 清 SlotActvCount[1..7]）。
     *  lastPegsHit / lastSlot5 取当前值作 baseline —— 清零前后不把旧增量算进新回合。 */
    function resetRoundGauges() {
      tap.pegsN = {};
      for (var t = 0; t < PEG_TIERS.length; t++) tap.pegsN[PEG_TIERS[t]] = 0;
      tap.slot5 = 0;
      tap.lastPegsHit = ((host.counters && host.counters.PegsHit) | 0) || 0;
      var its = (host.state && host.state.items) || [];
      var it5 = its[4] || null;
      tap.lastSlot5 = it5 ? (it5.rndFireNum || 0) : 0;
    }

    function onFrame(prev, next) {
      var s = host.state;
      if (!s || !tap) return;

      // 0a) B 段：把 6 个帧类 Perk 的实例 trig 同步为内部名（新赠礼/购买的实例也在下一帧补齐）。
      //     幂等；宿主 gameEv 从此不可能命中它们（见文件头缺口 h）。
      if (typeof api.syncFrameTrigs === "function") {
        try { api.syncFrameTrigs(); }
        catch (e) { diag.errors.push("sync-trig:" + (e && e.message)); }
      }

      if (next !== prev + 1) {          // startGame/resetRun 把 frame 归零：整段重置
        tap.ballFrames = 0;
        tap.pending.length = 0;
        tap.foodEaten = 0;              // 新局 CounterFoodsEaten 归零（obj_LvlMGMT_Create_0.gml:66）
        // 新局 S.fakeFood 必为空（index.html:1041）。这里直接写 null 而不是读当前值：
        // resetRun 里 frame 归零与 fakeFood 清空无固定顺序，若此刻还读到旧图标会造成误计。
        tap.lastFood = null;
        tap.lastRound = (s.counters && s.counters.CurrentRnd) | 0;
        resetRoundGauges();
        if (typeof api.resetTemporary === "function") {
          try { api.resetTemporary(); }
          catch (e) { diag.errors.push("temp-reset:" + (e && e.message)); }
        }
        baseline();
        return;
      }

      // 0) 回合切换 → 销毁 ItemTemporary + MysteryBoxInstID = -1
      //    原版在 scr_PrepareRound:190-196 / :49，宿主没有回合开始钩子，由本 tap 补作。
      var rndNow = (s.counters && s.counters.CurrentRnd) | 0;
      if (rndNow !== tap.lastRound) {
        tap.lastRound = rndNow;
        resetRoundGauges();             // B 段：PegsN / SlotActvCount[5] 每回合归零
        if (typeof api.resetTemporary === "function") {
          try { api.resetTemporary(); }
          catch (e) { diag.errors.push("temp-reset:" + (e && e.message)); }
        }
      }
      // 0b) CounterFoodsEaten 适配 —— obj_FakeFoodItem_Destroy_0.gml:1「图标销毁即 +1」。
      //     宿主 S.fakeFood 是单实例动画，销毁 = 置 null 或换成新对象。
      var curFood = s.fakeFood || null;
      if (tap.lastFood && tap.lastFood !== curFood) tap.foodEaten += 1;
      tap.lastFood = curFood;

      // 1) 上一帧登记的时间事件在此帧派发（对齐原版 alarm「下一帧」语义）
      if (opts.periodic && tap.pending.length) {
        var due = tap.pending.splice(0);
        for (var i = 0; i < due.length; i++) api.raisePerkEvent(due[i]);
      }

      // 2) S2Trigger1：槽 2 道具效果在上一帧执行了 n 次（等价 scr_TrackFire）
      if (!api._externalTrack) {
        var delta = 0;
        var its = s.items || [];
        for (var k = 0; k < its.length; k++) {
          var it = its[k];
          if (!it) continue;
          var n = it.rndFireNum || 0;
          var last = tap.seen.has(it) ? tap.seen.get(it) : 0;
          if (n > last && k === 1) delta += (n - last);
          tap.seen.set(it, n);
        }
        for (var d = 0; d < delta; d++) api.raisePerkEvent("S2Trigger1");
      }

      // 2b) B 段：10/15/20/30Popped（scr_PopPeg.gml:87-146 与 :258-317 两处同构）
      //     宿主 PegsHit 整局累计（index.html:869 唯一增量点），这里按帧增量累加、
      //     回合切换时归零，等价 PegsN「每次 pop +1，达 N 派发并归零」。
      var ctNow = ((host.counters && host.counters.PegsHit) | 0) || 0;
      var hitDelta = ctNow - tap.lastPegsHit;
      if (hitDelta < 0) hitDelta = ctNow;      // 防御：计数器被外部清零 → 视作清零后重新计数
      tap.lastPegsHit = ctNow;
      if (opts.periodic && hitDelta > 0 && !s.forceEndRound) {
        for (var t = 0; t < PEG_TIERS.length; t++) {
          var tier = PEG_TIERS[t];
          var acc = tap.pegsN[tier] + hitDelta;
          while (acc >= tier) {
            acc -= tier;
            tap.pending.push(FRAME_PREFIX + tier + "Popped");
          }
          tap.pegsN[tier] = acc;
        }
      }

      // 2c) B 段：S5Trigger10 —— 槽 5 每触发 10 次派发（scr_TrackFire.gml:116-142 case 5）
      //     宿主 fireItem 不派发任何 gameEv，只能比较槽 5 的 it.rndFireNum 增量（同 S2Trigger1 手法）。
      if (opts.periodic && !api._externalTrack) {
        var it5 = (s.items || [])[4] || null;
        var n5 = it5 ? (it5.rndFireNum || 0) : 0;
        var d5 = n5 - tap.lastSlot5;
        if (d5 < 0) d5 = n5;                   // 换实例 / rndFireNum 归零
        tap.lastSlot5 = n5;
        if (d5 > 0 && !s.forceEndRound) {
          tap.slot5 += d5;
          while (tap.slot5 >= 10) {
            tap.slot5 -= 10;
            tap.pending.push(FRAME_PREFIX + "S5Trigger10");
          }
        }
      }

      // 3) 1Second / 3Second / 1andHalfSecond：仅球在场累计；阈值命中登记到下一帧
      //    1andHalfSecond 依据 obj_LvlMGMT_Alarm_5.gml:19-23（alarm 5 每 30 步 +0.5，累计 1.5 派发并归零）
      if (opts.periodic && s.scene === "ball" && !s.forceEndRound) {
        tap.ballFrames += 1;
        if (tap.ballFrames % 60 === 0) tap.pending.push("1Second");
        if (tap.ballFrames % 90 === 0) tap.pending.push(FRAME_PREFIX + "1andHalfSecond");
        if (tap.ballFrames % 180 === 0) tap.pending.push("3Second");
      }
    }

    function install() {
      if (tap) return true;
      var s = host.state;
      if (!s) { diag.clock = "no-state"; return false; }
      var desc = Object.getOwnPropertyDescriptor(s, "frame");
      if (!desc || typeof desc.get === "function") { diag.clock = "external"; return false; }
      tap = {
        value: (typeof desc.value === "number" ? desc.value : 0),
        ballFrames: 0, pending: [], seen: null,
        lastRound: (s.counters && s.counters.CurrentRnd) | 0,
        lastFood: s.fakeFood || null,
        foodEaten: 0,
        // B 段：回合累计量（PegsN / 槽 5 触发计数）与各自的 baseline
        pegsN: null, lastPegsHit: 0, slot5: 0, lastSlot5: 0
      };
      resetRoundGauges();
      baseline();
      try {
        Object.defineProperty(s, "frame", {
          configurable: true, enumerable: true,
          get: function () { return tap.value; },
          set: function (v) {
            var prev = tap.value;
            tap.value = v;
            try { onFrame(prev, v); }
            catch (e) { diag.errors.push("clock:" + (e && e.message)); }
          }
        });
      } catch (e) {
        tap = null;
        diag.clock = "define-failed";
        return false;
      }
      diag.clock = "frame-tap";
      return true;
    }

    function uninstall() {
      var s = host.state;
      if (tap && s) {
        try {
          Object.defineProperty(s, "frame", {
            configurable: true, enumerable: true, writable: true, value: tap.value
          });
        } catch (e) { /* ignore */ }
      }
      tap = null;
      diag.clock = "off";
    }

    return {
      install: install,
      uninstall: uninstall,
      get installed() { return !!tap; },
      get frames() { return tap ? tap.value : 0; },
      get ballFrames() { return tap ? tap.ballFrames : 0; },
      get pending() { return tap ? tap.pending.slice() : []; },
      get foodEaten() { return tap ? tap.foodEaten : 0; },
      /** B 段：回合累计的 Pegs{10,15,20,30}（归零后余数，用于测试/审计） */
      get pegsN() {
        var o = {};
        for (var t = 0; t < PEG_TIERS.length; t++) o[PEG_TIERS[t]] = tap ? tap.pegsN[PEG_TIERS[t]] : 0;
        return o;
      },
      /** B 段：回合内槽 5 已累计的触发次数（mod 10 的余数） */
      get slot5() { return tap ? tap.slot5 : 0; },
      setPeriodic: function (v) { opts.periodic = !!v; },
      isPeriodic: function () { return !!opts.periodic; }
    };
  }

  /* ------------------------------------------------------------------------------------------
   * API
   * ---------------------------------------------------------------------------------------- */
  function createApi(host, env) {
    var diag = {
      forceTriggers: 0, forceRecords: 0, disabled: 0, perkEvents: 0,
      corruptedSkips: 0, clock: "none", errors: [], externalTrack: false,
      tempItems: 0, tempCleared: 0, chargeBars: 0, addNumbers: 0, mysteryRolls: 0,
      mysteryFails: 0
    };
    var depthRef = { n: 0 };
    var corruptedPredicate = null;
    var clock = null;

    function st() { return host.state; }
    function counters() { return host.counters || (st() && st().counters) || {}; }
    function rngNext() { return host.rng.next(); }
    function items() { var s = st(); return (s && s.items) || []; }

    /* ------------------------------------------------------------------------------------------
     * A 段（P1.2）新增的数值 / 道具 / 充能条 / 盒子状态访问器
     * 全部只读宿主既有字段，不新增宿主接口（宿主缺口见文件末尾）。
     * ---------------------------------------------------------------------------------------- */

    /** obj_ItemMGMT.ItemInst[n]（n 为 1..7 的槽号）→ 宿主槽实例；空槽回 null（原版 -1） */
    function slotItem(n) {
      var a = items();
      return a[(n | 0) - 1] || null;
    }

    function money() { var s = st(); return (s && s.money) | 0; }              // global.Money
    function goalAmt() { var s = st(); return (s && s.goal) || 0; }            // global.Goal
    function potential() {                                                    // obj_LvlMGMT.PotentialNum
      var ct = counters(), v = ct.PotentialNum;
      return Math.round(typeof v === "number" ? v : 0);
    }
    function currentRnd() { return (counters().CurrentRnd | 0); }              // global.CurrentRnd
    function svId() { var s = st(); return (s && s.svId) | 0; }                // obj_LvlMGMT.SVID

    /** scr_AddNumber(amt, MyPerkID, -1) 的宿主等价：原语唯一加分入口，src=-1 → ADD_MULT 无此键 → ×1 */
    function addPoints(amt) {
      if (!isFinite(amt) || amt === 0) return 0;
      var h = host;
      if (h && h.prim && typeof h.prim.addNumber === "function") {
        diag.addNumbers += 1;
        return h.prim.addNumber(amt, null, null, -1);
      }
      return 0;
    }

    /** data.js ITEMS 按 id 取定义（宿主 NNF_DATA.ITEMS） */
    function itemDef(id) {
      var data = host.data || (NNF && NNF.data) || null;
      var arr = (data && data.ITEMS) || [];
      for (var i = 0; i < arr.length; i++) if (arr[i].id === id) return arr[i];
      return null;
    }

    /** obj_ItemMGMT.InItemPool[id] != 0 的等价。字段缺失按「在池内」处理（poolInit 情形）。 */
    function itemInPool(id) {
      var d = itemDef(id);
      if (!d) return false;
      return d.inItemPool === undefined ? true : (d.inItemPool !== 0);
    }

    /* MysteryBoxInstID 是 obj_LvlMGMT 的实例字段，宿主没有等价物 ⇒ 模块私有单例引用。
     * 原版存实例 id，灰盒存实例对象引用；存活判定用「槽里还是这个对象」（等价 instance_exists）。 */
    var mbState = { inst: null };

    function tempAlive(it) { return !!(it && items()[it.slot] === it); }

    /** obj_Perk_MysteryBox_Alarm_0.gml:10-14 的 do-until 抽签（InItemPool != 0 过滤） */
    function rollMysteryBoxItem() {
      var s = st();
      var pool = MYSTBOX_POOL.slice(0);
      if (s && (s.chapter | 0) === 7) pool[MYSTBOX_POOL_CH7_SLOT] = MYSTBOX_POOL_CH7_VALUE;
      for (var guard = 0; guard < 1000; guard++) {
        var pick = pool[Math.floor(rngNext() * pool.length)];    // irandom_range(0, len-1)
        diag.mysteryRolls += 1;
        if (itemInPool(pick)) return pick;
      }
      // 正常局 31 条里有 29 条 InItemPool != 0，不可能走到这里；
      // 只有「全池都被章节清零」才会发生。记独立计数，不算异常（不进 diag.errors）。
      diag.mysteryFails += 1;
      return null;
    }

    /** :17-22 建临时道具（字段表对齐宿主 installItemAt），并写 MysteryBoxInstID */
    function createTemporaryItem(defId, slotNo) {
      var s = st();
      var def = itemDef(defId);
      if (!s || !def) return null;
      var a = s.items || (s.items = []);
      if (a[slotNo - 1]) return null;                    // 调用方已判空，双保险
      var inst = {
        defId: defId, slot: slotNo - 1, level: 0, augment: 0,
        trig: def.trig || "", disabled: false, counters: {},
        charges: 0, rndFireNum: 0, failCount: 0,
        name: def.name, def: def,
        temporary: true                                   // 等价 obj_ItemParent.ItemTemporary
      };
      while (a.length < slotNo) a.push(null);
      a[slotNo - 1] = inst;
      mbState.inst = inst;                                // obj_LvlMGMT.MysteryBoxInstID = _NewItem
      diag.tempItems += 1;
      return inst;
    }

    /** :28 position_meeting(x, y, obj_ItemChargeBar) —— 灰盒条按 slot 归属，同槽 x 唯一，等价 */
    function chargeBarAt(slotNo) {
      var s = st();
      var bars = (s && s.chargeBars) || [];
      for (var i = 0; i < bars.length; i++) {
        if (bars[i] && bars[i].slot === (slotNo | 0) - 1) return bars[i];
      }
      return null;
    }

    /** :32-133 建充能条。宿主 makeChargeBar 未暴露给模块 ⇒ 按同一 bar 结构直接写 S.chargeBars
     *  （字段与上限逐项对齐 index.html:556-568，x/y 等价 invSlots() index.html:4045）。 */
    function makeChargeBar(inst, sec) {
      var s = st();
      if (!s || !inst) return null;
      var slot0 = inst.slot | 0;
      var chargeTime = Math.max(1, Math.round((sec || 0) * 60));
      var bar = {
        slot: slot0, defId: inst.defId, step: sec,
        steps: (host.constants && host.constants.CHARGE_STEPS) || null,
        start: s.frame,
        x: 614 + 115 * slot0, y: 116,
        chargeTime: chargeTime, alarm: chargeTime, frame: 0
      };
      s.chargeBars = s.chargeBars || [];
      s.chargeBars.push(bar);
      if (s.chargeBars.length > 64) s.chargeBars.shift();
      diag.chargeBars += 1;
      return bar;
    }

    /** scr_PrepareRound:190-196（销毁所有 ItemTemporary）+ :49（MysteryBoxInstID = -1）
     *  宿主无回合开始钩子 ⇒ 由帧 tap 在检测到 CurrentRnd 变化时调用。 */
    function resetTemporary() {
      var s = st();
      var a = (s && s.items) || [];
      var n = 0;
      for (var i = 0; i < a.length; i++) {
        var it = a[i];
        if (it && it.temporary) { a[i] = null; n += 1; }   // 销毁 + PrepareRound:216-220 置 -1
      }
      mbState.inst = null;
      diag.tempCleared += n;
      return n;
    }

    function countItems() {
      var a = items(), n = 0;
      for (var i = 0; i < a.length; i++) if (a[i]) n += 1;
      return n;
    }

    function leftmost() {
      var a = items();
      for (var i = 0; i < a.length; i++) if (a[i]) return i;
      return -1;
    }

    function rightmost() {
      var a = items(), found = -1;
      for (var i = 0; i < a.length; i++) if (a[i]) found = i;
      return found;
    }

    function isCorrupted(it) {
      if (!it) return false;
      if (typeof corruptedPredicate === "function") return !!corruptedPredicate(it);
      return it.augment === "corrupted" || (it.def && it.def.augment === "corrupted");
    }

    function altTrigOf(it) {
      if (!it) return "";
      if (it.altTrig) return it.altTrig;
      if (it.evTypeAlt) return it.evTypeAlt;
      var d = it.def || {};
      if (d.mutantTrig) return d.mutantTrig;
      if (d.altTrig) return d.altTrig;
      var id = it.defId;
      if (id != null) {
        if (ALT_FIRSTPOP[id]) return FIRST_POP;
        if (ALT_NUBBYDIES[id]) return NUBBY_DIES;
      }
      return "";
    }

    /**
     * 原版 scr_ForceTrigger(slot, n) 的队列部分（不含 FX）。
     * 返回实际入队条数（0 = 被原版前置条件拦下）。
     * 首条延迟：在 Perk handler 内调用时写 2 —— 本帧 tickQueues 的道具阶段会先减 1，
     * 下一帧到 0 执行，等价原版 alarm_set(0,1)。外部直接调用时写 1。
     */
    function forceTrigger(slot, n) {
      n = n | 0;
      slot = slot | 0;
      if (n <= 0 || slot < 1 || slot > 7) return 0;
      var s = st();
      if (!s || !s.queues || !s.queues.items) return 0;
      var arr = s.items || [];
      if (!arr.length) return 0;                 // instance_exists(obj_ItemParent)
      var it = arr[slot - 1];
      if (!it) return 0;                          // 空槽：scr_ForceTrigger 内 instance_exists 拦截
      if (isCorrupted(it)) { diag.corruptedSkips += 1; return 0; }  // corrupt 只播 FX
      var q = s.queues.items[slot - 1];
      if (!q) q = s.queues.items[slot - 1] = { list: [], left: 0 };
      var idle = (q.left <= 0 && q.list.length === 0);
      var lead = depthRef.n > 0 ? 2 : 1;
      for (var i = 0; i < n; i++) {
        q.list.push({ ev: "ForceTrig", seq: (s.evSeq = (s.evSeq || 0) + 1) });
        diag.forceRecords += 1;
      }
      if (idle) q.left = lead;
      diag.forceTriggers += 1;
      return n;
    }

    function disableItem(slot) {
      var it = items()[(slot | 0) - 1];
      if (!it) return false;
      it.disabled = true;
      var s = st();
      if (s && Array.isArray(s.disabled) && s.disabled.indexOf(it) < 0) s.disabled.push(it);
      diag.disabled += 1;
      return true;
    }

    /**
     * 只入 Perk 队列，不触道具队列（避免时间事件被 gameEv 二次派发给时间类道具）。
     * 与宿主 gameEv 的 Perk 入队段一致：按 PerkInst 顺序 delay=3i+1。
     */
    function raisePerkEvent(name) {
      var s = st();
      if (!s || !s.queues || !s.queues.perks) return 0;
      if (s.forceEndRound) return 0;
      syncFrameTrigs();                  // B 段：派发前补齐实例 trig（幂等），保证内部事件能命中
      s.evSeq = (s.evSeq || 0) + 1;
      var pi = 0;
      for (var i = 0; i < (s.perks || []).length; i++) {
        var pk = s.perks[i];
        if (!pk || pk.disabled || pk.trig !== name) continue;
        s.queues.perks.push({ slot: i, ev: name, left: 3 * pi + 1, seq: s.evSeq });
        pi += 1;
      }
      diag.perkEvents += 1;
      return pi;
    }

    function notifyItemFire(slot) {
      if ((slot | 0) !== 2) return 0;
      diag.externalTrack = true;         // 宿主已接线 TrackFire：关掉帧 tap 的增量检测，避免双发
      return raisePerkEvent("S2Trigger1");
    }

    var ctx = {
      items: items,
      counters: counters,
      rng: rngNext,
      roll: function (n) { return Math.floor(rngNext() * (n | 0)); },
      forceTrigger: forceTrigger,
      disableItem: disableItem,
      countItems: countItems,
      leftmost: leftmost,
      rightmost: rightmost,
      altTrigOf: altTrigOf,
      isCorrupted: isCorrupted,

      /* ---- A 段（P1.2）新增 ---- */
      slotItem: slotItem,                 // ItemInst[n]（1-based）
      slotTotal: function () { return SLOT_TOTAL; },
      money: money,                       // global.Money
      goal: goalAmt,                      // global.Goal
      potential: potential,               // obj_LvlMGMT.PotentialNum
      currentRnd: currentRnd,             // global.CurrentRnd
      svId: svId,                         // obj_LvlMGMT.SVID（obj_SVNManager 的创建依据）
      perkCount: function () { return perkInst().length; },   // ds_list_size(PerkInst)
      addNumber: addPoints,               // scr_AddNumber
      itemDef: itemDef,
      itemInPool: itemInPool,
      foodEaten: function () { return clock ? clock.foodEaten : 0; },   // CounterFoodsEaten（适配）
      mysteryBox: function () { return mbState; },
      tempAlive: tempAlive,
      rollMysteryBoxItem: rollMysteryBoxItem,
      createTemporaryItem: createTemporaryItem,
      chargeBarAt: chargeBarAt,
      makeChargeBar: makeChargeBar,
      resetTemporary: resetTemporary
    };

    function perkInst() {
      var s = st();
      if (host.perks && host.perks.inst) return host.perks.inst;
      return (s && s.perks) || [];
    }

    /**
     * B 段：把 6 个帧类 Perk 实例的 trig 改写成内部名（幂等）。
     * 为什么必须改写：宿主 gameEv 会把 "<k>Popped"（本发第 k 个钉子，一次性）派发给
     * trig 原样匹配的 Perk，而原版这 4 个 trig 是「回合累计每 N 个」的周期事件 ——
     * 不改写就会误触发（例如一发打爆 10 个钉子时宿主派发 "10Popped"，Perk20 Drainer 被误触）。
     * 原 trig 存 _origTrig，teardown 还原；def.trig 保持 data.js 原名不动（审计/UI 口径）。
     */
    function syncFrameTrigs() {
      var list = perkInst(), n = 0;
      for (var i = 0; i < list.length; i++) {
        var pk = list[i];
        if (!pk) continue;
        var d = DEF_BY_ID[pk.defId];
        var raw = d ? d.trig : null;
        if (!raw || !FRAME_TRIGS[raw]) continue;
        var want = FRAME_PREFIX + raw;
        if (pk.trig !== want) {
          if (pk._origTrig == null) pk._origTrig = pk.trig;
          pk.trig = want;
          n += 1;
        }
      }
      return n;
    }

    /** D16-2：同 ID 第 2 个起 countAsDispUp=false；stack 角标=数量-1；>8 只压缩不折叠 */
    function dispView() {
      var list = perkInst(), seen = {}, stack = {}, disp = [], out = [];
      for (var i = 0; i < list.length; i++) {
        var p = list[i];
        if (!p || p.defId == null) continue;
        var id = p.defId;
        var n = (stack[id] || 0) + 1;
        stack[id] = n;
        var first = (n === 1);
        if (first) disp.push(id);
        out.push({ index: i, defId: id, countAsDispUp: first, badge: n - 1 });
      }
      return {
        inst: list.length, dispIds: disp, stack: stack, items: out,
        compressed: disp.length > 8   // 第 9 个起压缩排布，仍可见
      };
    }

    /** 把 countAsDispUp 写回实例（供 UI/赠礼在 add 后调用；幂等） */
    function syncDisp() {
      var v = dispView();
      var list = perkInst();
      for (var i = 0; i < v.items.length; i++) {
        var rec = v.items[i];
        if (list[rec.index]) list[rec.index].countAsDispUp = rec.countAsDispUp;
      }
      return v;
    }

    function trigTable() {
      var o = {};
      for (var i = 0; i < DEFS.length; i++) o[DEFS[i].id] = DEFS[i].trig;
      return o;
    }

    function audit() {
      var hooks = (host.hooks && host.hooks.perks) || {};
      var installed = [], missing = [];
      for (var i = 0; i < DEFS.length; i++) {
        var id = DEFS[i].id;
        if (typeof hooks[id] === "function") installed.push(id);
        else missing.push(id);
      }
      var stateName = (NNF.modules && NNF.modules.state) ? NNF.modules.state[MODULE_NAME] : undefined;
      return {
        module: MODULE_NAME, version: VERSION,
        ready: stateName === "ready", state: stateName || "unknown",
        ids: DEFS.map(function (d) { return d.id; }),
        installed: installed, missing: missing,
        trig: trigTable(), clock: diag.clock,
        periodic: clock ? clock.isPeriodic() : false,
        externalTrack: diag.externalTrack,
        foodEaten: clock ? clock.foodEaten : 0,
        // B 段：6 个帧类 Perk 的 trig 改写视图 + 回合累计量（测试/审计用）
        frameTrig: {
          prefix: FRAME_PREFIX,
          trigs: Object.keys(FRAME_TRIGS),
          rewritten: syncFrameTrigs()
        },
        pegs: clock ? clock.pegsN : null,
        slot5: clock ? clock.slot5 : 0,
        mysteryBox: mbState.inst
          ? { defId: mbState.inst.defId, slot: mbState.inst.slot + 1, alive: tempAlive(mbState.inst) }
          : null,
        temporary: {
          created: diag.tempItems, cleared: diag.tempCleared,
          chargeBars: diag.chargeBars, addNumbers: diag.addNumbers,
          mysteryRolls: diag.mysteryRolls, mysteryFails: diag.mysteryFails
        },
        diag: {
          forceTriggers: diag.forceTriggers, forceRecords: diag.forceRecords,
          disabled: diag.disabled, perkEvents: diag.perkEvents,
          corruptedSkips: diag.corruptedSkips, errors: diag.errors.slice()
        }
      };
    }

    var api = {
      name: MODULE_NAME,
      version: VERSION,
      ids: DEFS.map(function (d) { return d.id; }),
      defs: DEF_BY_ID,
      ctx: ctx,
      _diag: diag,
      _depth: depthRef,
      get _external() { return diag.externalTrack; },
      forceTrigger: forceTrigger,
      disableItem: disableItem,
      raisePerkEvent: raisePerkEvent,
      notifyItemFire: notifyItemFire,
      altTrigOf: altTrigOf,
      resetTemporary: resetTemporary,
      mysteryBox: function () {
        var it = mbState.inst;
        return { inst: it, alive: tempAlive(it), slot: it ? it.slot + 1 : 0, defId: it ? it.defId : null };
      },
      foodEaten: function () { return clock ? clock.foodEaten : 0; },
      dispView: dispView,
      syncDisp: syncDisp,
      syncFrameTrigs: syncFrameTrigs,
      trigTable: trigTable,
      audit: audit,
      setCorruptedPredicate: function (fn) { corruptedPredicate = fn || null; },
      configure: function (o) {
        o = o || {};
        if (o.periodic !== undefined && clock) clock.setPeriodic(o.periodic);
        return audit();
      },
      teardown: function () {
        if (clock) clock.uninstall();
        if (typeof api._unhook === "function") api._unhook();
        if (NNF.perks && NNF.perks.ext === api) {
          try { delete NNF.perks.ext; } catch (e) { NNF.perks.ext = null; }
        }
        var hooks = (host.hooks && host.hooks.perks) || {};
        for (var i = 0; i < DEFS.length; i++) {
          var id = DEFS[i].id;
          if (hooks[id] === api._handlers[id]) { try { delete hooks[id]; } catch (e) { hooks[id] = null; } }
        }
        // B 段：还原被改写的实例 trig（幂等；卸载后宿主语义回到原样）
        var list = perkInst();
        for (var j = 0; j < list.length; j++) {
          var pk = list[j];
          if (pk && pk._origTrig != null) { pk.trig = pk._origTrig; delete pk._origTrig; }
        }
        diag.clock = "off";
      },
      _handlers: {}
    };

    clock = createClock(host, api);
    api.clock = {
      install: clock.install,
      uninstall: clock.uninstall,
      setPeriodic: clock.setPeriodic,
      get installed() { return clock.installed; },
      get ballFrames() { return clock.ballFrames; },
      get pending() { return clock.pending; },
      get pegsN() { return clock.pegsN; },
      get slot5() { return clock.slot5; }
    };
    api._clock = clock;
    return api;
  }

  function makeHandler(def, api) {
    return function (slot, pk) {
      api._depth.n += 1;
      try {
        def.run(api.ctx, slot, pk);
      } catch (e) {
        api._diag.errors.push(def.id + ":" + (e && e.message));
        throw e;   // 交给框架 guard 计数/隔离
      } finally {
        api._depth.n -= 1;
      }
    };
  }

  /* ------------------------------------------------------------------------------------------
   * 安装
   * ---------------------------------------------------------------------------------------- */
  var lastApi = null;

  function install(host, env) {
    if (!host || !host.state) throw new Error("perks.setup: host.state 缺失");
    var api = createApi(host, env);
    var unhooks = [];
    for (var i = 0; i < DEFS.length; i++) {
      var d = DEFS[i];
      var fn = makeHandler(d, api);
      api._handlers[d.id] = fn;
      var off = null;
      if (env && typeof env.hook === "function") {
        off = env.hook("perks", d.id, fn);
      } else if (typeof NNF.hook === "function") {
        off = NNF.hook("perks", d.id, fn, { module: MODULE_NAME });
      } else {
        host.hooks = host.hooks || {};
        host.hooks.perks = host.hooks.perks || {};
        host.hooks.perks[d.id] = fn;
      }
      if (typeof off === "function") unhooks.push(off);
    }
    api._unhook = function () {
      for (var k = 0; k < unhooks.length; k++) { try { unhooks[k](); } catch (e) { /* ignore */ } }
      unhooks.length = 0;
    };

    // 宿主缺口 a：帧 tap（S2Trigger1 / 1Second / 3Second）
    try { api.clock.install(); } catch (e) { api._diag.errors.push("clock-install:" + e.message); }

    // 对外句柄：NNF.perks.ext（不污染 window，不占用模块钩子键）
    NNF.perks = NNF.perks || host.perks;
    try { NNF.perks.ext = api; } catch (e) { /* ignore */ }
    lastApi = api;
    return api;
  }

  var MODULE_SPEC = {
    name: MODULE_NAME,
    version: VERSION,
    requires: CORE_REQUIRES,
    data: 1,
    setup: function (host, env) { return install(host, env); },
    teardown: function () {
      if (lastApi) { try { lastApi.teardown(); } catch (e) { /* ignore */ } }
      lastApi = null;
    }
  };

  if (typeof NNF.define === "function") {
    NNF.define(MODULE_NAME, MODULE_SPEC);
  } else if (NNF.host) {
    // 退化路径：无框架但宿主已 boot（post-order 直接 <script> 加载）
    try { install(NNF.host, null); }
    catch (e) { try { console.error("[perks] 安装失败（无框架退化路径）", e); } catch (e2) { /* ignore */ } }
  } else if (typeof NNF.boot === "function") {
    // 退化路径：无框架、宿主尚未 boot —— 包一层 boot
    var prevBoot = NNF.boot;
    NNF.boot = function (h) {
      var r = prevBoot.apply(NNF, arguments);
      try { install(h || NNF.host, null); }
      catch (e) { try { console.error("[perks] 安装失败（boot 退化路径）", e); } catch (e2) { /* ignore */ } }
      return r;
    };
  } else {
    try { console.error("[perks] 缺少 NNF.define / NNF.host / NNF.boot，模块未安装"); } catch (e) { /* ignore */ }
  }
})(typeof window !== "undefined" ? window : (typeof globalThis !== "undefined" ? globalThis : this));
