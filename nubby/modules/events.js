/* ============================================================================================
 * events.js — 事件轮（TIMELINE type 2 = 神秘事件）1:1 复刻
 *
 * 原版事实来源（反编译 /tmp/nnf_dump/CodeEntries/，均已写入 docs/reference/nubby-events-facts.md）：
 *   - gml_Object_obj_EventMGMT_Create_0.gml     事件定义表（名称 key / 附魔 id / Zone / Endless）
 *   - gml_Object_obj_EventMGMT_Alarm_3.gml      选择逻辑（Zone 过滤 → 洗牌 → 随机 → 排除上一轮）
 *   - gml_Object_obj_EventPrompt_Create_0.gml   弹窗初始字段（970,1284 → 560 上浮）
 *   - gml_Object_obj_EventPrompt_Step_0.gml     滑入 y += (560-y)/6、遮罩 alpha +0.05 clamp 0.5
 *   - gml_Object_obj_EventPrompt_Draw_0.gml     弹窗贴图 / 事件名 / Click 文案 / 主题色遮罩
 *   - gml_Object_obj_EventPrompt_Destroy_0.gml  真正的效果：22 格筛「有钉 / 未 pop / 无附魔」→ 批量附魔
 *
 * 职责边界：
 *   - 本模块只接管 TIMELINE type 2（神秘事件，一局 12 次：7/12/17、27/32/37、47/52/57、67/72/77）。
 *   - type 3（Boss 事件）仍由 modules/bosses.js 的 sync()/start() 处理；本模块不重复实现。
 *   - 附魔引擎不重写：调用 NNF.bosses.attach(peg, enchId, {arg2:0})，清理靠 enterRound 的 onRoundStart→detachAll。
 *
 * 宿主接线（index.html 共 6 行，全部带【事件轮】注释）：
 *   <script src="modules/events.js"></script>
 *   enterRound() 里 type===2 → NNF.events.markRound(S.round, S.zone)
 *   stepFrame()  里 → NNF.events.tick()
 *   draw()       里 → NNF.events.draw({ctx,art,bmp,sheet,sfx})
 *   startGame()  里 → NNF.events.reset()
 * ============================================================================================ */
