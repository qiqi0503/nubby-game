/*!
 * items_core.js — Nubby's Number Factory 1:1 复刻 · P1.2 道具核心模块
 * ---------------------------------------------------------------------------
 * 范围：36 个「灰盒既有」道具的 1:1 重写（i7 Strawberry 已移交 P1.5 食物模块）。
 *       不实现 29 个未实现项（留给 items_extra），不实现神秘盒（items_mystery）。
 *
 * 依据（按权威度排序）：
 *   1. docs/reference/datawin/all_scripts/gml_GlobalScript_scr_L1_ItemEffect.gml（反编译原文）
 *   2. docs/reference/nubby-p1-facts.md / .json（items / poolTable）
 *   3. docs/design/12-P1实施规格与验收.md §2.2、docs/design/16-数据事实并入裁定.md
 *
 * 宿主契约（实际实现，非 doc13 契约）：
 *   - P1.0 底座原生无 NNF.define；自 modules/_framework.js 起提供 define
 *     （只登记 → boot 后统一 setup；若 boot 已完成则 define 立即 setup）。
 *     本模块两条路径都支持：有 define 就注册，没有就直接装或挂 NNF.pending。
 *   - window.NNF.host = NNF_HOST；NNF.modules = {items,perks,foods}。
 *   - 框架的 NNF.hook 只在 host.hooks 目标键为空时写入（legacy 优先），
 *     而 fireItem 优先读 ITEM_IMPL；故本模块在 setup 里直接覆盖 host.hooks.items["i"+id]。
 *   - fireItem(slot, ev) 优先取 ITEM_IMPL["i"+defId]（=== host.hooks.items），
 *     故本模块必须写入 host.hooks.items["i"+id] 才能覆盖 legacy 实现。
 *   - 模块效果函数签名固定为 fn(slot, it)：无 ctx、无 ev。当前事件即 it.trig。
 *   - 5 原语经 host.prim（popPeg/halvePeg/doublePeg/spawnPeg/addNumber），不复制游戏逻辑。
 *   - 价格/池位一律读 host.data.ITEMS 的 finalPrice / inItemPool，不在模块内硬编码。
 *
 * 忠实度标注（fidelity）：
 *   exact  = 与原版 GML 逐行等价（实体系统无关的部分）
 *   approx = 原版依赖实体/弹道/动画（obj_Smn_*、obj_SmExplosion、obj_Pulse、
 *            obj_ElectronBeam 等），灰盒无实体层，用等价可观察效果近似（逐条注明）
 *   unverified = 原版事实未确证（如 L2 升级效果），只落状态机不落效果
 *
 * 未实现/受限（详见 README 与回报）：
 *   - 升级形态：88 条 S_ 元数据在 data.js 的 ITEMS_S（独立 id，见 data.js「P1.3 批0a」块）；
 *     pair 一律查表（ITEM_PAIR / ITEMS_S[].pair），**不再用 id+68 偏移**。
 *     本模块只做「替换实例指向」：实例 def/obj/name/trig 换成 S_ 定义、ItemLevel=1；
 *     S_ 效果本身由 modules/items_upgrade.js 按 S_ id 实现（批0 只有 i68 Pants+）。
 *   - defId 仍保留基础 id：宿主 buy()（index.html，属批0b）按基础 id 找已持有实例，
 *     本批禁改 index.html；升级态用 upDefId/baseDef/itemLevel 表达，0b 可再决定是否翻转。
 *   - L2 表（defineL2）只服务 TempMutate 临时突变，**不得**用于永久升级（否则「升级可还原」失效）。
 *   - corrupted / evil：augment 维度。corrupted → scr_ForceTrigger 直接跳过（本模块
 *     forceTrigger 已复刻）；evil → 不能被变异（mutateItem 已复刻）。36 个道具本身
 *     无 augment 分支（原版 ItemAugment 全 "none"）。
 *   - 槽计数器 SlotActvCount[1..7]：宿主只在安装时 +1，语义错误；本模块自维护
 *     slotFires（每次 fire +1，S.shots 变化清零，对应 scr_PrepareRound）。
 *   - PegHalve1..5/10 分频：宿主缺 PegHalve3；本模块自维护 HALVE_CNT（每发清零），
 *     供 i35 的「拍击算一次 PegHalved 但不真减半」使用。
 *
 * 禁止：本文件不得修改 index.html / data.js / 其他模块 / 设计文档。
 */
(function (global) {
  "use strict";

  var VERSION = "1.3.0";
  var CORE = "items_core";

  /* =======================================================================
   * 0. 36 个既有道具 id（facts §2.2 的 37 项去 i7）
   * ===================================================================== */
  var IDS = [
    0, 2, 3, 4, 5, 8, 9, 10, 11, 12, 14, 16, 17, 20, 21,
    22, 23, 29, 30, 31, 32, 33, 35, 37, 40, 41, 44, 48, 52, 53,
    55, 56, 59, 65, 67, 149
  ];

  /* =======================================================================
   * 1. 注册表
   * ===================================================================== */
  var REG = {};          // id -> {id, run, fidelity, notes}
  var L2 = {};           // id -> {run, notes}（升级效果；空 = 未提取）
  var LOG = [];
  var LOG_MAX = 400;

  function log(kind, id, msg) {
    LOG.push({ kind: kind, id: id, msg: msg });
    if (LOG.length > LOG_MAX) LOG.shift();
  }

  function define(id, run, meta) {
    meta = meta || {};
    REG[id] = {
      id: id, run: run,
      fidelity: meta.fidelity || "exact",
      notes: meta.notes || ""
    };
  }

  /** 注册 L2（升级）效果；P1 默认空表，留给后续提取。 */
  function defineL2(id, run, notes) {
    L2[id] = { run: run, notes: notes || "" };
  }

  /* =======================================================================
   * 2. 宿主探针与只读工具
   * ===================================================================== */
  function H() { return global.NNF && global.NNF.host; }

  function findDef(h, id) {
    var arr = (h && h.data && h.data.ITEMS) || [];
    for (var i = 0; i < arr.length; i++) if (arr[i].id === id) return arr[i];
    // 升级形态（tier2）在独立表：data.js ITEMS_S，id 与基础版不重叠
    var sup = (h && h.data && h.data.ITEMS_S) || [];
    for (i = 0; i < sup.length; i++) if (sup[i].id === id) return sup[i];
    return null;
  }

  /** BaseNum[id]：scr_L1_ItemEffect 的 PegNum 语义（与宿主 baseNum 同式）。 */
  function baseNum(id) {
    if (id <= 0) return -1;
    if (id <= 30) return Math.pow(2, id - 1);
    return 1e9 * Math.pow(2, id - 31);
  }

  /** 活钉：!pop && base>=1（与宿主 livePegs 同口径）。 */
  function livePegs(S) {
    var out = [], ps = S.pegs || [];
    for (var i = 0; i < ps.length; i++) {
      var p = ps[i];
      if (p && !p.pop && p.base >= 1) out.push(p);
    }
    return out;
  }

  /** augment 归一：宿主 installItem 写 0；原版是 "none"/"evil"/"corrupted"。 */
  function augmentOf(it) {
    if (!it) return "none";
    var a = it.augment;
    if (!a || a === 0) return "none";
    return String(a);
  }

  /** ItemPair：严格查表（data.js ITEM_PAIR / ITEMS_S[].pair）。禁止 id+68 偏移。
   *  返回 0 = 无升级形态；返回自身 = evil（不可合并）。 */
  function pairOf(h, id) {
    var def = findDef(h, id);
    if (!def) return 0;
    var p = def.pair;
    if (p === null || p === undefined || p === "") return 0;
    return p | 0;
  }

  /* =======================================================================
   * 3. 每发重置的模块内计数器（对应 scr_PrepareRound:24-44）
   * ===================================================================== */
  var SLOT_FIRES = [0, 0, 0, 0, 0, 0, 0, 0];      // [1..7]
  var HALVE_CNT = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]; // PegHalve1..10
  var LAST_SHOTS = -1;

  /* ---- 回合累计 PegsHit（P1 阻塞 #3，原版 obj_LvlMGMT.PegsHit） ----
   * 原版口径：scr_PrepareRound.gml:224 每**回合**开始时 PegsHit = 0；
   * scr_PopPeg.gml:77/243 每次计分 pop +1。宿主只暴露
   *   S.popCount       —— 每**发**清零（index.html resetShotCounters），偏差来源
   *   S.counters.PegsHit —— 整局累计（index.html:1207 唯一增量点）
   * 宿主没有模块级回合回调（index.html:5436-5520 只暴露 resetRound/run 等），
   * 故本模块自建回合累计：订阅宿主流派的总线事件 "PegPop"（index.html:1214，
   * 每次真实计分 pop 一次、counters 已 +1），以宿主 state.round（每回合 +1，
   * index.html:1983 setRound）变化为回合边界 lazy 归零。
   * 若订阅未生效（例如测试直接改 counters），退化为「整局累计 − 当前发已 pop」，
   * 只在回合首发精确 —— 正常宿主路径始终走订阅。
   * ⚠ 若将来 forceEndRound 被真的置 true（宿主短路期间不派发 PegPop），这段订阅会漏算
   *   那段时间的 pop；届时需把基线改成「读 counters 并在 enterRound 显式清 0」，
   *   或让宿主在清回合计数器的同一处广播一次回合事件（宿主当前不暴露回合回调）。 */
  var ROUND_PEG_TAG = -1, ROUND_PEG_BASE = 0;
  function roundPegsHit(h) {
    h = h || H();
    if (!h || !h.state) return 0;
    var r = h.state.round | 0;
    if (r !== ROUND_PEG_TAG) {                    // 无 PegPop 事件的兜底（等价首发口径）
      ROUND_PEG_TAG = r;
      ROUND_PEG_BASE = ((h.counters && h.counters.PegsHit) | 0) - (h.state.popCount | 0);
    }
    return Math.max(0, ((h.counters && h.counters.PegsHit) | 0) - ROUND_PEG_BASE);
  }
  function onPegPop() {
    var h = H(); if (!h || !h.state) return;
    var r = h.state.round | 0;
    if (r !== ROUND_PEG_TAG) {
      ROUND_PEG_TAG = r;
      ROUND_PEG_BASE = ((h.counters && h.counters.PegsHit) | 0) - 1;   // 本事件已 +1
    }
  }

  function tickShot(h) {
    var shots = (h.state.shots | 0);
    if (shots !== LAST_SHOTS) {
      LAST_SHOTS = shots;
      restoreTempMutates(h);              // 新一发：回滚上一发的临时变异（scr_PrepareRound:184）
      for (var i = 1; i <= 7; i++) SLOT_FIRES[i] = 0;
      for (i = 0; i < 10; i++) HALVE_CNT[i] = 0;
    }
  }

  /**
   * 手动清空每发/每局计数器。宿主每发由 shots 变化自动触发 tickShot；
   * 本接口供测试与集成人（新局/读档）强制同步，避免跨场景残留。
   */
  function resetRuntime() {
    var i;
    for (i = 1; i <= 7; i++) SLOT_FIRES[i] = 0;
    for (i = 0; i < 10; i++) HALVE_CNT[i] = 0;
    LAST_SHOTS = -1;
    ROUND_PEG_TAG = -1; ROUND_PEG_BASE = 0;    // 回合累计基准也清（测试/新局强制同步）
    return true;
  }

  /** 模拟一次 scr_HalvePeg 的「分频计数 + 派发」，不真改钉。 */
  function bumpHalve(h, n) {
    if (n < 1 || n > 10) return;
    var i = n - 1;
    HALVE_CNT[i] += 1;
    if (HALVE_CNT[i] >= n) {
      HALVE_CNT[i] = 0;
      h.bus.emit(n === 1 ? "PegHalved" : ("PegHalve" + n));
    }
  }

  /* =======================================================================
   * 4. 力触发（scr_ForceTrigger 的等价实现）
   *    原版：入队 + 1/3 帧延迟；本宿主不支持异步队列 → 同步执行 + 深度上限。
   *    corrupted 目标：原版只放「无效光束」，不触发（gml:10-11,45-54）。
   * ===================================================================== */
  var FT_DEPTH = 0, FT_MAX = 12;

  function forceTrigger(h, target0, times) {
    if (FT_DEPTH >= FT_MAX) { log("force", String(target0), "depth cap"); return 0; }
    var S = h.state, fired = 0, n = times | 0;
    for (var i = 0; i < n; i++) {
      var t = S.items[target0];
      if (!t) continue;
      if (augmentOf(t) === "corrupted") { log("force", t.defId, "corrupted skipped"); continue; }
      FT_DEPTH += 1;
      try { h.items.fire(target0, "ForceTrig"); fired += 1; }
      finally { FT_DEPTH -= 1; }
    }
    return fired;
  }

  /* =======================================================================
   * 5. 变异（scr_MutateItem 的等价实现）
   *    mode 0 = 永久换 id；mode 1 = 临时换 id（回合末恢复，原版 TempMutate）
   *    evil 道具不可被变异（gml:3）。
   * ===================================================================== */
  function mutateItem(h, slot0, newId, temporary) {
    var S = h.state, it = S.items[slot0];
    if (!it) return false;
    if (augmentOf(it) === "evil") { log("mutate", it.defId, "evil blocked"); return false; }
    var def = findDef(h, newId);
    if (!def) { log("mutate", String(newId), "def missing"); return false; }
    if (temporary) {
      /* 原版 scr_MutateItem.gml:234-240（case 1）：TempMutate[WhatSlot] = id 记录**旧实例**，
       * 新建临时实例跑被复制的道具；旧实例其后的 Item/ItemLevel/RndFireNum 从未被改。
       * 灰盒同对象原地换 def（applyDef 清 upDefId/itemLevel/baseDef），故先存身份快照。
       * 连续临时变异：保留第一次的快照（原版会把 TempMutate 覆盖成临时实例 ⇒ 回合末恢复成
       * 临时形态再被 ItemTemporary 销毁；这是原版边界缺陷，灰盒不复刻，见报告「未证实」）。 */
      if (!it.tempMutateFrom) {
        it.tempMutateFrom = it.defId;
        it.tempMutateForm = snapshotForm(it);
      }
    }
    applyDef(h, it, def);
    return true;
  }

  /** 临时变异前的实例形态快照。
   *  原版 scr_MutateItem.gml:234-240（case 1）：旧实例只被 deactivate，新临时实例是另一个对象，
   *  旧实例的 ItemItem / ItemLevel / Charges / Perk 计数在整段临时期间原样保留；回合末
   *  scr_PrepareRound.gml:179-195 只 activate 旧实例 + 回拷临时实例的 RndFireNum + destroy 临时实例。
   *  灰盒同一 JS 对象原地换 def（applyDef 会清 upDefId/itemLevel/charges/counters），故快照必须
   *  含这些「原版旧实例保留」的字段；RndFireNum 例外 —— 原版取**临时实例**的累积值，不能回拷快照。 */
  function snapshotForm(it) {
    return {
      defId: it.defId,
      upDefId: it.upDefId || null,        // S_ id；升级态被临时变异后必须随恢复一起回来
      itemLevel: it.itemLevel | 0,
      level: it.level | 0,
      pairId: it.pairId === undefined ? null : it.pairId,
      baseDef: it.baseDef || null,
      charges: it.charges | 0,
      counters: it.counters ? JSON.parse(JSON.stringify(it.counters)) : {}
    };
  }

  /** 把快照写回实例（不碰 rndFireNum / tempMutateFrom —— 前者原版取临时实例值）。 */
  function applyForm(h, it, snap) {
    if (!snap) return false;
    var def = (snap.upDefId && findDef(h, snap.upDefId)) || findDef(h, snap.defId) || null;
    it.defId = snap.defId;
    if (def) { it.def = def; it.name = def.name; it.trig = def.trig; it.obj = def.obj; }
    it.upDefId = snap.upDefId || null;
    it.itemLevel = snap.itemLevel | 0;
    it.level = snap.level | 0;
    it.pairId = snap.pairId === undefined ? null : snap.pairId;
    it.baseDef = snap.baseDef || null;
    it.charges = snap.charges | 0;
    it.counters = snap.counters ? JSON.parse(JSON.stringify(snap.counters)) : {};
    return true;
  }

  /** 把一个 def 的字段套到实例上（变异/升级/恢复共用）。 */
  function applyDef(h, it, def) {
    it.defId = def.id;
    it.def = def;
    it.name = def.name;
    it.trig = def.trig;
    it.obj = def.obj;
    it.level = 0;
    it.pairId = null;
    it.itemLevel = 0;        // 原版实例 ItemLevel：基础 0 / 升级 1
    it.upDefId = null;       // 指向 ITEMS_S 的 S_ id（仅升级态）
    it.baseDef = null;       // 升级前的基础 def（升级可还原）
    it.rndFireNum = 0;
    it.charges = 0;
    it.counters = {};
    return it;
  }

  /**
   * 恢复临时变异（原版 scr_PrepareRound.gml:179-195 的 TempMutate 回滚）。
   * 原版现场：只 activate 旧实例 → 旧实例.RndFireNum = 临时实例.RndFireNum（gml:184）
   * → destroy 临时实例。旧实例的 ItemItem / ItemLevel / Charges / 计数从未被改。
   * 灰盒同一对象，故：先 applyDef 落回基础 def（清升级字段），再用快照还原升级态与
   * charges/counters，最后把「临时期间累积的 rndFireNum」写回（原版取临时实例值）。
   * 宿主没有「每发开始」回调，本模块在 tickShot（下一发首次触发）里调用；
   * 若整发无道具触发则由集成人显式调用本 API（已导出）。
   */
  function restoreTempMutates(h) {
    var S = h.state, n = 0;
    for (var i = 0; i < S.items.length; i++) {
      var it = S.items[i];
      if (!it || !it.tempMutateFrom) continue;
      var src = it.tempMutateFrom, snap = it.tempMutateForm;
      var liveRnd = it.rndFireNum | 0;        // 原版 gml:184：RndFireNum 取临时实例的累积值
      it.tempMutateFrom = 0;
      it.tempMutateForm = null;
      var def = findDef(h, src);
      if (def) {
        applyDef(h, it, def);                 // 先落基础形态（清 upDefId/itemLevel/charges/counters）
        if (snap) applyForm(h, it, snap);     // 再还原快照：升级态 + charges/counters
        it.rndFireNum = liveRnd;              // applyDef 清过 rndFireNum，这里写回临时期间累积值
        n += 1;
      }
      else log("mutate", String(src), "restore def missing");
    }
    return n;
  }

  /* =======================================================================
   * 6. 升级（scr_UpgradeItem case 0 / scr_MutateItem(0, ItemPair[id])）
   *    原版：拖同名基础卡到已有基础件上 → 新建 obj_ItemMGMT.ItemObj[Pair] 实例
   *    （obj / 名称 / 描述 / 触发词整体换成 S_ 版）、ItemInst[slot] 换新、旧实例 destroy。
   *    灰盒：同一 JS 对象原地换 S_ 定义（test_items_core M0 依赖同一引用）；ItemLevel=1；
   *    defId 保留基础 id，S_ id 记在 upDefId（宿主 buy() 属批0b，本批禁改 index.html）。
   * ===================================================================== */
  function upgradeItem(h, slot0) {
    var it = h.state.items[slot0];
    if (!it) return -1;
    if ((it.itemLevel | 0) >= 1 || (it.level | 0) >= 1) {
      log("upgrade", it.defId, "already upgraded");
      return -1;
    }
    var baseId = it.defId;
    var cur = findDef(h, baseId);
    // 已经是 S_ 形态（例如被变异成升级 id）不能再“升级”，否则 pair 反向会把它降级成基础版
    if (cur && cur.srcLevel === 2) { log("upgrade", baseId, "already S_ form"); return -1; }
    var upId = pairOf(h, baseId);
    // pair=0（11 个不可升级基础）或 pair=自身（9 个 evil）→ 原版合并不成立
    if (!upId || upId === baseId) {
      log("upgrade", baseId, "no upgrade pair: " + upId);
      return -1;
    }
    var up = findDef(h, upId);
    if (!up) { log("upgrade", baseId, "S_ entry missing: " + upId); return -1; }

    var baseDef = it.def || findDef(h, baseId);
    it.def = up;
    it.name = up.name;
    it.trig = up.trig;
    it.obj = up.obj;
    it.upDefId = upId;
    it.baseDef = baseDef;
    it.itemLevel = 1;          // 原版实例变量 ItemLevel（基础 0 / 升级 1）
    it.level = 1;              // 兼容字段：bosses/items_extra/foods 仍按 level>=1 判升级
    it.pairId = upId;          // 兼容 M0：pairId = 升级后的 S_ id
    it.rndFireNum = 0;
    it.charges = 0;
    it.counters = {};
    log("upgrade", baseId, "-> " + upId);
    return upId;
  }

  /* =======================================================================
   * 7. ctx 构造
   * ===================================================================== */
  function makeCtx(h, slot, it) {
    var S = h.state, C = h.counters, rnd = h.rng.next;
    var c = {
      id: it.defId, slot: slot, what: (slot | 0) + 1, it: it, h: h, S: S, C: C,
      K: h.constants, lvl: it.level | 0,

      pegs: function () { return livePegs(S); },
      cells: function () { return S.pegs || []; },
      rnd: rnd,
      irand: function (n) { return Math.floor(rnd() * (n + 1)); },          // GM irandom(n)=0..n
      irange: function (a, b) { return a + Math.floor(rnd() * (b - a + 1)); },
      choose: function () { return arguments[Math.floor(rnd() * arguments.length)]; },
      pick: function (a) { return (a && a.length) ? a[Math.floor(rnd() * a.length)] : null; },
      shuffle: function (a) {
        var b = a.slice();
        for (var i = b.length - 1; i > 0; i--) {
          var j = Math.floor(rnd() * (i + 1)), t = b[i]; b[i] = b[j]; b[j] = t;
        }
        return b;
      },

      num: function (p) { return baseNum(p.id); },
      add: function (n, x, y) {
        // src="item"：ADD_MULT 无该键 → 倍率 1，与 GML 道具加分的原始口径一致
        return h.prim.addNumber(n, x === undefined ? null : x, y === undefined ? null : y, "item");
      },
      pop: function (p) { return h.prim.popPeg(p, "Nubby", 0); },
      halve: function (p) { return h.prim.halvePeg(p, "items_core"); },
      dbl: function (p) { return h.prim.doublePeg(p); },
      spawn: function (idx, id, mode) { return h.prim.spawnPeg(idx, id, mode); },

      lowest: function () {
        var a = livePegs(S), b = null;
        for (var i = 0; i < a.length; i++) if (!b || a[i].id < b.id) b = a[i];
        return b;
      },
      highest: function () {
        var a = livePegs(S), b = null;
        for (var i = 0; i < a.length; i++) if (!b || a[i].id > b.id) b = a[i];
        return b;
      },
      lowestOf: function (a) {
        var b = null;
        for (var i = 0; i < a.length; i++) if (!b || a[i].id < b.id) b = a[i];
        return b;
      },
      highestOf: function (a) {
        var b = null;
        for (var i = 0; i < a.length; i++) if (!b || a[i].id > b.id) b = a[i];
        return b;
      },

      slotItem: function (i) { return S.items[i]; },
      force: function (target0, times) { return forceTrigger(h, target0, times); },
      mutate: function (target0, newId, temp) { return mutateItem(h, target0, newId, !!temp); },
      upgrade: function (target0) { return upgradeItem(h, target0); },
      bumpHalve: function (n) { bumpHalve(h, n); },

      slotFires: function (n) { return SLOT_FIRES[n] || 0; },
      popCount: function () { return S.popCount || 0; },
      roundPops: function () { return roundPegsHit(h); },   // 回合累计 PegsHit（原版口径）
      round: function () { return S.round || 1; },
      lives: function () { return S.lives | 0; },
      boardCleared: function () { return livePegs(S).length === 0; }
    };
    return c;
  }

  /* =======================================================================
   * 8. 36 个道具（逐条对照 scr_L1_ItemEffect.gml 行号）
   * ===================================================================== */

  /* i0 Pants — gml:5-25
   *   随机活钉 → scr_PopPeg → scr_AddNumber(PegNum)（同一钉二次给分） */
  define(0, function (c) {
    var ps = c.pegs(); if (!ps.length) return 0;
    var p = c.pick(ps), v = c.num(p);
    if (!c.pop(p)) return 0;
    c.add(v);
    return 1;
  }, { notes: "PegNum 取 pop 前 baseNum；desc「give points twice」对应 pop 分 + 额外一次" });

  /* i2 Cactus — gml:26-28 → scr_SummonEntity(1)（obj_Smn_Quill 从随机列顶落下）
   *   近似：随机列 → pop 该列最上方活钉 */
  define(2, function (c) {
    var ps = c.pegs(); if (!ps.length) return 0;
    var cols = {}, cs = [], i;
    for (i = 0; i < ps.length; i++) cols[ps[i].cIdx] = 1;
    for (var k in cols) cs.push(k | 0);
    var col = c.pick(cs), list = [];
    for (i = 0; i < ps.length; i++) if (ps[i].cIdx === col) list.push(ps[i]);
    list.sort(function (a, b) { return a.rIdx - b.rIdx; });
    return c.pop(list[0]) ? 1 : 0;
  }, {
    fidelity: "approx",
    notes: "SummonEntity(1) 无实体层；等价为「随机列首个钉 pop」"
  });

  /* i3 Flame Thrower — gml:29-85
   *   随机活钉 → 8 邻格（±110px）各生成 SmExplosion → 各 pop 该格钉（不 pop 中心） */
  define(3, function (c) {
    var ps = c.pegs(); if (!ps.length) return 0;
    var p = c.pick(ps), all = c.cells(), n = 0;
    for (var i = 0; i < all.length; i++) {
      var q = all[i];
      if (!q || q === p || q.pop || q.base < 1) continue;
      if (Math.abs(q.rIdx - p.rIdx) <= 1 && Math.abs(q.cIdx - p.cIdx) <= 1) {
        if (c.pop(q)) n += 1;
      }
    }
    return n;
  }, { notes: "8 邻格偏移 ±110 与 CELL_W 一致；空格爆炸无效果" });

  /* i4 Lobster Claw — gml:86-113
   *   with(obj_ItemParent) 遍历所有道具实例 → 每件各加一次「同一随机钉的 PegNum」 */
  define(4, function (c) {
    var ps = c.pegs(); if (!ps.length) return 0;
    var v = c.num(c.pick(ps)), items = c.S.items, n = 0;
    for (var i = 0; i < items.length; i++) {
      if (items[i]) { c.add(v); n += 1; }
    }
    return n;
  }, { notes: "随机钉值在循环外取一次，所有实例共用" });

  /* i5 Monstrosity — gml:114-116 → scr_SummonEntity(7)（obj_Smn_MeatOrb 漂浮撞钉）
   *   近似：1 次随机 pop */
  define(5, function (c) {
    var ps = c.pegs(); if (!ps.length) return 0;
    return c.pop(c.pick(ps)) ? 1 : 0;
  }, {
    fidelity: "approx",
    notes: "obj_Smn_MeatOrb 存活期/移动路径未确证；等价为 1 次随机 pop（Nubby 存活才召唤，宿主 fireItem 时球在场）"
  });

  /* i8 Nose — gml:142-177
   *   随机活钉位置 → 3 发 obj_SnotShot（90/225/315°）→ 穿过并 pop 钉 */
  define(8, function (c) {
    var n = 0;
    for (var i = 0; i < 3; i++) {
      var ps = c.pegs(); if (!ps.length) break;
      if (c.pop(c.pick(ps))) n += 1;
    }
    return n;
  }, { fidelity: "approx", notes: "3 发弹道各命中 1 钉；穿透多钉未确证，取 1" });

  /* i9 Crazy Straw — gml:178-180 → scr_SummonEntity(9)
   *   Straw 穿行 pop 1 钉 + PegNum*StrawMult（= CounterJumbles*0.05） */
  define(9, function (c) {
    var ps = c.pegs(); if (!ps.length) return 0;
    var p = c.pick(ps), v = c.num(p);
    if (!c.pop(p)) return 0;
    var jumbles = c.C.JumbleCountRound | 0;      // 宿主无全局抖动计数，退回本回合抖动
    var mult = jumbles * 0.05;
    if (mult > 0) c.add(v * mult);
    return 1;
  }, {
    fidelity: "approx",
    notes: "StrawMult=CounterJumbles*0.05（全局抖动累计）；灰盒 JumbleCountRound 恒 0 → 额外分为 0"
  });

  /* i10 Evil Goose — gml:181-218
   *   最低 PegNum*2 → 对每个活钉各加一次该值 */
  define(10, function (c) {
    var lo = c.lowest(); if (!lo) return 0;
    var v = c.num(lo) * 2, ps = c.pegs(), n = 0;
    for (var i = 0; i < ps.length; i++) { c.add(v); n += 1; }
    return n;
  }, { notes: "desc「double the number on the lowest # peg」；每钉各加" });

  /* i11 Flaming Skull — gml:219-242
   *   irandom(9)：Lives==0 → ≤3（40%）；否则 ==1（10%）→ 全格爆炸 pop 所有钉一次 */
  define(11, function (c) {
    var odds = c.irand(9), hit = false;
    if (c.lives() === 0) { if (odds <= 3) hit = true; }
    else if (odds === 1) hit = true;
    if (!hit) return 0;
    var ps = c.pegs(), n = 0;
    for (var i = 0; i < ps.length; i++) if (c.pop(ps[i])) n += 1;
    return n;
  }, { notes: "全格 obj_SmExplosion；空格无钉 → 等价「每个活钉 pop 一次」" });

  /* i12 Sea Cucumber — gml:243-254
   *   每个空格（ImEmpty / TempDead）加 PegsHit（**本回合**累计 pop 数，scr_L1_ItemEffect.gml:243-254
   *   读 obj_LvlMGMT.PegsHit；同一口径也用于 S_80，见 items_upgrade.js） */
  define(12, function (c) {
    var hits = c.roundPops(), all = c.cells(), n = 0;
    for (var i = 0; i < all.length; i++) {
      var p = all[i];
      if (!p) continue;
      if (p.base < 1 || p.pop) { c.add(hits); n += 1; }
    }
    return n;
  }, { notes: "PegsHit = 回合累计（scr_PrepareRound.gml:224 回合清零），由模块内 PegPop 订阅 + state.round 边界差分" });

  /* i14 Pedro — gml:255-279
   *   随机活钉 pop 1 */
  define(14, function (c) {
    var ps = c.pegs(); if (!ps.length) return 0;
    return c.pop(c.pick(ps)) ? 1 : 0;
  }, { notes: "BoardClearUncon 守卫：宿主该键是累计计数、非 bool，语义不可用（board 空时自然 0）" });

  /* i16 Finger Puppet — gml:285-293
   *   加 NubbyBounces（本发/本回合反弹数） */
  define(16, function (c) {
    var v = c.C.NubbyBounces | 0;
    if (v) c.add(v);
    return v;
  }, { notes: "宿主 counters.NubbyBounces 每轮由 resetRoundCounters 清（不是每发：发射时 resetShotCounters 只清 CounterBounces；对应 scr_PrepareRound.gml:17-23）" });

  /* i17 Jacks — gml:294-296 → scr_SummonEntity(3)（obj_Smn_Tack 落到随机钉并 pop）
   *   近似：1 次随机 pop */
  define(17, function (c) {
    var ps = c.pegs(); if (!ps.length) return 0;
    return c.pop(c.pick(ps)) ? 1 : 0;
  }, { fidelity: "approx", notes: "desc 的「times」被占位符抹掉；原版只召唤 1 个 Tack，取 1 次 pop" });

  /* i20 Rubber Chicken — gml:297-299 → scr_SummonEntity(11)
   *   随机列 → obj_Smn_EggMissile 落下爆炸 → pop 一整列 */
  define(20, function (c) {
    var ps = c.pegs(); if (!ps.length) return 0;
    var cols = {}, cs = [], i;
    for (i = 0; i < ps.length; i++) cols[ps[i].cIdx] = 1;
    for (var k in cols) cs.push(k | 0);
    var col = c.pick(cs), n = 0;
    for (i = 0; i < ps.length; i++) if (ps[i].cIdx === col && c.pop(ps[i])) n += 1;
    return n;
  }, {
    fidelity: "approx",
    notes: "原版用 RealGridX[_TarColumn] 定位一列；desc 写 row，按代码列实现"
  });

  /* i21 1 Ton of Feathers — gml:300-329
   *   最低钉连续两次 scr_PopPeg（同格；中间不判 PegDead） */
  define(21, function (c) {
    var p = c.lowest(); if (!p) return 0;
    var n = 0;
    if (c.pop(p)) n += 1;      // 宿主 halvePeg 会复位 pop=false，第二次可再次生效
    if (c.pop(p)) n += 1;
    return n;
  }, { notes: "两次 pop 使该格 -2 档，分数 = baseNum(id)+baseNum(id-1)" });

  /* i22 Dancing Dino — gml:330-365
   *   choose(2,2,2,2,2,2,0,0,1,1)：60% 无事 / 20% halve / 20% double，随机可见活钉 */
  define(22, function (c) {
    var o = c.choose(2, 2, 2, 2, 2, 2, 0, 0, 1, 1);
    if (o === 2) return 0;
    var ps = c.pegs(); if (!ps.length) return 0;
    var p = c.pick(ps);
    if (o === 0) { c.halve(p); return -1; }
    return c.dbl(p) ? 1 : 0;
  }, { notes: "返回值 -1 表示 halve；原版要求 visible==true，灰盒无 visible → 活钉" });

  /* i23 Squirmy — gml:366-377
   *   加 5*(RndFireNum+1)；irandom(49)==1（2%）→ 变异为 28（自身） */
  define(23, function (c) {
    var amt = 5 * ((c.it.rndFireNum | 0) + 1);
    c.add(amt);
    if (c.irand(49) === 1) {
      if (c.id !== 43 && c.id !== 111) c.mutate(c.slot, 28, false);
    }
    return amt;
  }, { notes: "RndFireNum = 之前成功次数（宿主按 scr_TrackFire 时序在效果之后 +1，首发 0），+1 含本次" });

  /* i29 Yeti — gml:565-586
   *   每个活钉加 PegNum*0.15；< RoundNumCutOff 时 round 且最小 1 */
  define(29, function (c) {
    var ps = c.pegs(), cut = (c.K && c.K.ROUND_NUM_CUTOFF) || 1e9, n = 0;
    for (var i = 0; i < ps.length; i++) {
      var v = c.num(ps[i]) * 0.15, amt;
      if (v < cut) { amt = Math.round(v); if (amt === 0) amt = 1; }
      else amt = v;
      c.add(amt); n += 1;
    }
    return n;
  }, { notes: "PegNum*0.15 可能 <1 → round 后 0 → 强置 1" });

  /* i30 Kazoo — gml:587-615
   *   随机活钉 double 1 */
  define(30, function (c) {
    var ps = c.pegs(); if (!ps.length) return 0;
    return c.dbl(c.pick(ps)) ? 1 : 0;
  }, { notes: "BoardClearUncon 守卫同 i14 注" });

  /* i31 Squid — gml:616-654
   *   自身临时变异为左槽道具（左槽已升级/evil → 用其 id，否则用其 ItemPair） */
  define(31, function (c) {
    if (c.what === 1) return 0;
    var left = c.slotItem(c.slot - 1);
    if (!left) return 0;
    if (left.defId === 31 || left.defId === 99) return 0;
    if (c.id === 43 || c.id === 111) return 0;
    var target;
    if ((left.level | 0) >= 1 || augmentOf(left) === "evil") target = left.defId;
    else target = pairOf(c.h, left.defId);
    return c.mutate(c.slot, target, true) ? 1 : 0;
  }, {
    fidelity: "approx",
    notes: "data.js 无升级版条目（68..135 缺失）→ 常见分支的 pairId 无 def，mutate 记日志返回 false；机制已复刻"
  });

  /* i32 3D-Glasses — gml:655-686
   *   随机活钉生成 obj_Pulse，把近距钉 double */
  define(32, function (c) {
    var ps = c.pegs(); if (!ps.length) return 0;
    var p = c.pick(ps), n = 0;
    for (var i = 0; i < ps.length; i++) {
      var q = ps[i];
      if (q === p) continue;
      if (Math.abs(q.rIdx - p.rIdx) <= 2 && Math.abs(q.cIdx - p.cIdx) <= 2) {
        if (c.dbl(q)) n += 1;
      }
    }
    return n;
  }, { fidelity: "approx", notes: "obj_Pulse 半径未确证；取 2 格（≤220px）" });

  /* i33 Uranium Rod — gml:687-786
   *   Nubby 位置扇形 6 发 obj_NuclearWaste(80..105°, speed 23)，沿途 pop 钉；
   *   Nubby 不在 → 随机钉位置发射 */
  define(33, function (c) {
    var n = 0;
    for (var i = 0; i < 6; i++) {
      var ps = c.pegs(); if (!ps.length) break;
      if (c.pop(c.pick(ps))) n += 1;
    }
    return n;
  }, { fidelity: "approx", notes: "6 发弹道各 pop 1 钉；无实体 → 6 次独立随机 pop" });

  /* i35 Happy Seal — gml:866-952
   *   随机 2 个活钉「拍击」：递增 PegHalve1..5/10 计数并按阈值派发，不真减半 */
  define(35, function (c) {
    var ps = c.shuffle(c.pegs()), n = 0;
    for (var i = 0; i < ps.length && n < 2; i++) {
      for (var k = 1; k <= 10; k++) c.bumpHalve(k);
      n += 1;
    }
    return n;
  }, { notes: "_AmtToSmack=2；CounterPegsHaf+1；只派发不 halve" });

  /* i37 Friendly Rock — gml:953-994
   *   PegID ∈ [1,5] 的活钉洗牌 → double 前 min(4,n) 个 */
  define(37, function (c) {
    var ps = c.pegs(), list = [], i;
    for (i = 0; i < ps.length; i++) {
      if (ps[i].id > 0 && ps[i].id <= 5) list.push(ps[i]);
    }
    var s = c.shuffle(list), n = Math.min(4, s.length);
    for (i = 0; i < n; i++) c.dbl(s[i]);
    return n;
  }, { notes: "switch 显式 0/1/2/3/default(4)" });

  /* i40 Tardigrade — gml:1025-1053
   *   choose(0,0,0,1)（25%）→ double 一个随机活钉 */
  define(40, function (c) {
    if (c.choose(0, 0, 0, 1) !== 1) return 0;
    var ps = c.pegs(); if (!ps.length) return 0;
    return c.dbl(c.pick(ps)) ? 1 : 0;
  }, { notes: "25%" });

  /* i41 Plastic Tree — gml:1054-1100 + scr_DoubleDoublePeg
   *   halve 最高钉 → 对最低钉 DoubleDoublePeg（PegID+3 可 → +2 档；否则 +1 档） */
  define(41, function (c) {
    var hi = c.highest();
    if (hi) c.halve(hi);
    var lo = c.lowest(); if (!lo) return 0;
    c.dbl(lo); c.dbl(lo);
    return 1;
  }, {
    notes: "scr_DoubleDoublePeg：PegID+3<=112 → spawn PegSpawn[PegID+3]（+2 档）；否则 +1 档。宿主上限 111"
  });

  /* i44 Cheese House — gml:1133-1142
   *   CurrentRnd < 30 → +300；否则 +3000 */
  define(44, function (c) {
    var v = (c.round() < 30) ? 300 : 3000;
    c.add(v);
    return v;
  }, { notes: "global.CurrentRnd" });

  /* i48 Disguise Glasses — gml:1151-1182
   *   随机 pop 两个互不相同的活钉 */
  define(48, function (c) {
    var ps = c.pegs(); if (!ps.length) return 0;
    var a = c.pick(ps), n = 0;
    if (c.pop(a)) n += 1;
    var rest = [];
    for (var i = 0; i < ps.length; i++) if (ps[i] !== a && !ps[i].pop) rest.push(ps[i]);
    if (rest.length) { if (c.pop(c.pick(rest))) n += 1; }
    return n;
  }, { notes: "_Safety=21 循环重抽；等价互斥两钉" });

  /* i52 Laser Pointer — gml:1262-1273
   *   生成 obj_ElectronBeam；束命中钉 → 该钉给 25% 的 #，不 pop */
  define(52, function (c) {
    var ps = c.pegs(); if (!ps.length) return 0;
    var k = Math.min(4, ps.length), s = c.shuffle(ps).slice(0, k), n = 0;
    for (var i = 0; i < s.length; i++) {
      if (c.choose(0, 0, 0, 1) === 1) { c.add(c.num(s[i]) * 0.25); n += 1; }
    }
    return n;
  }, {
    fidelity: "approx",
    notes: "obj_ElectronBeam 的 25% 实现在光束对象内（facts F-04 未证实）；灰盒取「随机 4 钉各 25%」"
  });

  /* i53 All-Seeing Pyramid — gml:1274-1325
   *   随机活钉，god ray 连 pop SlotActvCount[1] 次（clamp [1, PegID]）。
   *   SlotActvCount[1] = **槽位 1 本回合**的触发次数（scr_PrepareRound.gml:38-44 回合清零，
   *   scr_TrackFire.gml:9 效果之后 +1）；宿主实例字段 it.rndFireNum 正是该口径
   *   （resetRoundCounters 清零、fireItem 在效果 finally 里 +1），故直接取槽位 1 实例值，
   *   不再用 items_core 内部 SLOT_FIRES（那是每发清零，与 S_121 旧实现同源偏差）。 */
  define(53, function (c) {
    var it0 = c.slotItem(0);
    var amt = it0 ? (it0.rndFireNum | 0) : 0;
    if (!(amt > 0)) return 0;
    var ps = c.pegs(); if (!ps.length) return 0;
    var p = c.pick(ps);
    var n = Math.max(1, Math.min(amt | 0, p.id | 0)), cnt = 0;
    for (var i = 0; i < n; i++) { if (!c.pop(p)) break; cnt += 1; }
    return cnt;
  }, {
    fidelity: "approx",
    notes: "宿主 SlotActv1..7 只在安装时 +1（语义错）→ 模块 slotFires（每 fire +1、每发清零）；BoardClearUncon 守卫在灰盒不可表达，省略"
  });

  /* i55 Two Headed Turtle — gml:1348-1389
   *   最低钉：PegNum > 64 → 加 PegNum*10；否则加 1000 */
  define(55, function (c) {
    var lo = c.lowest(); if (!lo) return 0;
    var v = c.num(lo), amt = v > 64 ? v * 10 : 1000;
    c.add(amt);
    return amt;
  }, { notes: "PegNum<=64（id<=7）→ +1000" });

  /* i56 Inflatable Dolphin — gml:1390-1396 → scr_SummonEntity(15)
   *   BeachBall pop 后喷彩带；彩带 pop 的钉给 125% */
  define(56, function (c) {
    var ps = c.pegs(); if (!ps.length) return 0;
    var p = c.pick(ps), n = 0;
    if (c.pop(p)) n += 1;
    var rest = c.pegs();
    if (rest.length) {
      var q = c.pick(rest), v = c.num(q);
      if (c.pop(q)) { n += 1; c.add(v * 0.25); }   // 彩带钉 125% = 100%(pop) + 25% 额外
    }
    return n;
  }, { fidelity: "approx", notes: "obj_Smn_BeachBall + confetti 流未拆；取 1 球 + 1 彩带钉" });

  /* i59 Horse Pill — gml:1410-1439
   *   choose(0,0,0,1)（25%）→ double 最高钉（排除自身所在格） */
  define(59, function (c) {
    if (c.choose(0, 0, 0, 1) !== 1) return 0;
    var hi = c.highest();
    if (!hi) return 0;
    return c.dbl(hi) ? 1 : 0;
  }, { notes: "instance_position(x,y,obj_ParPeg) != _iTar 的自身排除；灰盒 slot 无坐标，等价「最高钉」" });

  /* i65 Poop Butt — gml:1507-1511
   *   加 15 * RestockCount */
  define(65, function (c) {
    var v = 15 * (c.C.RestockCount | 0);
    if (v) c.add(v);
    return v;
  }, { notes: "原版 RestockCount 是「补货次数」（obj_LvlMGMT_Alarm_1:77 +1）；宿主 doRestock 写 filled 格数 → 数值偏大（风险已登记）" });

  /* i67 E-Block — gml:1536-1556
   *   非槽 1 且左槽有道具：choose(0,0,0,0,0,1) → 5/6 左 1 次、1/6 左 2 次 */
  define(67, function (c) {
    if (c.what === 1) return 0;
    var left = c.slotItem(c.slot - 1);
    if (!left) return 0;
    var times = (c.choose(0, 0, 0, 0, 0, 1) === 0) ? 1 : 2;
    return c.force(c.slot - 1, times);
  }, { notes: "被力触发才执行（trig=ForceTrig）；目标 corrupted 跳过" });

  /* i149 T-Block — gml:1557-1652
   *   switch(RndFireNum)：0→必成，1→4/5，2→3/5，3→2/5，4→1/5，5→0
   *   成功：槽 1→右、槽 7→左、中间→左右各 1；失败：RndFireNum -= 1 */
  define(149, function (c) {
    var n = c.it.rndFireNum | 0, ok = false;
    if (n === 0) ok = true;
    else if (n === 1) ok = (c.choose(1, 1, 1, 1, 0) === 1);
    else if (n === 2) ok = (c.choose(1, 1, 1, 0, 0) === 1);
    else if (n === 3) ok = (c.choose(1, 1, 0, 0, 0) === 1);
    else if (n === 4) ok = (c.choose(1, 0, 0, 0, 0) === 1);
    else ok = false;                                  // n>=5：choose(0,0,0,0,0) 恒 0
    if (!ok) { c.it.rndFireNum = n - 1; return 0; }
    var fired = 0;
    if (c.what === 1) fired = c.force(c.slot + 1, 1);
    else if (c.what === 7) fired = c.force(c.slot - 1, 1);
    else {
      fired += c.force(c.slot - 1, 1);
      fired += c.force(c.slot + 1, 1);
    }
    return fired;
  }, { notes: "效果内 RndFireNum = 之前成功次数（宿主按 scr_TrackFire 时序在效果之后 +1，首发 0）；失败 n-1 被外层 +1 抵消 ⇒ 失败不推进；原版不随回合重置，宿主一致" });

  /* =======================================================================
   * 9. 安装
   * ===================================================================== */
  var INSTALLED = null;

  /**
   * 过渡方案入口（doc12 N-11）：按实例的基础 defId 跑 L1 效果，
   * 并在 ctx 上标 itemLevel=1 / upDefId / baseId，供基础实现内部分支使用。
   * 用于「S_ 形态尚未实现」时的回退；items_upgrade 的 fallback hook 与 makeFn 都走这里。
   */
  function runBase(slot, it) {
    var h = H();
    if (!h || !it) return 0;
    var spec = REG[it.defId];
    if (!spec) { log("runBase", it.defId, "基础实现缺失"); return 0; }
    var ctx = makeCtx(h, slot, it);
    ctx.itemLevel = 1;
    ctx.upDefId = it.upDefId;
    ctx.baseId = it.defId;
    log("runBase", it.defId, "升级态回退基础 L1（upDefId=" + it.upDefId + "）");
    return spec.run(ctx);
  }

  function makeFn(id) {
    var spec = REG[id];
    var fn = function (slot, it) {
      var h = H();
      if (!h || !it) return;
      try {
        tickShot(h);
        SLOT_FIRES[((slot | 0) + 1)] = (SLOT_FIRES[((slot | 0) + 1)] || 0) + 1;
        var ctx = makeCtx(h, slot, it);
        // 永久升级：效果在 items_upgrade（按 S_ id）；L2 表只服务 TempMutate，绝不在此引用
        if ((it.itemLevel | 0) >= 1 && it.upDefId) {
          var UP = global.NNF_ITEMS_UPGRADE;
          if (UP && typeof UP.fire === "function") {
            var upgraded = UP.fire(it.upDefId, slot, it);
            // undefined = items_upgrade 未接管该 S_（78/79 尚未实现）→ 过渡方案：回退基础 L1 效果
            if (upgraded !== undefined) return upgraded;
          }
          // doc12 N-11：75 个升级形态暂按「基础效果 + itemLevel/upDefId 标记」跑，
          // 数值不是原版 L2（原版 L2 是放大版），真正的 L2 仍需逐条实现 scr_L2_ItemEffect。
          ctx.itemLevel = 1;
          ctx.upDefId = it.upDefId;
          ctx.baseId = it.defId;
          log("upgrade", id, "S_ " + it.upDefId + " 未实现 → 回退基础 L1 效果（过渡方案 N-11）");
          return spec.run(ctx);
        }
        return spec.run(ctx);
      } catch (e) {
        it.failCount = (it.failCount | 0) + 1;
        log("error", id, (e && e.message) || String(e));
      }
    };
    fn.__itemsCore = id;   // 安装标记：集成人/测试可据此确认 legacy 已被覆盖
    return fn;
  }

  function install(h) {
    h = h || H();
    if (!h) return false;
    if (INSTALLED && INSTALLED.host === h) return true;
    var hooks = h.hooks && h.hooks.items;
    if (!hooks) throw new Error("items_core: host.hooks.items 缺失");
    var mods = (global.NNF && global.NNF.modules && global.NNF.modules.items) || null;
    for (var i = 0; i < IDS.length; i++) {
      var id = IDS[i];
      if (!REG[id]) throw new Error("items_core: 未定义 id " + id);
      var fn = makeFn(id);
      hooks["i" + id] = fn;                 // 覆盖 legacy（fireItem 优先读这张表）
      if (mods) mods[id] = fn;              // 同时登记到 NNF.modules.items 备用路径
    }
    INSTALLED = { host: h, at: Date.now() };
    /* P1 阻塞 #3：回合累计 PegsHit 的事件源（幂等：同一 host 重复 install 不叠加） */
    if (h.bus && h.bus.on) {
      if (h.bus.off) h.bus.off("PegPop", onPegPop);
      h.bus.on("PegPop", onPegPop);
    }
    log("install", "", "36 items installed");
    return true;
  }

  /* =======================================================================
   * 10. 导出 + 自动安装
   *    优先走 NNF.define（若未来宿主实现）；否则宿主已就绪则立即装；
   *    都没有则挂到 NNF.pending，由 boot 后调用。
   * ===================================================================== */
  var API = {
    name: CORE,
    version: VERSION,
    ids: IDS.slice(),
    specs: REG,
    l2: L2,
    install: install,
    isInstalled: function () { return !!INSTALLED; },
    pairOf: function (id) { return pairOf(H(), id); },
    upgrade: function (slot0) { return upgradeItem(H(), slot0); },
    upgradeItem: function (slot0) { return upgradeItem(H(), slot0); },   // brief 指定名（与 upgrade 同实现）
    runBase: runBase,   // 升级态未实现 S_ 的过渡回退：跑基础 L1 效果（doc12 N-11）
    mutate: function (slot0, newId, temp) { return mutateItem(H(), slot0, newId, !!temp); },
    forceTrigger: function (slot0, times) { return forceTrigger(H(), slot0, times); },
    baseNum: baseNum,
    augmentOf: augmentOf,
    defineL2: defineL2,
    log: function () { return LOG.slice(); },
    clearLog: function () { LOG.length = 0; return true; },
    resetRuntime: resetRuntime,
    restoreTempMutates: function () { return restoreTempMutates(H()); },
    fidelity: function () {
      var out = { exact: [], approx: [] };
      for (var i = 0; i < IDS.length; i++) {
        var s = REG[IDS[i]];
        (s.fidelity === "exact" ? out.exact : out.approx).push(IDS[i]);
      }
      return out;
    }
  };

  global.NNF_ITEMS_CORE = API;
  if (global.NNF) global.NNF.itemsCore = API;

  if (global.NNF && typeof global.NNF.define === "function") {
    global.NNF.define(CORE, {
      version: VERSION,
      ids: IDS.slice(),
      setup: function (host) { return install(host); }
    });
    if (H()) install(H());
  } else if (H()) {
    install(H());
  } else {
    global.NNF = global.NNF || {};
    global.NNF.pending = global.NNF.pending || [];
    global.NNF.pending.push(function (host) { return install(host); });
  }

})(typeof window !== "undefined" ? window : this);