(function (NNF) {
  "use strict";
  if (!NNF) return;

  var MOD = "events";
  var VERSION = "1.0.0";

  /* ------------------------------------------------------------------------------------------
   * 1. 事件定义表（原版 obj_EventMGMT_Create_0.gml 1:1）
   * ------------------------------------------------------------------------------------------
   * myst : MystEv[1..12]（specialevent_name1..12）
   * boss : BossEv[1..7]=bossevent_name1..7、[8..10]=finalbossevent_name1..3、[11]=bossevent_name8
   * EnchID -1 = 不附魔（最终 Boss / 不可达事件）
   * amount  = 附魔几颗钉（Destroy_0 各 case 的 _Amt）；SE6 是 round(场上钉数/4)
   */
  var MYSTERY_EVENTS = [
    { id: 1,  key: "specialevent_name1",  name: "Mayhem!",            zone: 2, endless: true,  enchId: 9,  amount: 4, color: "#FF751A" },
    { id: 2,  key: "specialevent_name2",  name: "Gold Rush!",         zone: 1, endless: true,  enchId: 1,  amount: 3, color: "#FFFF33" },
    { id: 3,  key: "specialevent_name3",  name: "Numbermania!",       zone: 4, endless: true,  enchId: 7,  amount: 2, color: "#79FF4D" },
    { id: 4,  key: "specialevent_name4",  name: "Sneaky Snipers!",    zone: 1, endless: true,  enchId: 4,  amount: 2, color: "#389466" },
    { id: 5,  key: "specialevent_name5",  name: "Don't Touch Me!",    zone: 4, endless: true,  enchId: 10, amount: 4, color: "#8080FF" },
    { id: 6,  key: "specialevent_name6",  name: "Say Cheese!",        zone: 3, endless: true,  enchId: 14, amount: "round(live/4)", color: "#FF66FF" },
    { id: 7,  key: "specialevent_name7",  name: "M.O.A.P.",           zone: 2, endless: true,  enchId: 3,  amount: 1, color: "#1A8CFF" },
    { id: 8,  key: "specialevent_name8",  name: "Psychic Link!",      zone: 2, endless: true,  enchId: 16, amount: 3, color: "#FF00FF" },
    { id: 9,  key: "specialevent_name9",  name: "Booger Party!",      zone: 3, endless: true,  enchId: 17, amount: 4, color: "#00FF00" },
    // SE10–12：文案为空、Zone=-1、Destroy_0 无 case ⇒ 正常一局不可达（保留数据结构，选池永不命中）
    { id: 10, key: "specialevent_name10", name: "",                   zone: -1, endless: false, enchId: 1,  amount: 0, color: "#FFFFFF" },
    { id: 11, key: "specialevent_name11", name: "",                   zone: -1, endless: false, enchId: 1,  amount: 0, color: "#FFFFFF" },
    { id: 12, key: "specialevent_name12", name: "",                   zone: -1, endless: false, enchId: 1,  amount: 0, color: "#FFFFFF" }
  ];

  var BOSS_EVENTS = [
    { id: 1,  key: "bossevent_name1",       name: "Bedrock Bash!",     zone: 3, endless: true,  enchId: 2,  amount: 5, color: "#7A7A52" },
    { id: 2,  key: "bossevent_name2",       name: "Pessimism!",        zone: 3, endless: true,  enchId: 5,  amount: 4, color: "#6600CC" },
    { id: 3,  key: "bossevent_name3",       name: "Shell Shocked!",    zone: 2, endless: true,  enchId: 8,  amount: 3, color: "#8585AD" },
    { id: 4,  key: "bossevent_name4",       name: "Ouch! You Prick!",  zone: 1, endless: true,  enchId: 12, amount: 2, color: "#558000" },
    { id: 5,  key: "bossevent_name5",       name: "Power Outage!",     zone: 1, endless: true,  enchId: 13, amount: 4, color: "#2D5986" },
    { id: 6,  key: "bossevent_name6",       name: "Holiday Cheer!",    zone: 2, endless: true,  enchId: 18, amount: 1, color: "#80BFFF" },
    { id: 7,  key: "bossevent_name7",       name: "I've Been Robbed!", zone: 3, endless: true,  enchId: 19, amount: 1, color: "#FF6600" },
    { id: 8,  key: "finalbossevent_name1",  name: "Apocalypse!",       zone: 4, endless: false, enchId: -1, amount: 0, color: "#801A00", final: 1 },
    { id: 9,  key: "finalbossevent_name2",  name: "Go To Hell!",       zone: -1, endless: false, enchId: -1, amount: 0, color: "#E65C00", final: 2 },
    { id: 10, key: "finalbossevent_name3",  name: "Tony!?!?",          zone: 4, endless: false, enchId: -1, amount: 0, color: "#0000FF", final: 3 },
    { id: 11, key: "bossevent_name8",       name: "Empty boss name",   zone: -1, endless: false, enchId: -1, amount: 0, color: "#7A7A52" }
  ];

  // 附魔 id → spr_Ench_<obj> 贴图名（assets/original/Sprites 实测，19 种）
  var ENCH_OBJ = [
    null, "GNugget", "Bedrock", "HydroBomb", "Ghillie", "Negative",
    "Electron", "Crazy", "Husk", "Nitro", "Blowfish",
    "Nucleus", "Spikey", "Circuit", "Smiley", "Mutant",
    "Psychic", "Booger", "SnowGlobe", "Burglar"
  ];

  // 事件轮弹窗规格（§5 实证）
  var PROMPT_X = 970;             // obj_EventMGMT_Alarm_3.gml:139 instance_create_depth(970,1284,...)
  var PROMPT_Y_HIDDEN = 1284;
  var PROMPT_Y_SHOWN = 560;       // Step_0.gml:1-5 y += (560-y)/6，60 帧收敛
  var PROMPT_W = 547, PROMPT_H = 454;
  var SLIDE_FRAMES = 60;          // Create alarm_set(0,60)
  var ALPHA_STEP = 0.05, ALPHA_MAX = 0.5;
  var MASK_X0 = 606, MASK_Y0 = 272, MASK_X1 = 1285, MASK_Y1 = 1080;

  /* ------------------------------------------------------------------------------------------
   * 2. 宿主/状态
   * ------------------------------------------------------------------------------------------ */
  function host() { return NNF.host || null; }
  function stateOf(G) {
    G.mods = G.mods || {};
    if (!G.mods.events) {
      G.mods.events = {
        active: null,       // { ev, side, round, zone, y, t, phase, alpha, hover }
        pending: null,      // enterRound 留下的待启动（下一帧 tick 消费）
        done: {},           // round → true（本轮事件已处理，防 ?round= 重复弹）
        lastMystId: 0,      // RecentSpEv（不连续重复）
        lastBossId: 0,      // RecentBEv
        lastApplied: null,  // 最近一次效果快照（测试/审计用）
        bolts: []           // 【附魔飞弹】在飞的 obj_EnchanterBolt 列表（见 §2.1）
      };
    }
    if (!G.mods.events.bolts) G.mods.events.bolts = [];   // 兼容旧状态对象（快照/测试恢复）
    return G.mods.events;
  }
  function rnd() {
    var h = host();
    if (h && h.rng && typeof h.rng.next === "function") return h.rng.next();
    return Math.random();
  }
  /* ------------------------------------------------------------------------------------------
   * 2.1 附魔飞弹（obj_EnchanterBolt）
   * ------------------------------------------------------------------------------------------
   * 原版事实（反编译原文，全部逐行核对过）：
   *   Create_0 ：EnchantBoltBoss/TargetPeg/TargetEnch 初始化、alarm_set(0,1)、image_speed=0、image_index=0
   *   Alarm_0  ：TargetEnch = instance_position(TargetPeg.x, TargetPeg.y, obj_ParEnchant)（延迟 1 帧绑图标实例）
   *   Step_0   ：:2   image_angle = point_direction(x,y,TargetPeg.x,TargetPeg.y)
   *              :4-5 y += ((TargetPeg.y - y) / 4); x += ((TargetPeg.x - x) / 4)   ← 指数收敛，不是匀速
   *              :8   scr_Part_Enchanter(scr_PartAmt(5), EnchantBoltBoss)          ← 每帧拖尾
   *              :12  position_meeting(x,y,TargetPeg)                              ← 命中判定
   *              :16  TargetEnch.sprite_index = EnchantSpr[MyEnchantID]            ← 这才点亮
   *              :19  audio_play_sound(au_PegHit, 1, 0, 1, irandom_range(-1,-30), 2)  ← pitch 2
   *              :20  scr_Part_Fireworks(scr_PartAmt(20))
   *              :21   instance_destroy()
   *              :31-36 Boss 分支（scr_Part_ColFireworks(scr_PartAmt(20), 255)）
   *   Destroy_0：若是最后一枚飞弹 ⇒ 建 obj_SafetyGridRefresh（灰盒无 safety grid 机制，未实现，已登记）
   *   创建位置 ：instance_create_layer(irandom_range(524,1380), irandom_range(-150,0), "Prompts", ...)
   *              obj_EventPrompt_Destroy_0.gml:65,89,113,...,382 共 20 处完全一致
   *   sprite   ：obj_EnchanterBolt 在 data.win objects 表里的默认 sprite = spr_TrajectoryEnd
   *              （UTMT @@OBJ 实测 32×32 / 2 帧 / origin 16,16；无 Draw 事件 ⇒ GM 默认 draw_self）
   *              代码里没有任何 sprite_index 赋值 + Create_0 设 image_index=0 ⇒ 恒显白色第 0 帧
   *              灰盒贴图 = assets/sprites/spr_TrajectoryEnd_0.png（朝右的三角箭头）
   * ------------------------------------------------------------------------------------------ */
  var BOLT_SPRITE = "spr_TrajectoryEnd_0.png";
  var BOLT_W = 32, BOLT_H = 32;          // spr_TrajectoryEnd 原始尺寸
  var BOLT_SPAWN_X = [524, 1380];        // irandom_range(524,1380) 含两端
  var BOLT_SPAWN_Y = [-150, 0];          // irandom_range(-150,0) 含两端
  var BOLT_CONV = 4;                     // Step_0:4-5 每帧收敛 1/4
  var BOLT_TRAIL = 5;                    // Step_0:8  scr_PartAmt(5)
  var BOLT_FIREWORK = 20;                // Step_0:20 scr_PartAmt(20)
  // 命中判定：原版 position_meeting(x,y,TargetPeg) = 飞弹**中心点**是否落入目标 obj_Peg 的 bbox。
  //   obj_Peg 默认 sprite = spr_3DPegBase（75×72 / origin 37,36），UTMT @@PEG 实测 bbox 相对 origin =
  //   left -35 / right +36 / top -36 / bottom +35。
  var PEG_BBOX = { l: 35, r: 36, t: 36, b: 35 };
  // 【推导，非原版】原版没有超时：指数收敛必然进 bbox；目标钉真被销毁时 Step_0 的 else 分支自毁，
  //   再由 obj_ParEnchant_Alarm_3（3 帧后场上无飞弹 ⇒ 点亮）兜底。灰盒补一个宽松超时（240 帧 = 4s），
  //   只为防止「数值异常导致永久不命中」把整局卡在空框；正常路径 12~15 帧命中，永不触发。
  var BOLT_TIMEOUT = 240;

  // 表现层独立随机流：原版这里消耗的是 GM 全局随机流（irandom_range / part_* 内部随机），
  //   灰盒若走主 rnd() 会漂移 ?seed= 的棋盘/云/商店序列（破既有金标断言）。
  //   宿主 index.html:333 提供 fxRnd()（seed 派生的独立流）⇒ 优先用它，取不到才退回主 rnd()。
  function fxrnd() {
    if (typeof fxRnd === "function") return fxRnd();
    return rnd();
  }
  function irange(a, b) { return a + Math.floor(fxrnd() * (b - a + 1)); }   // GM irandom_range（含两端）
  function partEmitGlobal(kind, x, y, n, col) {
    try {
      if (typeof window !== "undefined" && typeof window.partEmit === "function") {
        window.partEmit(kind, x, y, n, col, 0, (typeof fxRnd === "function") ? fxRnd : null);
        return true;
      }
    } catch (e) { }
    return false;
  }
  function boltHits(b, p) {
    return (b.x >= p.x - PEG_BBOX.l && b.x <= p.x + PEG_BBOX.r &&
            b.y >= p.y - PEG_BBOX.t && b.y <= p.y + PEG_BBOX.b);
  }
  function timelineOf() {
    var h = host();
    return (h && h.constants && h.constants.TIMELINE) || [];
  }
  function typeOf(round) {
    var tl = timelineOf();
    return tl[round] || 0;
  }

  /* ------------------------------------------------------------------------------------------
   * 3. 选择逻辑（Alarm_3.gml）
   * ------------------------------------------------------------------------------------------ */
  // 原版：global.Zone != 5 时按数组 zone == global.Zone 过滤；Zone==5（Endless）用 endless 表。
  function candidatePool(side, zone) {
    var list = side === "boss" ? BOSS_EVENTS : MYSTERY_EVENTS;
    var out = [];
    for (var i = 0; i < list.length; i++) {
      var e = list[i];
      if (zone >= 5) { if (e.endless) out.push(e); }
      else if (e.zone === zone && e.zone > 0) out.push(e);
    }
    return out;
  }

  // ds_list_shuffle 等价：用宿主 RNG 的 Fisher-Yates
  function shuffle(list) {
    var a = list.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(rnd() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  function pickFrom(side, zone, lastId) {
    var pool = candidatePool(side, zone);
    if (!pool.length) return null;
    var shuffled = shuffle(pool);
    // do { 取一个 } until (≠ Recent)；池内只有 1 个时直接取
    var alt = [];
    for (var i = 0; i < shuffled.length; i++) if (shuffled[i].id !== lastId) alt.push(shuffled[i]);
    var use = alt.length ? alt : shuffled;
    return use[Math.floor(rnd() * use.length)];
  }

  function pickMystery(zone) {
    var st = host() ? stateOf(host().state) : null;
    return pickFrom("myst", zone, st ? st.lastMystId : 0);
  }
  function pickBossEvent(zone) {
    var st = host() ? stateOf(host().state) : null;
    return pickFrom("boss", zone, st ? st.lastBossId : 0);
  }

  /* ------------------------------------------------------------------------------------------
   * 4. 落点算法（Destroy_0.gml:5-40 的 _ValidList）
   * ------------------------------------------------------------------------------------------
   * 原版筛：obj_LvlMGMT.Grid[i] > 0（格子有钉）&& GridInst[i].ImEmpty == false
   *         && instance_position(x,y,obj_ParEnchant) == -4（没有已挂附魔）
   * 灰盒对应：!p.pop（未 pop）&& (p.base >= 1 || p.temp)（永久钉或临时钉）&& !p.ench
   * 【推导】灰盒 choosePegs 只取 base>=1；事件轮按原版「含临时钉」放宽（facts §9-8 标注为推导）。
   */
  function eventCandidates(G) {
    var out = [];
    for (var i = 0; i < G.pegs.length; i++) {
      var p = G.pegs[i];
      if (!p) continue;
      if (p.pop) continue;
      if (!(p.base >= 1 || p.temp)) continue;
      if (p.ench) continue;
      out.push(p);
    }
    return out;
  }

  function amountOf(ev, G) {
    if (typeof ev.amount === "function") return ev.amount(G);
    if (ev.amount === "round(live/4)") {
      var live = 0;
      for (var i = 0; i < G.pegs.length; i++) if (G.pegs[i] && !G.pegs[i].pop) live += 1;
      return Math.round(live / 4);            // GML round 是四舍五入
    }
    return ev.amount | 0;
  }

  /* ------------------------------------------------------------------------------------------
   * 5. 效果执行（Destroy_0 的 case 段）
   * ------------------------------------------------------------------------------------------ */
  function applyEvent(ev, round) {
    var h = host();
    if (!h || !ev) return { ok: false, reason: "NO_HOST" };
    var G = h.state;
    var st = stateOf(G);
    var res = { ok: true, evId: ev.id, name: ev.name, enchId: ev.enchId, requested: 0, attached: 0, pegs: [], skipped: 0 };
    if (ev.enchId < 0 || !(ev.amount > 0 || typeof ev.amount === "function" || ev.amount === "round(live/4)")) {
      res.ok = false; res.reason = "NO_ENCHANT"; res.requested = 0;
      st.lastApplied = res;
      return res;
    }
    var count = amountOf(ev, G);
    res.requested = count;
    if (count <= 0) { res.ok = false; res.reason = "ZERO_AMOUNT"; st.lastApplied = res; return res; }

    // 【附魔飞弹】原版 Destroy_0 的每一处都是「建飞弹 + 绑 TargetPeg + scr_EnchantPeg(peg, id, 0)」三连：
    //   飞弹创建的同时钉上已经挂了**空附魔框**（spr_EmptyEnch），真图标要等飞弹命中才换
    //   （obj_EnchanterBolt_Step_0.gml:16）。所以这里 attach(arg2:0) 之后为每颗成功的钉建一枚飞弹，
    //   点亮的跃迁移到命中帧（boltLand），不再有固定帧数延迟。
    var cand = shuffle(eventCandidates(G));
    var take = Math.min(count, cand.length);
    var revealPegs = [];          // 本批成功挂上附魔的 peg 对象（飞弹目标）
    for (var i = 0; i < take; i++) {
      var p = cand[i];
      // 原版 scr_EnchantPeg(peg, id, 0)：arg2=0 ⇒ 先只上「空附魔框」，EnchanterBolt 命中后才显图标。
      var r = null;
      try { r = NNF.bosses.attach(p, ev.enchId, { arg2: 0 }); } catch (e) { r = null; }
      if (r && r.ok) { res.attached += 1; res.pegs.push(r.peg); revealPegs.push(p); }
      else res.skipped += 1;
    }
    if (revealPegs.length) spawnBolts(G, st, revealPegs, ev.enchId);
    if (!res.attached) { res.ok = false; res.reason = "NO_VALID_PEG"; }
    st.lastApplied = res;
    if (NNF.bosses && typeof NNF.bosses.logEvent === "function") {
      try { NNF.bosses.logEvent("EVENT_APPLY", { id: ev.id, round: round || G.round, attached: res.attached }); } catch (e) { }
    }
    return res;
  }

  /* ------------------------------------------------------------------------------------------
   * 5.1 附魔飞弹的建 / 走 / 命中 / 画
   * ------------------------------------------------------------------------------------------ */
  // 每颗目标钉一枚（obj_EventPrompt_Destroy_0.gml 20 处都是「一钉一弹」，不是一次全亮）
  function spawnBolts(G, st, pegs, enchId) {
    st.bolts = st.bolts || [];
    for (var i = 0; i < pegs.length; i++) {
      var p = pegs[i];
      if (!p || !p.enchState) continue;
      var pi = (G.pegs && G.pegs.indexOf) ? G.pegs.indexOf(p) : -1;
      if (pi < 0) continue;
      st.bolts.push({
        x: irange(BOLT_SPAWN_X[0], BOLT_SPAWN_X[1]),   // irandom_range(524,1380)
        y: irange(BOLT_SPAWN_Y[0], BOLT_SPAWN_Y[1]),   // irandom_range(-150,0)
        tx: p.x, ty: p.y,                              // TargetPeg（每帧重读，见 stepBolts）
        pi: pi,                                        // 目标 peg 在 G.pegs 里的下标
        enchId: enchId, boss: false,                   // 灰盒 BOSS_EVENTS 走 bosses.js，这里恒 boss=0
        t: 0
      });
    }
  }

  // obj_EnchanterBolt_Step_0.gml 1:1（移动/拖尾/命中三段顺序与原版一致：先移动再判定）
  function stepBolts(G, st) {
    if (!st.bolts || !st.bolts.length) return;
    var keep = [];
    for (var i = 0; i < st.bolts.length; i++) {
      var b = st.bolts[i];
      var p = (b.pi >= 0 && G.pegs) ? G.pegs[b.pi] : null;
      // Step_0:1 / :47 —— instance_exists(TargetPeg) 为假 ⇒ 自毁（灰盒 pegs 是定长格子，正常不会发生）
      if (!p || !p.enchState) continue;
      // Step_0:4-5 —— 指数收敛（每帧 1/4，不是匀速；首帧位移最大，之后按 3/4 衰减）
      b.x += (p.x - b.x) / BOLT_CONV;
      b.y += (p.y - b.y) / BOLT_CONV;
      b.tx = p.x; b.ty = p.y;
      b.t += 1;
      // Step_0:8 —— 每帧 scr_Part_Enchanter(scr_PartAmt(5), EnchantBoltBoss)
      partEmitGlobal(b.boss ? "enchboss" : "ench", b.x, b.y, BOLT_TRAIL, 0);
      // Step_0:12 —— position_meeting(x,y,TargetPeg)
      if (boltHits(b, p)) { boltLand(b, p, false); continue; }
      // 兜底（见 BOLT_TIMEOUT 注释）：正常路径永不触发
      if (b.t >= BOLT_TIMEOUT) { boltLand(b, p, true); continue; }
      keep.push(b);
    }
    st.bolts = keep;
  }

  // Step_0:16-21（Boss :31-36）：命中才把空框换成真图标 + 音效 pitch 2 + 烟花 + 自毁
  function boltLand(b, p, timeout) {
    if (p && p.enchState) p.enchState.visible = true;
    if (timeout) return;                            // 超时兜底只点亮，不假装命中（不播音效/烟花）
    try {
      if (typeof window !== "undefined" && typeof window.sfx === "function") {
        /* obj_EnchanterBolt_Step_0.gml:19（Boss 分支 :34 同构）：
             audio_play_sound(au_PegHit, 1, 0, 1, irandom_range(-1, -30), 2)
           第 5 参 = audio **offset**（秒），不是 pitch；第 6 参才是 pitch(=2)。
           GM 的 irandom_range(a,b) 自动交换上下界 ⇒ 取 [-30,-1] 的整数，均匀。
           ★ 随机源用 rnd()（= host().rng.next = 宿主 index.html:330 的 rnd() = 主随机流 _nnfRand），
             与 GM 全局随机流同义 —— 原版这里消耗的就是 GM 全局流，故不用 fxrnd()（那是表现层独立流）。
             已核实 host.rng.next 与宿主 rnd 是**同一个函数**（index.html:6177 `rng: { next: rnd, … }`），
             故 rnd() 在 headless 与真实浏览器下都走同一条可播种流（?seed= 可复现）。
           超出浏览器能力的部分：offset 若为负，index.html 的 sfx() 用 Math.max(0, ofs) clamp 兜底
             （GM 负 offset 运行时语义未证实，见 sfx() 内注释与 09c 报告 §7）。 */
        window.sfx("au_PegHit", 1, 2, -1 - Math.floor(rnd() * 30));
      }
    } catch (e) { }
    // scr_Part_Fireworks(scr_PartAmt(20)) / Boss：scr_Part_ColFireworks(scr_PartAmt(20), 255)
    partEmitGlobal(b.boss ? "col" : "fw", b.x, b.y, BOLT_FIREWORK, b.boss ? 0x0000ff : 0);
  }

  // obj_EnchanterBolt 无 Draw 事件 ⇒ GM draw_self：按 sprite 原始尺寸 32×32 居中 + image_angle 旋转。
  //   sprite 朝右（+x），canvas 的 ctx.rotate 以屏幕顺时针为正 ⇒ 直接用 atan2(dy,dx)。
  function drawBolts(api, G, st) {
    if (!api || !api.art || !st.bolts || !st.bolts.length) return;
    for (var i = 0; i < st.bolts.length; i++) {
      var b = st.bolts[i];
      var p = (b.pi >= 0 && G.pegs) ? G.pegs[b.pi] : null;
      var tx = p ? p.x : b.tx, ty = p ? p.y : b.ty;
      api.art(BOLT_SPRITE, b.x, b.y, BOLT_W, BOLT_H, 1, Math.atan2(ty - b.y, tx - b.x));
    }
  }

  /* ------------------------------------------------------------------------------------------
   * 6. 弹窗生命周期
   * ------------------------------------------------------------------------------------------ */
  function start(round, zone) {
    var h = host();
    if (!h) return false;
    var G = h.state;
    if (!G || !G.pegs) return false;
    var st = stateOf(G);
    if (st.active) return true;
    round = round || G.round;
    if (typeOf(round) !== 2) return false;          // 本模块只接管 type 2
    var z = (zone == null) ? (G.zone || 1) : zone;
    var ev = pickMystery(z);
    if (!ev) return false;
    st.active = {
      ev: ev, side: "myst", round: round, zone: z,
      y: PROMPT_Y_HIDDEN, t: 0, phase: "slide", alpha: 0, hover: false
    };
    st.pending = null;
    st.done[round] = true;
    st.lastMystId = ev.id;                          // RecentSpEv（原版只在 SpecifyId 分支写；灰盒按「不连续重复」意图补）
    G.scene = "event";
    return true;
  }

  function markRound(round, zone) {
    var h = host();
    if (!h) return false;
    var st = stateOf(h.state);
    st.pending = { round: round, zone: zone };
    return true;
  }

  function confirm() {
    var h = host();
    if (!h) return false;
    var G = h.state;
    var st = stateOf(G);
    var a = st.active;
    if (!a) return false;
    applyEvent(a.ev, a.round);
    st.active = null;
    if (G.scene === "event") G.scene = "aim";
    try { if (typeof window !== "undefined" && typeof window.sfx === "function") window.sfx("au_ButtonPress", 1); } catch (e) { }
    return true;
  }

  function reset() {
    var h = host();
    if (!h || !h.state) return false;
    var G = h.state;
    G.mods = G.mods || {};
    G.mods.events = {
      active: null, pending: null, done: {}, lastMystId: 0, lastBossId: 0, lastApplied: null, bolts: []
    };
    if (G.scene === "event") G.scene = "aim";
    return true;
  }

  /* ------------------------------------------------------------------------------------------
   * 7. 每帧推进（Step_0.gml）
   * ------------------------------------------------------------------------------------------ */
  function tick() {
    var h = host();
    if (!h) return;
    var G = h.state;
    if (!G) return;
    if (G.paused) return;                 // 暂停时弹窗冻结（与原版全局暂停一致；恢复后继续滑入）
    var st = stateOf(G);

    // 【附魔飞弹】先推进在飞的飞弹 —— 必须放在 `if (!st.active) return` **之前**：
    //   弹窗确认后 st.active 立刻置 null，但飞弹还要飞 12~15 帧才命中（原版 bolt 是独立实例，与弹窗无关）。
    stepBolts(G, st);

    if (!st.active) {
      // ① enterRound 记录的待启动：只在「同一轮 + 瞄准态」消费（自动化 run() 在 launch 前不 step，天然跳过）
      if (st.pending && st.pending.round === G.round && G.scene === "aim") {
        var pz = st.pending.zone;
        st.pending = null;
        start(G.round, pz);
      }
      // ② ?round=7 直达兜底：没有 pending 也把事件轮补开（真实浏览器第一帧即触发）
      if (!st.active && !st.pending && G.scene === "aim" && !st.done[G.round] && typeOf(G.round) === 2) {
        start(G.round, G.zone);
      }
      if (!st.active) return;
    }

    var a = st.active;
    a.t += 1;
    if (a.t <= SLIDE_FRAMES) {
      a.y = Math.round(a.y + (PROMPT_Y_SHOWN - a.y) / 6);   // Step_0.gml:1-5
    } else {
      a.y = PROMPT_Y_SHOWN;
      a.phase = "wait";
    }
    a.alpha = Math.min(ALPHA_MAX, a.alpha + ALPHA_STEP);    // Step_0.gml:6-7
  }

  /* ------------------------------------------------------------------------------------------
   * 8. 绘制（Draw_0.gml + Draw_64 的最小可验收子集）
   * ------------------------------------------------------------------------------------------
   * api = { ctx, art, bmp, sheet, sfx }，全部由 index.html 的 draw() 传入（宿主 const 不挂 window）。
   */
  // 【层级修正】原版层级：钉底 → 3D 钉体 → 附魔图标 → 钉数字（数字永远最上，obj_Peg 系在
  //   obj_DrawMGMT 里后画）。所以图标必须由宿主在「钉体之后、数字之前」调用。
  //   尺寸：obj_Enchant_GNugget 等无 Draw 事件 ⇒ draw_self 按 sprite 原始尺寸 84×86（不是 72×74）。
  var ENCH_W = 84, ENCH_H = 86;
  function drawEnchantAt(api, p) {
    var h = host();
    if (!h || !h.state || !api || typeof api.art !== "function") return;
    var G = h.state;
    if (G.scene !== "aim" && G.scene !== "ball" && G.scene !== "event") return;
    if (!p || p.pop || !p.enchId) return;
    var obj = ENCH_OBJ[p.enchId];
    if (!obj) return;
    // 【口径统一 D12-4 / N-5】visible !== true → 不画图标（钉数字由宿主照常画在其上）。
    //   原版 arg2=0 时画的是 spr_EmptyEnch（64×64 全透明），视觉上等价于不画；
    //   Boss 路径永久 false，事件轮路径 24 帧后置 true（延迟点亮）。
    if (!p.enchState || p.enchState.visible !== true) return;
    api.art("spr_Ench_" + obj + "_0.png", p.x, p.y, ENCH_W, ENCH_H, 0.95);
  }
  function drawEnchantIcons(api) {
    var h = host();
    if (!h || !h.state) return;
    var G = h.state;
    for (var i = 0; i < G.pegs.length; i++) drawEnchantAt(api, G.pegs[i]);
  }

  function draw(api) {
    var h = host();
    if (!h || !h.state) return;
    var G = h.state;
    var st = stateOf(G);

    // 【层级修正】场上附魔图标不再由本模块 draw 统一画（那会盖住钉数字）。
    //   宿主 drawPegs 在每颗钉的「钉体之后、数字之前」调用 drawEnchantAt(api, p)。
    if (!api) return;
    // 【附魔飞弹】在飞的飞弹本体（原版 obj_EnchanterBolt 无 Draw 事件 ⇒ draw_self）。
    //   必须放在弹窗早退**之前**：确认后 st.active 已置 null，但飞弹还在飞，宿主仍要本模块把它画出来。
    drawBolts(api, G, st);
    var a = st.active;
    if (!a) return;

    // ① 主题色遮罩（Draw_0.gml:1-7/132）：draw_rectangle(606,272,1285,1080) + PromptBGAlp
    if (api.ctx) {
      try {
        var c = api.ctx;
        c.save();
        c.globalAlpha = a.alpha;
        c.fillStyle = a.ev.color;
        c.fillRect(MASK_X0, MASK_Y0, MASK_X1 - MASK_X0, MASK_Y1 - MASK_Y0);
        c.restore();
      } catch (e) { }
    }

    var x = PROMPT_X, y = a.y;
    // ② 弹窗本体：spr_SpecRndPrompt 6 帧 / speed 15（6/15≈每 4 逻辑帧一帧）
    var pf = Math.floor(a.t / 4) % 6;
    if (api.art) api.art("spr_SpecRndPrompt_" + pf + ".png", x, y, PROMPT_W, PROMPT_H, 1);
    // ③ 两侧火箭火焰：spr_RocketFlame 3 帧 / 12fps（Alarm_3 每 5 帧 FlameFrame+1）
    var ff = Math.floor(a.t / 5) % 3;
    if (api.art) {
      api.art("spr_RocketFlame_" + ff + ".png", x - 187, y + 223, 57, 101, 1);
      api.art("spr_RocketFlame_" + ff + ".png", x + 150, y + 223, 57, 101, 1);
    }
    // ④ 事件名（居中 / 带引号）：fnt_PegNum @ (x-22, y-25)，type0 颜色 #0052CC
    if (api.bmp) {
      api.bmp("fnt_PegNum", '"' + a.ev.name + '"', x - 22, y - 25, "#0052CC", "center", "middle");
      // ⑤ Click 文案：fnt_ComicSansMedLarge 白字 @ (x-22, y+175)
      api.bmp("fnt_ComicSansMedLarge", "Click to begin!", x - 22, y + 175, "#FFFFFF", "center", "middle");
    }
    // ⑥ 附魔预览：spr_EvPegPrevBG 100×100 @ (x-22, y+60) + 附魔图标
    if (a.ev.enchId > 0) {
      if (api.art) {
        api.art("spr_EvPegPrevBG_0.png", x - 22, y + 60, 100, 100, 1);
        var obj = ENCH_OBJ[a.ev.enchId];
        if (obj) api.art("spr_Ench_" + obj + "_0.png", x - 22, y + 60, 84, 86, 1);
      }
      // ⑦ 附魔类型小牌 spr_Sub_EvPegType（EvPromptType 0/1/2）；位置为推导（Draw_64 未给绝对坐标）
      if (api.art) api.art("spr_Sub_EvPegType_0.png", x - 22, y + 130, 124, 26, 1);
    }
  }

  /* ------------------------------------------------------------------------------------------
   * 9. 输入（点击 / Space / Enter 确认）
   * ------------------------------------------------------------------------------------------
   * 弹窗期间 scene="event"：宿主 onMouseDown 的 aim 分支与 launch() 都不会触发，点击不会穿透。
   * capture=false 保证宿主监听先跑（此时 scene="event" 无动作），再由本模块确认。
   */
  var bound = false;
  function activeWait() {
    var h = host();
    if (!h || !h.state) return null;
    if (h.state.paused) return null;      // 暂停菜单打开时不响应确认点击/按键（防误触）
    var st = stateOf(h.state);
    var a = st.active;
    return (a && a.phase === "wait") ? a : null;
  }
  function onDocDown(e) {
    if (!activeWait()) return;
    if (e && e.button != null && e.button !== 0) return;
    confirm();
  }
  function onKeyDown(e) {
    if (!activeWait()) return;
    var code = (e && (e.code || e.key)) || "";
    if (code === "Space" || code === " " || code === "Enter" || code === "NumpadEnter") {
      if (e && typeof e.preventDefault === "function") e.preventDefault();
      confirm();
    }
  }
  function bindInput() {
    if (bound) return;
    try {
      if (typeof document !== "undefined" && document.addEventListener) {
        document.addEventListener("mousedown", onDocDown, false);
      }
      if (typeof window !== "undefined" && window.addEventListener) {
        window.addEventListener("keydown", onKeyDown, false);
      }
      bound = true;
    } catch (e) { }
  }

  /* ------------------------------------------------------------------------------------------
   * 10. 对外 API
   * ------------------------------------------------------------------------------------------ */
  var api = {
    VERSION: VERSION,
    MYSTERY_EVENTS: MYSTERY_EVENTS,
    BOSS_EVENTS: BOSS_EVENTS,
    EVENT_DEFS: MYSTERY_EVENTS.concat(BOSS_EVENTS),
    ENCH_OBJ: ENCH_OBJ,
    // 主链路
    start: start,
    markRound: markRound,
    tick: tick,
    drawEnchantAt: drawEnchantAt,   // 宿主按钉调用（钉体之后、数字之前）
    draw: draw,
    confirm: confirm,
    reset: reset,
    // 测试/审计
    candidatePool: candidatePool,
    pickMystery: pickMystery,
    pickBossEvent: pickBossEvent,
    applyEvent: applyEvent,
    amountOf: amountOf,
    eventCandidates: eventCandidates,
    state: function () {
      var h = host();
      return h && h.state ? JSON.parse(JSON.stringify(stateOf(h.state))) : null;
    },
    // 兼容 NNF.define 生命周期
    setup: function (h) { if (h) NNF.host = h; bindInput(); return true; },
    teardown: function () { return reset(); }
  };

  NNF.events = api;
  bindInput();

  // —— NNF.define 注册（与 bosses.js 同构；宿主 P1.0 无 core.js 时走兼容分支）——
  var spec = {
    name: MOD,
    version: VERSION,
    requires: "core>=1.0.0 <2.0.0",
    setup: function (h) { if (h) NNF.host = h; bindInput(); return true; },
    teardown: function () { return reset(); },
    api: api
  };
  if (typeof NNF.define === "function") {
    NNF.define(MOD, spec);
  } else {
    NNF.modules = NNF.modules || {};
    NNF.modules[MOD] = spec;
    if (NNF.host) api.setup(NNF.host);
  }
})(window.NNF);
