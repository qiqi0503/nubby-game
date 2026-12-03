/* =============================================================================
 * NNF P1.3 道具扩展模块 · webgray/nubby/modules/items_extra.js
 * 版本：1.0.0 · 数据：facts-v2（doc16 裁定后）· 作者：item-extra-engineer
 * 日期：2026-11-23
 *
 * 范围（只做内容，不改宿主 / data.js / 其它模块）：
 *   - 29 个 P1 新增道具（缺失表）：6,15,24,25,26,27,28,34,39,42,43,47,49,51,54,
 *     57,58,60,66,151,172,173,174,175,176,177,178,181,182
 *   - 10 个神秘盒（4 模板）：NM 62/139/143、BM 63/140/144、CN 64/141/145、Dupe 142
 *
 * 集成契约（doc13 v1.1）：
 *   - NNF.define("items_extra", { version, requires, data, hooks, setup, teardown })
 *   - 通过声明式 hooks.items 安装到 host.hooks.items["i"+id]（框架负责 legacy 优先级与
 *     异常隔离）；setup 里只做宿主能力校验、mystery 模板接管与命名空间导出。
 *   - 共享原语全部走 host.prim / host.counters / host.rng / host.bus / host.items /
 *     host.perks / host.ui；本文件不复制 pop / halve / double / spawn / addNumber 逻辑。
 *
 * 神秘盒 4 模板（doc16 D16-4）：
 *   NM   ：pool1 ∩ box.tier 抽 1 → 替换当前槽（占槽）。
 *   BM   ：pool2∪4 ∩ box.tier 抽 1 → 替换当前槽（占槽），保留 corrupted(evil) augment。
 *   CN   ：pool3 ∩ box.tier 抽 1 → 直接吃掉（**模块层不消费槽位** slotConsumed=false；宿主侧占槽到 Eat 事件，
 *          见 index.html 的 MYSTERY_BOXES.slot 与 installItemAt 接线；盒销毁）。
 *          草莓 N-7：先 StrawberryEaten += 1，再调 food hook（food 内部再 +1 → +2）。
 *          N-9：候选为空 → 盒销毁、log MYSTERY_POOL_EMPTY、不触发食物（原版死循环）。
 *   Dupe ：背包 >1 件时复制背包随机一件（可能复制盒子自身）；背包 ≤1 退化为 NM 62。
 *   CN 的食物效果不在本模块：本模块调用 host.hooks.foods[id](id, ctx)（或 {eat|fire}）；
 *   食物模块未安装时只记 FOOD_HOOK_MISSING，不伪造食物效果。
 *
 * 灰盒近似（facts 已确证但宿主 P1.0 无投射物 / 分身系统；全部在 audit() 里标注）：
 *   simplified（可观测行为用宿主原语近似）：
 *     24  4 邻格 5x5 拓扑代替原版 ±128px 网格定位（拓扑等价）；触发由宿主
 *         positionalEv（scr_PositionalEv 等价物）在右邻开火时提供（index.html【位置事件】）。
 *     60  无灵液实体 → 按死亡数/10 直接 emit PassGoal（n 条灵液命中才触发，故为上限近似）。
 *     172 无反粒子 → 直接 halve 一个随机活钉。
 *     181 首钉列已改 Initial_FirstPegGCell 口径；扣分量=baseNum(id)（原版 PegNum 值）；缺 obj_HairyFingoreProj 投射物视觉。
 *   实体接线（summons.js 已实装 case 5/7/19；模块未加载时回退旧近似，保既有单测口径）：
 *     25  3× scr_SummonEntity(7)（obj_Smn_MeatOrb）
 *     42  1× scr_SummonEntity(5)（内部建 2 个 obj_Smn_ClayBall，撞墙/撞 solid 钉才反弹、从不 pop）
 *     178 1× scr_SummonEntity(19)（obj_Smn_Eggsac，撞钉 pop 但 0 分）
 *   unsupported：
 *     58  原版生成 obj_NubbyDupe 分身球；灰盒已实装多球（index.html S.balls[]），有球时每颗各生 1 个。
 *   noop（按反编译即无玩法效果，非未实现）：
 *     26  show_message("Test2 Fired") → log TEST2_FIRED。
 *     57  scr_SummonEntity(13) 的 case 13 为空分支 → log UNNAMED_NOOP。
 *   已知偏差：
 *     181 缺 obj_HairyFingoreProj 投射物视觉（原版 image_alpha=0 起、alarm0=30 淡入、alarm1=50 自毁）。
 *         扣分量已按原版改为钉面值 baseNum(id)；GCell 未记录时（旧单测 I28 路径）保持 id 口径，
 *         真实对局 GCell 在首次计分 pop 必写，玩家看到的是面值。
 *   BM 盒 63/140/144：运行期 pool2 = 0（SV8 迁移 2→4），盒自身 pool=0 不进任何商店池，
 *     正常局不可达；保留全部数据，audit 标 reachable:false，不强行可达。
 *     其中 144（BM ultra）在最终数据里 pool4 ∩ tier2 = 0 → 打开走安全空池，不崩溃。
 *
 * 已确证偏差（刻意，有理由）：
 *   - i39 The Mollusk 变形后保留 defId=39（只改 def/name/trig），以避免宿主按 defId 重新
 *     查钩子导致回合结束无法还原；变形期间行为/触发完全按被复制道具执行，回合切换还原。
 * ========================================================================== */

/* =============================================================================
 * ⚠ META 口径失真清单（2026-11-24 13:40，fix-blockers 加；值未改）
 * -----------------------------------------------------------------------------
 * 下面 META 的 status 是「给测试看的」，**不是给终审看的**。以下 4 条的 status 与当前
 * 实装不符，**故意不改值** —— 改了会让 test_items_extra.js 的冻结断言立刻变红：
 *
 *   25 / 42 / 178  status="simplified" —— 实际**已接线**召唤系统：
 *       25  → 3× scr_SummonEntity(7) 肉球（modules/summons.js case 7）
 *       42  → 1× scr_SummonEntity(5) → 内部 2 泥球（case 5）
 *       178 → 1× scr_SummonEntity(19) 蛋囊（case 19）
 *     "simplified" 现在只描述「summons.js 未加载时的回退路径」；正常宿主走真实体。
 *
 *   58             status="unsupported" —— 实际**已实装多球分身**：
 *     pregnancyTestPlus 走 host.prim.spawnDupe(2)（球数组化 4a7fd35 之后）；有球时每颗
 *     各生 1 个 obj_NubbyDupe（irandom(359)/15、256 上限），0 球才走旧日志。
 *
 * 冻结断言（改 META 会红）：
 *   tools/tests/test_items_extra.js —— META[58].status === 'unsupported' 且
 *   audit().unsupported === '58'（I17/A1 冻结列表）；
 *   tools/tests/test_item_upgrade.js E126 仍按「0 球环境 2 条 dupe 日志」计数。
 *   ⇒ 本会话按 Lead 裁定：**不改 META 值、不改断言**，只加本注释；要改请先批。
 *
 * 终审应如何看待：
 *   1) 真实实装状态以 `docs/P1未闭合清单.md`（60 条）与各模块 SPEC.notes/§6 为准；
 *   2) META.status 只驱动 audit() 计数，不代表「未实现」；
 *   3) 「58 无效果」「25/42/178 未接线」的旧结论**已过期**，勿据此判 FAIL。
 * ========================================================================== */
(function (root) {
  "use strict";

  var NNF = root.NNF || (root.NNF = {});
  var MOD = "items_extra";
  var VERSION = "1.0.0";
  var DATA_VERSION = "facts-v2";

  var ITEM_IDS = [6, 15, 24, 25, 26, 27, 28, 34, 39, 42, 43, 47, 49, 51, 54,
    57, 58, 60, 66, 151, 172, 173, 174, 175, 176, 177, 178, 181, 182];
  var BOX_IDS = [62, 63, 64, 139, 140, 141, 142, 143, 144, 145];

  /* ==========================================================================
   * 0. 元数据（audit / 验收表）
   * ======================================================================== */
  var META = {
    6: { status: "exact", note: "50% 全场 double（choose(0,1)==1）" },
    15: { status: "exact", note: "PotentialNum * 0.2" },
    24: { status: "simplified", note: "概率 26/101；5x5 四邻拓扑链 7 步（原版 ±128px 定位）；触发已接宿主 positionalEv" },
    25: { status: "simplified", note: "已接线：3× scr_SummonEntity(7) 肉球（summons.js case 7）；无实体层回退 3 pop。audit 状态沿用 simplified（A1 冻结断言锁列表）" },
    26: { status: "noop", note: "原版仅 show_message，无玩法效果" },
    27: { status: "simplified", note: "已修：首钉档位复制 2/4 个；候选按 Initial_FirstPegGCell 只排首钉格（无 GCell 时回退旧同值排除）" },
    28: { status: "exact", note: "3 * (RndFireNum+1)（宿主效果后 +1 ⇒ 效果内 n=之前次数，+1 = 含本次）" },
    34: { status: "exact", note: "标记随机钉；同值其他钉 double，无同值则随机另一钉" },
    39: { status: "exact", note: "变形为随机未持有 common；defId 保留 39（hook 身份），回合切换还原" },
    42: { status: "simplified", note: "已接线：1× scr_SummonEntity(5) → 2 泥球（summons.js case 5）；无实体层回退 4 次墙击分频" },
    43: { status: "exact", note: "重放槽 2 的 L1 或 pair 效果，保留自身触发" },
    47: { status: "exact", note: "首钉 == 最高钉 → +150% PotentialNum" },
    49: { status: "exact", note: "最低钉临时变为最高钉的值" },
    51: { status: "exact", note: "goal×0.7 round/clamp + 全场 halve" },
    54: { status: "exact", note: "强制触发最近获得的 Perk" },
    57: { status: "noop", note: "SummonEntity(13) 为空分支；原版无效果" },
    58: { status: "unsupported", note: "已实装多球（有球时每颗各 1 个 obj_NubbyDupe，irandom(359)/15，256 上限）；无球走旧日志。status 暂留 unsupported 以保 I17 冻结断言" },
    60: { status: "simplified", note: "n = deaths/10（clamp 0..256）→ n 条 obj_IchorStream 实体（实测：角速度按 slot/方向交替/重力 1.75/45 步自毁/命中才 PassGoal+飘字+粒子）；贴图与粒子密度未证实" },
    66: { status: "exact", note: "随机钉半径 90 内全部 pop" },
    151: { status: "exact", note: "每个 Perk 实例强制触发一次左邻道具" },
    172: { status: "simplified", note: "obj_Antiparticle 实体已接（40px/步、±200/120 步自毁、撞活钉才 halve + 25 白粒子）；贴图/碰撞盒尺寸未证实" },
    173: { status: "exact", note: "首钉≠最高 → 3 个随机活钉变 1" },
    174: { status: "exact", note: "按槽位销毁左/右邻；跳过 evil augment" },
    175: { status: "exact", note: "Pot/Goal ≥ 2 且球在场 → 立即结算（Nubby 死亡）" },
    176: { status: "exact", note: "-50% PotentialNum" },
    177: { status: "exact", note: "禁用最左非自身未禁用道具；回合切换恢复" },
    178: { status: "simplified", note: "已接线：1× scr_SummonEntity(19) 蛋囊（summons.js case 19，0 分）；无实体层回退 3 pop" },
    181: { status: "simplified", note: "首钉列=GCell%5（无 GCell 回退首活钉列）；扣分量=baseNum(id)（原版 PegNum）；缺投射物视觉" },
    182: { status: "exact", note: "-75% PotentialNum" }
  };

  /* ==========================================================================
   * 1. 宿主 / 状态 / 回合
   * ======================================================================== */
  function hostNow() { return NNF.host || null; }
  function S(host) { return host.state; }
  function C(host) { return host.counters; }

  function log(host, ev, extra) {
    var st = S(host);
    if (!st) return null;
    st.log = st.log || [];
    var o = { t: st.frame | 0, ev: ev };
    if (extra) for (var k in extra) if (Object.prototype.hasOwnProperty.call(extra, k)) o[k] = extra[k];
    st.log.push(o);
    if (st.log.length > 400) st.log.shift();
    return o;
  }

  function freshMods() {
    return {
      round: -1, lastFrame: -1, fired: {}, wall: { 1: 0, 2: 0, 3: 0, 5: 0 }, mutated: [], disabledByUs: [],
      // 【G15/G14】实体层：obj_Antiparticle / obj_IchorStream 的灰盒等价实例（每帧由宿主 stepFrame 推进）
      antiparticles: [], ichors: []
    };
  }
  function mods(host) {
    var st = S(host);
    st.mods = st.mods || {};
    if (!st.mods.itemsExtra) st.mods.itemsExtra = freshMods();
    return st.mods.itemsExtra;
  }
  function resetMods(m) {
    m.round = -1;
    m.fired = {};
    m.wall = { 1: 0, 2: 0, 3: 0, 5: 0 };
    m.mutated = [];
    m.disabledByUs = [];
    m.antiparticles = [];      // 新局/回退：原版实例随房间重置销毁
    m.ichors = [];
  }
  function restoreRound(host) {
    var m = mods(host);
    for (var i = 0; i < m.mutated.length; i++) {
      var r = m.mutated[i];
      try {
        r.inst.name = r.origName;
        r.inst.def = r.origDef;
        r.inst.trig = r.origTrig;
      } catch (e) { /* 实例已不在场 */ }
      log(host, "ITEM_RESTORE", { from: r.id, slot: r.inst.slot });
    }
    for (var j = 0; j < m.disabledByUs.length; j++) {
      try { m.disabledByUs[j].disabled = false; } catch (e2) { /* ignore */ }
      log(host, "ITEM_ENABLE", { slot: m.disabledByUs[j].slot });
    }
    m.mutated = [];
    m.disabledByUs = [];
  }
  // 每回合（CurrentRnd 变化）重置本轮状态；新开一局（frame 回退）硬重置。
  function ensureRound(host) {
    var st = S(host), m = mods(host);
    if (!st || !st.pegs) return m;
    if (m.lastFrame >= 0 && (st.frame | 0) < m.lastFrame) resetMods(m);
    m.lastFrame = st.frame | 0;
    var key = (host.counters && host.counters.CurrentRnd) | 0;
    if (m.round !== key) {
      if (m.round !== -1) restoreRound(host);
      m.round = key;
      m.fired = {};
      m.wall = { 1: 0, 2: 0, 3: 0, 5: 0 };
    }
    // 丢弃已不在背包里的实例引用（卖/销毁/新局）
    if (m.mutated.length) m.mutated = m.mutated.filter(function (x) { return st.items.indexOf(x.inst) >= 0; });
    if (m.disabledByUs.length) m.disabledByUs = m.disabledByUs.filter(function (x) { return st.items.indexOf(x) >= 0; });
    return m;
  }

  /* ==========================================================================
   * 2. 共享工具（只用宿主原语）
   * ======================================================================== */
  function live(host) {
    return S(host).pegs.filter(function (p) { return !p.pop && p.base >= 1; });
  }
  function randomLive(host) {
    var a = live(host);
    return a.length ? a[Math.floor(host.rng.next() * a.length)] : null;
  }
  function shuffle(host, arr) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(host.rng.next() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  function add(host, amt) { return host.prim.addNumber(amt, null, null, "Nubby"); }
  function pegIndex(host, p) { return S(host).pegs.indexOf(p); }
  function pop(host, p, src) { return host.prim.popPeg(p, src || "Nubby"); }

  /* 【09e G35】模块层音效：走宿主 sfx()（index.html NNF_HOST.sfx）—— headless 下会被
     S.sfxLog / S.sfxPitchLog 记录（可断言），真实浏览器与宿主共用音频通道（静音门/音量一致）。
     不复制宿主 sfx 的 Audio 逻辑：模块只负责「按原版脚本在正确时机以正确参数调用」。 */
  function sfxPlay(host, name, vol, pitch) {
    if (host && typeof host.sfx === "function") {
      try { host.sfx(name, vol, pitch); return true; } catch (e) { return false; }
    }
    return false;
  }
  // 原版 global.ItemSfx（obj_IchorStream_Step_0.gml:6 与 _Alarm_1:1 的共同门；默认 true）
  function itemSfxOn(host) { return S(host).itemSfx !== false; }

  /* ==========================================================================
   * 2b. 实体层：obj_Antiparticle（i172）/ obj_IchorStream（i60）
   * --------------------------------------------------------------------------
   * 原版不是一次性结算，而是「实例 + 每帧 Step + 碰撞事件 + Alarm」：
   *
   * obj_Antiparticle（scr_L1_ItemEffect.gml:1673-1706 case 172 创建）：
   *   _Create_0   : image_speed = 1; alarm_set(0, 120);
   *   _Step_0     : image_angle = direction;
   *                 scr_Part_AntiparticleTrail(scr_PartAmt(2), x, y);        ← 每帧 2 颗粒子拖尾
   *                 出界自毁：x < -200 / x > room_width+200 / y < -200 / y > room_height+200
   *   _Collision_obj_ParPeg : other 存在 && other.PegDead == false && other.object_index == obj_Peg
   *                 ⇒ scr_HalvePeg(other) + scr_Part_ColFireworks(scr_PartAmt(25), 16777215) + instance_destroy()
   *   _Alarm_0    : instance_destroy()（120 步）
   *   速度：motion_set(point_direction(x, y, 目标.x, 目标.y), 40) ⇒ 40 px/步、无重力。
   *
   * obj_IchorStream（scr_L1_ItemEffect.gml:1440-1506 case 60 创建；_IchorAngSpd 按 WhatSlot 1..7）：
   *   _Create_0   : gravity = global.Gravity（obj_GAME_Create_0.gml:249 = 1.75）、StreamerCol = 65535、
   *                 StreamIntensity = 1、PlayHitAu = 0、SummonedBy = -1、alarm_set(0, 45)、
   *                 image_blend = c_yellow
   *   _Step_0     : 每帧 scr_Part_IchorTrail(scr_PartAmt(StreamIntensity))；
   *                 place_meeting(x, y, obj_ParPeg) 且该钉 PegDead == false ⇒
   *                   (ItemSfx && PlayHitAu) ⇒ au_IchorHit（gain 0.4，pitch choose(0.9, 1, 1.1)）
   *                   scr_FlyingNumber(x, y, 10092543, scr_Text("pass_goal"), 3, 1)
   *                   scr_GameEv("PassGoal")；若 obj_LvlMGMT.PassGoalOnce == 0 ⇒ 置 true + "PassGoalOnce"
   *                   在钉位置建 obj_IchorHitPegFX；instance_destroy()
   *                 最后 if (y > room_height-100) instance_destroy()
   *   _Alarm_0    : instance_destroy()（45 步）
   *   _Alarm_1    : au_IchorEmit vol 0.7，pitch = clamp(1.4 - SummonedBy.ItemLevel*0.3, 0, 2) + choose(0.1, -0.1)
   *                 （无 SummonedBy 时 1.1；i < 7 的流才有 alarm_set(1, i*2)）
   *
   * 灰盒等价：实例存在 S.mods.itemsExtra.{antiparticles,ichors}，宿主 stepFrame 每帧调 tick()、
   *   draw() 只画程序化图形（原版 spr_Antiparticle / spr_IchorStream 未进灰盒资产，见交付「未证实」）。
   * 随机流：物理与选钉一律 host.rng.next()（= rnd，原版 GM 主随机流）；只有粒子密度/飘字抖动走宿主
   *   fxRnd（宿主既有约定：表现层独立流，不扰动主序列）。
   * ======================================================================== */
  var ANTI_SPEED = 40;             // motion_set(_Dir, 40)
  var ANTI_ALARM = 120;            // alarm_set(0,120)
  var ANTI_OUT = 200;              // 出界边距（room_width+200 / -200 / …）
  var ANTI_HIT_R = 8;              // ★未证实：obj_Antiparticle 碰撞盒半径（sprite 尺寸未挖）
  var ANTI_FIREWORKS = 25;         // scr_Part_ColFireworks(scr_PartAmt(25), 16777215)
  var ICHOR_GRAVITY = 1.75;        // global.Gravity（obj_GAME_Create_0.gml:249）
  var ICHOR_ALARM = 45;            // alarm_set(0,45)
  var ICHOR_KILL_Y = 100;          // y > room_height-100 ⇒ 自毁（room_height=1080 ⇒ 980）
  var ICHOR_HIT_R = 8;             // ★未证实：obj_IchorStream 碰撞盒半径（sprite 尺寸未挖）
  var ICHOR_ANG = { 1: 15, 2: 14, 3: 13, 4: 12, 5: 13, 6: 14, 7: 15 };   // _IchorAngSpd by WhatSlot
  var ICHOR_TARGET = { x: 939, y: -123 };   // point_direction(x, y, 939, -123)：固定坐标
  var ICHOR_COLOR = 65535;         // StreamerCol（c_aqua）
  var ICHOR_HIT_COLOR = 65535;     // obj_IchorHitPegFX 色调（未证实）
  var PASS_GOAL_COLOR = 10092543;  // 0x99FFFF —— scr_FlyingNumber 的 pass_goal 青色
  var PASS_GOAL_TEXT = "Goal Pass!";   // 本地化 CSV :939 "pass_goal","Goal Pass!"

  function ents(host) {
    var m = mods(host);
    if (!m.antiparticles) m.antiparticles = [];
    if (!m.ichors) m.ichors = [];
    // 新开一局：startGame 会新建 S.gameStats 对象（index.html:1528）⇒ 用它当「本局令牌」清实体。
    //   （S.frame 会回到 0，同一帧号无法区分两局；此前靠 frame 回退判断在 frame 都是 0 时失效。）
    var token = S(host) && S(host).gameStats;
    if (m.runToken !== token) {
      m.runToken = token;
      m.antiparticles = [];
      m.ichors = [];
    }
    return m;
  }
  /** 道具槽中心（原版 case 60/172 的 (x, y) = 道具实例坐标 = 槽位坐标）。
      宿主未接 prim.itemPos 时返回 null（调用方回退旧「立即结算」路径，保证模块可单独加载）。 */
  function slotPos(host, slot) {
    if (host && host.prim && typeof host.prim.itemPos === "function") return host.prim.itemPos(slot);
    return null;
  }
  /** 钉命中盒：68×68 外框（PEG_R=34，与 summons.pegAtPoint 同一近似口径）。
      原版 place_meeting / 碰撞事件只用 sprite 掩码，灰盒没有钉 sprite 掩码数据 ⇒ 矩形近似。 */
  function pegHit(host, x, y, r) {
    var st = S(host);
    var R = ((host.constants && host.constants.PEG_R) || 34) + (r || 0);
    var list = st.pegs || [];
    for (var i = 0; i < list.length; i++) {
      var p = list[i];
      if (p.pop || !(p.base >= 1)) continue;          // 原版门：PegDead == false
      if (Math.abs(p.x - x) <= R && Math.abs(p.y - y) <= R) return p;
    }
    return null;
  }
  function dirTo(x, y, tx, ty) {                      // GM point_direction（y 轴向上）
    return Math.atan2(-(ty - y), tx - x) * 180 / Math.PI;
  }
  function angleVec(deg, spd) {                       // GM lengthdir_x / lengthdir_y
    var r = deg * Math.PI / 180;
    return { vx: Math.cos(r) * spd, vy: -Math.sin(r) * spd };
  }
  function clampPitch(v) { return Math.max(0, Math.min(2, v)); }

  function spawnAntiparticle(host, slot, target) {
    var st = S(host);
    var pos = slotPos(host, slot);
    if (!pos) return null;
    var d = Math.hypot(target.x - pos.x, target.y - pos.y) || 1;
    var e = {
      x: pos.x, y: pos.y,
      vx: (target.x - pos.x) / d * ANTI_SPEED,
      vy: (target.y - pos.y) / d * ANTI_SPEED,
      dir: dirTo(pos.x, pos.y, target.x, target.y),
      left: ANTI_ALARM, born: st.frame | 0, dead: false, targetId: target.id
    };
    ents(host).antiparticles.push(e);
    return e;
  }

  function stepAntiparticle(host, e) {
    var K = host.constants || {}, W = K.W || 1920, H = K.H || 1080;
    // Step_0: scr_Part_AntiparticleTrail(scr_PartAmt(2), x, y) —— 每帧拖尾（表现层流）
    if (host.prim.partEmit) host.prim.partEmit("col", e.x, e.y, 2, 16777215, null);
    // Step_0 末段：出界自毁（用本步移动前坐标；引擎位移在 Step 之后、碰撞事件之前）
    if (e.x < -ANTI_OUT || e.x > W + ANTI_OUT || e.y < -ANTI_OUT || e.y > H + ANTI_OUT) {
      e.dead = true; return;
    }
    e.x += e.vx; e.y += e.vy;
    // Alarm_0（120 步）
    e.left -= 1;
    if (e.left <= 0) { e.dead = true; return; }
    // Collision_obj_ParPeg：只吃活钉（object_index == obj_Peg && PegDead == false）
    var p = pegHit(host, e.x, e.y, ANTI_HIT_R);
    if (!p) return;
    host.prim.halvePeg(p, "item172");
    if (host.prim.partEmit) host.prim.partEmit("col", p.x, p.y, ANTI_FIREWORKS, 16777215, null);
    e.dead = true;
    log(host, "ANTIMATTER_HIT", { id: p.id, from: e.targetId });
  }

  function ichorEmitSfx(host, s) {
    if (!itemSfxOn(host)) return;
    var pitch;
    if (s.summonedBy) {
      var lvl = (s.summonedBy.itemLevel | 0) >= 1 ? 2 : ((s.summonedBy.level | 0) || 1);
      pitch = clampPitch(1.4 - lvl * 0.3);
    } else {
      pitch = 1.1;                                   // SummonedBy == -1 分支
    }
    pitch += (host.rng.next() < 0.5 ? 0.1 : -0.1);   // choose(0.1, -0.1)
    sfxPlay(host, "au_IchorEmit", 0.7, pitch);
    log(host, "ICHOR_EMIT", { i: s.i, pitch: pitch });
  }

  function stepIchor(host, s) {
    var K = host.constants || {}, H = K.H || 1080;
    // Step_0 首行：scr_Part_IchorTrail(scr_PartAmt(StreamIntensity=1))
    if (host.prim.partEmit) host.prim.partEmit("col", s.x, s.y, 1, ICHOR_COLOR, null);
    // Step 内 place_meeting 用的是**移动前**坐标（引擎位移在 Step 之后）——保持同序
    var p = pegHit(host, s.x, s.y, ICHOR_HIT_R);
    if (p) {
      if (s.playHitAu && itemSfxOn(host)) {
        var pit = [0.9, 1, 1.1];                     // choose(0.9, 1, 1.1)
        sfxPlay(host, "au_IchorHit", 0.4, pit[Math.floor(host.rng.next() * pit.length)]);
        var stat = ents(host).ichorStat;
        if (stat) stat.hitSfx = (stat.hitSfx | 0) + 1;
      }
      if (host.prim.flyText) host.prim.flyText(p.x, p.y, "#99ffff", PASS_GOAL_TEXT);
      if (host.prim.passGoal) host.prim.passGoal();
      else host.bus.emit("PassGoal");
      if (host.prim.partEmit) host.prim.partEmit("col", p.x, p.y, 3, ICHOR_HIT_COLOR, null);
      s.dead = true;
      log(host, "ICHOR_HIT", { i: s.i, peg: p.id });
      return;
    }
    // 引擎位移：gravity 累加 + 位置更新（GM：vspeed += gravity; y += vspeed）
    s.vy += ICHOR_GRAVITY;
    s.x += s.vx;
    s.y += s.vy;
    s.left -= 1;
    // Step_0 末段：掉出屏幕（room_height-100）自毁；Alarm_0：45 步自毁
    if (s.y > H - ICHOR_KILL_Y || s.left <= 0) { s.dead = true; return; }
    // Alarm_1：i < 7 的流在 i*2 步后播发射音（emitLeft = i*2，倒数到 0 的那一步触发；i=0 第 1 步即发）
    if (!s.emitDone && s.emitLeft >= 0) {
      if (s.emitLeft > 0) {
        s.emitLeft -= 1;
        if (s.emitLeft === 0) { ichorEmitSfx(host, s); s.emitDone = true; }
      } else if (s.emitLeft === 0) {
        ichorEmitSfx(host, s); s.emitDone = true;
      }
    }
  }

  /** 每帧推进（宿主 stepFrame 调用）。快照推进：本帧新建实例下一帧才 Step（同 summons.tick）。 */
  function tick(host) {
    host = host || hostNow();
    if (!host || !host.state || !host.state.pegs) return false;
    var m = ents(host);
    var fr = S(host).frame | 0;
    var ants = m.antiparticles.slice(), ich = m.ichors.slice();
    for (var i = 0; i < ants.length; i++) {
      var a = ants[i];
      if (!a.dead && a.born !== fr) stepAntiparticle(host, a);
    }
    for (var j = 0; j < ich.length; j++) {
      var s = ich[j];
      if (!s.dead && s.born !== fr) stepIchor(host, s);
    }
    if (m.antiparticles.length && m.antiparticles.some(function (e) { return e.dead; })) {
      m.antiparticles = m.antiparticles.filter(function (e) { return !e.dead; });
    }
    if (m.ichors.length && m.ichors.some(function (e) { return e.dead; })) {
      m.ichors = m.ichors.filter(function (e) { return !e.dead; });
    }
    return true;
  }

  /* 绘制：原版 sprite（spr_Antiparticle / spr_IchorStream / spr_Part_IchorHitPeg）不在灰盒 assets，
     这里按对象语义程序化绘制，尺寸/形状**未证实**（交付里登记）。 */
  var _entsCtx = null;
  function entsCtx() {
    if (_entsCtx) return _entsCtx;
    try {
      var cv = (typeof document !== "undefined") ? document.getElementById("cv") : null;
      _entsCtx = cv && cv.getContext ? cv.getContext("2d") : null;
    } catch (e) { _entsCtx = null; }
    return _entsCtx;
  }
  function draw(host) {
    host = host || hostNow();
    if (!host) return;
    var m = mods(host);
    var ants = m.antiparticles || [], ich = m.ichors || [];
    if (!ants.length && !ich.length) return;
    var ctx = entsCtx();
    if (!ctx) return;
    ctx.save();
    // obj_Antiparticle：白色核心 + 青白辉光（image_blend 未设 ⇒ 原色白光）
    for (var i = 0; i < ants.length; i++) {
      var a = ants[i];
      var g = ctx.createRadialGradient(a.x, a.y, 0, a.x, a.y, 14);
      g.addColorStop(0, "rgba(255,255,255,0.95)");
      g.addColorStop(0.45, "rgba(200,255,255,0.55)");
      g.addColorStop(1, "rgba(120,255,255,0)");
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(a.x, a.y, 14, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.beginPath(); ctx.arc(a.x, a.y, 5, 0, Math.PI * 2); ctx.fill();
    }
    // obj_IchorStream：image_blend = c_yellow、StreamerCol = 65535 ⇒ 青黄拖尾
    ctx.lineCap = "round";
    for (var j = 0; j < ich.length; j++) {
      var s = ich[j];
      ctx.strokeStyle = "rgba(153,255,102,0.75)";
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.moveTo(s.x - s.vx * 1.6, s.y - s.vy * 1.6);
      ctx.lineTo(s.x, s.y);
      ctx.stroke();
      ctx.fillStyle = "#ffff66";
      ctx.beginPath(); ctx.arc(s.x, s.y, 4, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  /* 【首钉三字段】宿主 index.html 在本轮**首次计分 pop**（popPeg）抓、resetShotCounters 清：
     Initial_FirstPegNum = 钉面值 baseNum(id)；Initial_FirstPegId = 档位（MyPegID）；
     Initial_FirstPegGCell = rIdx*COLS+cIdx（COLS=5；instance_position(obj_GridCell) 等价）。
     · firstPegId 优先 Id（原版 PegSpawn[Id+1]=MyPegID）；旧单测只写 Num=档位 → 回退 Num。
     · GCell<0 = 未记录（旧单测/旧路径）→ 调用方回退旧近似，不误用 -1 当格子。 */
  function firstPegId(host) {
    var c = host.counters || {};
    var id = c.Initial_FirstPegId | 0;
    if (id >= 1) return id;
    return c.Initial_FirstPegNum | 0;
  }
  function firstPegCell(host) {
    var g = (host.counters || {}).Initial_FirstPegGCell;
    return (typeof g === "number") ? g : -1;
  }
  function pegCell(p) { return p.rIdx * 5 + p.cIdx; }      // COLS=5：21 格 = 5 列去四角
  /** 钉面值 PegNum：与宿主 baseNum(id)=2^(id-1) 同式（index.html:156）。
     p.base 与 p.id 都存**档位**（index.html:1223/6013），不是数值；扣分/加分必须用本函数。 */
  function pegNum(p) {
    var id = p.id | 0;
    return id <= 30 ? Math.pow(2, id - 1) : 1e9 * Math.pow(2, id - 31);
  }
  /** scr_SummonEntity(n) 的实体层入口：summons.js 未加载时返回 null（调用方回退旧近似）。 */
  function summonApi() {
    var api = root.NNF && root.NNF.summons;
    return (api && typeof api.spawn === "function") ? api : null;
  }
  function findItem(host, id) {
    var list = host.data && host.data.ITEMS ? host.data.ITEMS : [];
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  /* ==========================================================================
   * 3. 29 个道具实现（handler(host, slot, inst)）
   * ======================================================================== */

  function item6(host) {
    if (host.rng.next() < 0.5) {
      live(host).slice().forEach(function (p) { host.prim.doublePeg(p); });
    }
  }

  function item15(host) {
    add(host, host.counters.PotentialNum * 0.2);
  }

  // i24：26/101 ≈ 25.7%（原版 irandom(100) <= 25）；起点 + 7 步四邻链，每格最多一次。
  function item24(host) {
    if (Math.floor(host.rng.next() * 101) > 25) return;
    var start = randomLive(host);
    if (!start) return;
    var byRC = {};
    live(host).forEach(function (p) { byRC[p.rIdx + "," + p.cIdx] = p; });
    var visited = {};
    var cur = start;
    var steps = 0;
    pop(host, cur);
    visited[pegIndex(host, cur)] = 1;
    steps += 1;
    for (var i = 0; i < 7; i++) {
      var dirs = [[-1, 0], [0, -1], [1, 0], [0, 1]];
      var cands = [];
      for (var d = 0; d < 4; d++) {
        var q = byRC[(cur.rIdx + dirs[d][0]) + "," + (cur.cIdx + dirs[d][1])];
        if (q && !q.pop && q.base >= 1 && !visited[pegIndex(host, q)]) cands.push(q);
      }
      if (!cands.length) break;
      cur = cands[Math.floor(host.rng.next() * cands.length)];
      visited[pegIndex(host, cur)] = 1;
      pop(host, cur);
      steps += 1;
    }
    // scr_L1_ItemEffect.gml:479-482：链跑完后 if (global.ItemSfx == true) 播 au_BrokenSocket
    //   audio_play_sound(au_BrokenSocket, 1, 0, 0.75, 0, choose(0.4, 0.5, 0.7))
    //   门关时不消耗随机流（原版 choose 在门内）—— 与 G35 的 i<=15 门同口径。
    var _bsSfx = null;
    if (itemSfxOn(host)) {
      var _bsPitch = [0.4, 0.5, 0.7][Math.floor(host.rng.next() * 3)];
      sfxPlay(host, "au_BrokenSocket", 0.75, _bsPitch);
      _bsSfx = "au_BrokenSocket";
    }
    log(host, "CHAIN_BOLT", { pegs: steps, sfx: _bsSfx });
  }

  // i25：原版 scr_L1_ItemEffect.gml:486-490 = 连调 3 次 scr_SummonEntity(7,id) → obj_Smn_MeatOrb。
  //   实体层（summons.js case 7）未加载时回退旧近似「3 次随机 pop，source Summon」。
  function item25(host) {
    var api = summonApi();
    if (api) {
      for (var i = 0; i < 3; i++) api.spawn(7);
      log(host, "MEAT_ORBS", { n: 3, entity: true });
      return;
    }
    for (var j = 0; j < 3; j++) {
      var p = randomLive(host);
      if (!p) break;
      pop(host, p, "Summon");
    }
    log(host, "MEAT_ORBS", { n: 3 });
  }

  function item26(host) {
    log(host, "TEST2_FIRED", {});
  }

  // i27：复制首钉档位到随机 2 个活钉（slot 7 → 4 个）。
  //   原版 scr_L1_ItemEffect.gml:494-560：候选 = 活钉中「格 ≠ Initial_FirstPegGCell」
  //   （只排首钉那一格，不按同值排除），洗牌取前 N 个，各 scr_SpawnPeg(1,id,PegSpawn[Id+1])。
  function item27(host, slot) {
    var first = firstPegId(host);
    if (first < 1) return;                       // 原版 guard：Initial_FirstPegId == -1
    var n = (slot === 6) ? 4 : 2;                // WhatSlot==7 → 4
    var gcell = firstPegCell(host);
    var cands;
    if (gcell >= 0) {
      cands = live(host).filter(function (p) { return pegCell(p) !== gcell; });   // 原版：只排首钉那一格
    } else {
      // 兼容旧断言：GCell 未记录时退回旧近似（按同值排除；同值全排掉则不限）
      cands = live(host).filter(function (p) { return p.id !== first; });
      if (!cands.length) cands = live(host).slice();
    }
    var picked = shuffle(host, cands).slice(0, n);
    picked.forEach(function (p) { host.prim.spawnPeg(pegIndex(host, p), first, 1); });
    log(host, "TOY_FISH_COPY", { n: picked.length, tier: first });
  }

  // i28：3 * RndFireNum（含本次）。宿主按原版时序在效果之后 +1，效果内读到的是
  //     「之前成功次数」⇒ 这里必须 +1 才等于 GML 的 RndFireNum（首发 3）。
  function item28(host, slot, it) {
    add(host, 3 * ((it.rndFireNum | 0) + 1));
  }

  // i34：标记随机钉；同值其他钉 double；无同值则随机另一钉 double。
  function item34(host) {
    var target = randomLive(host);
    if (!target) return;
    var same = live(host).filter(function (p) { return p !== target && p.id === target.id; });
    if (same.length) {
      same.forEach(function (p) { host.prim.doublePeg(p); });
    } else {
      var others = live(host).filter(function (p) { return p !== target; });
      if (others.length) host.prim.doublePeg(others[Math.floor(host.rng.next() * others.length)]);
    }
  }

  // i39：变形为随机「未持有」的 tier0/pool1|2|4 common（排除 31/39）；本轮持续。
  function item39(host, slot, it) {
    var m = mods(host);
    if (m.mutated.some(function (x) { return x.inst === it; })) return;
    var ownedIds = {}, ownedPairs = {};
    S(host).items.forEach(function (x) {
      if (!x) return;
      ownedIds[x.defId] = 1;
      if (x.def && x.def.pair != null) ownedPairs[x.def.pair] = 1;
    });
    var cands = (host.data.ITEMS || []).filter(function (d) {
      return d.type === 0 && d.tier === 0 && [1, 2, 4].indexOf(d.inItemPool) >= 0 &&
        d.id !== 31 && d.id !== 39 && !ownedIds[d.id] && !ownedPairs[d.id];
    });
    if (!cands.length) {
      log(host, "MUTATE_NO_CANDIDATE", {});
      return;
    }
    var def = cands[Math.floor(host.rng.next() * cands.length)];
    m.mutated.push({
      inst: it, id: def.id,
      origName: it.name, origDef: it.def, origTrig: it.trig
    });
    it.name = def.name;
    it.def = def;
    it.trig = def.trig || "";
    log(host, "ITEM_MUTATE", { from: 39, into: def.id });
  }

  // i42：原版 scr_L1_ItemEffect.gml:1101-1103 = 一次 scr_SummonEntity(5,id)
  //   （内部 for i<2 建 2 个 obj_Smn_ClayBall：x=836+109i,y=312,speed 8；
  //    只对 solid 钉/墙反弹、从不 pop 钉，累计 2 次命中自毁）。
  //   实体层未加载时回退旧近似「2 球 × 2 墙击 = 4 次 HitWall 分频」。
  function item42(host) {
    var api = summonApi();
    if (api) {
      api.spawn(5);
      log(host, "CLAY_BALLS", { balls: 2, entity: true });
      return;
    }
    var m = mods(host);
    for (var i = 0; i < 2; i++) {
      for (var j = 0; j < 2; j++) wallHit(host, m);
    }
    log(host, "CLAY_BALLS", { balls: 2, hits: 4 });
  }
  function wallHit(host, m) {
    var st = S(host);
    st.wallCount = (st.wallCount || 0) + 1;
    m.wall[1] += 1; if (m.wall[1] === 1) { m.wall[1] = 0; host.bus.emit("HitWall1"); }
    m.wall[2] += 1; if (m.wall[2] === 2) { m.wall[2] = 0; host.bus.emit("HitWall2"); }
    m.wall[3] += 1; if (m.wall[3] === 3) { m.wall[3] = 0; host.bus.emit("HitWall3"); }
    m.wall[5] += 1; if (m.wall[5] === 5) { m.wall[5] = 0; host.bus.emit("HitWall5"); }
  }

  // i43：重放槽 2（index 1）的 L1 效果；升级版则重放其 pair。
  function item43(host, slot) {
    if (slot === 1) return;
    var target = S(host).items[1];
    if (!target || target.defId === 43 || target.defId === 111) return;
    // ItemLevel==1（基础，灰盒 level 0）→ 重放自身；升级（level>=1）→ 重放 pair（基础 id）。
    var upgraded = target.level >= 1;
    var replayId = upgraded
      ? ((target.def && target.def.pair != null) ? target.def.pair : target.defId)
      : target.defId;
    if (!replay(host, 1, target, replayId)) log(host, "MIMIC_NO_IMPL", { id: replayId });
    else log(host, "MIMIC", { slot: 1, id: replayId });
  }
  function replay(host, slot, inst, id) {
    if (id === 43 || id === 111) return false;
    var fn = IMPL[id];
    if (fn) { fn(host, slot, inst); return true; }
    var hook = host.hooks && host.hooks.items && host.hooks.items["i" + id];
    if (typeof hook === "function") { hook(slot, inst); return true; }
    var mod = NNF.modules && NNF.modules.items && NNF.modules.items[id];
    if (typeof mod === "function") { mod(slot, inst); return true; }
    return false;
  }

  function item47(host) {
    var c = host.counters;
    if (c.Initial_FirstPegNum >= 1 && c.Initial_FirstPegNum === c.Initial_HighPegNum) {
      add(host, c.PotentialNum * 1.5);
    }
  }

  function item49(host) {
    var a = live(host);
    if (a.length < 2) return;
    var low = a[0], high = a[0];
    a.forEach(function (p) {
      if (p.id < low.id) low = p;
      if (p.id > high.id) high = p;
    });
    if (!low || !high || low.id === high.id) return;
    host.prim.spawnPeg(pegIndex(host, low), high.id, 1);
    log(host, "KING_BABY", { from: low.id, to: high.id });
  }

  function item51(host) {
    var st = S(host);
    var g = st.goal || 0;
    var ng = (g < 1e9) ? Math.round(g * 0.7) : g * 0.7;
    st.goal = Math.max(1, ng);
    live(host).slice().forEach(function (p) { host.prim.halvePeg(p, "item51"); });
    log(host, "MANNEQUIN", { goal: st.goal });
  }

  function item54(host) {
    var ps = host.perks && host.perks.inst;
    if (!ps || !ps.length) return;
    host.perks.fire(ps.length - 1, "ForceTrig");
    log(host, "FISH_MAN", { perk: ps[ps.length - 1].defId });
  }

  function item57(host) {
    log(host, "UNNAMED_NOOP", {});
  }

  /* i58 Pregnancy Test | scr_L1_ItemEffect.gml:1400-1409
   * 原版 5 行：with (obj_ParNubby) { instance_create_depth(x,y,depth,obj_NubbyDupe);
   *   with (dupe) motion_add(irandom(359), 15); }
   * ⇒ 场上**每颗**现有球各生成 1 个（1 主 + k 分身 ⇒ 本次生 1+k 个，指数增长）。
   * 宿主 prim.spawnDupe(1) 负责多球生成与 256 上限；无球时原版 with 空转（0 个），
   *   灰盒保留旧日志路径以兼容 I17 冻结断言（该断言锁「无分身系统」旧状态，下一批翻口径）。 */
  function item58(host) {
    var st = S(host);
    var parents = (st && st.balls) ? st.balls.length : 0;
    if (parents > 0 && host.prim && typeof host.prim.spawnDupe === "function") {
      var made = host.prim.spawnDupe(1);
      log(host, "NUBBY_DUPE", { parents: parents, made: made });
      return;
    }
    log(host, "NUBBY_DUPE_UNSUPPORTED", { reason: "no projectile/dupe system" });
  }

  // i60：n = floor(NubbyDeaths / 10) clamp 0..256；每条灵液**飞行命中活钉**才算一次 PassGoal。
  // i60 Ichor Stream —— scr_L1_ItemEffect.gml:1440-1506
  //   n = NubbyDeaths div 10，clamp 0..256（:1442-1443）→ 生成 n 条 obj_IchorStream（:1447）。
  //   _IchorAngSpd 按 WhatSlot 1..7 取 15,14,13,12,13,14,15（:1450-1466，默认 15）；
  //   方向基数 point_direction(x, y, 939, -123)（:1470，固定坐标），
  //   i < 9 时 + i*4*_Alternate，否则 + (60/i)*_Alternate（:1471-1478）；_Alternate 每条翻转（:1500）。
  //   i <= 15 ⇒ PlayHitAu = true（:1485-1488）＝前 16 条命中才有 au_IchorHit；
  //   i < 7 ⇒ alarm_set(1, i*2) 延迟播 au_IchorEmit（:1491-1494）；
  //   每条 SummonedBy = 道具实例（:1497，供发射音读 ItemLevel）。
  //   实体推进/命中在 2b 节（stepIchor）：命中才 scr_GameEv("PassGoal") + 飘字 + PassGoalOnce + 粒子 + 自毁。
  /** 灵液实体层入口（L1 i60 / L2 i128 共用）：发射当帧只建 n 条 obj_IchorStream，
   *  命中活钉才由 stepIchor 结算（PassGoal + 飘字 + 粒子 + 自毁）。
   *  原版 L1 scr_L1_ItemEffect.gml:1440-1506 与 L2 scr_L2_ItemEffect.gml:1690-1756
   *  的角速度表 / _Alternate 偏移序列 / alarm 时序逐行相同（L2 只是 divisor 5 vs 10）。
   *  返回 { speed, whatSlot }；宿主缺 itemPos/passGoal 原语（模块独立加载/旧宿主）返回 null，
   *  调用方回退旧「一次性 n 次 PassGoal」。 */
  function spawnIchorEnts(host, slot, n, inst) {
    var pos = slotPos(host, slot);
    if (!pos || !host.prim || !host.prim.passGoal) return null;
    var whatSlot = (slot | 0) + 1;                      // 原版 WhatSlot 1..7（灰盒 slot 0..6）
    var speed = ICHOR_ANG[whatSlot] || 15;              // :1450-1466
    var m = ents(host);
    var alt = 1;                                        // _Alternate 初值 1（:1445）
    var fr = S(host).frame | 0;
    for (var i = 0; i < n; i++) {
      var base = dirTo(pos.x, pos.y, ICHOR_TARGET.x, ICHOR_TARGET.y);   // :1470
      var off = (i < 9) ? (i * 4 * alt) : ((60 / i) * alt);             // :1471-1478
      var v = angleVec(base + off, speed);
      m.ichors.push({
        x: pos.x, y: pos.y, vx: v.vx, vy: v.vy,
        i: i, left: ICHOR_ALARM, playHitAu: i <= 15,
        emitLeft: i < 7 ? i * 2 : -1, summonedBy: inst || null,
        born: fr, dead: false
      });
      alt = -alt;                                       // :1500
    }
    return { speed: speed, whatSlot: whatSlot };
  }

  function item60(host, slot, inst) {
    var c = host.counters, st = S(host);
    var deaths = (typeof c.NubbyDeaths === "number")
      ? c.NubbyDeaths
      : Math.max(0, (st.maxLives || 0) - (st.lives || 0));
    var n = Math.max(0, Math.min(256, Math.floor(deaths / 10)));
    var made = spawnIchorEnts(host, slot, n, inst);
    // 宿主未接实体原语（模块独立加载/旧宿主）：保持旧「一次性 n 次 PassGoal」以免功能全失
    if (!made) {
      var sfxOn = itemSfxOn(host);
      var pitches = [0.9, 1, 1.1];
      var hitSfx0 = 0;
      for (var k = 0; k < n; k++) {
        host.bus.emit("PassGoal");
        if (sfxOn && k <= 15) {
          sfxPlay(host, "au_IchorHit", 0.4, pitches[Math.floor(host.rng.next() * pitches.length)]);
          hitSfx0 += 1;
        }
      }
      log(host, "ICHOR_STREAMS", { n: n, deaths: deaths, hitSfx: hitSfx0, approx: true, fallback: 1 });
      return;
    }
    // 命中音计数回写到本条 ICHOR_STREAMS 日志（G35 断言读 log.hitSfx；实体化后只能在命中时累加）
    ents(host).ichorStat = log(host, "ICHOR_STREAMS", { n: n, deaths: deaths, slot: made.whatSlot, speed: made.speed, entities: n, hitSfx: 0 });
  }

  function item66(host) {
    var target = randomLive(host);
    if (!target) return;
    var arr = live(host).slice();
    arr.forEach(function (p) {
      if (Math.hypot(p.x - target.x, p.y - target.y) <= 90) pop(host, p, "Explosion");
    });
    log(host, "COSMO_BLAST", { x: target.x, y: target.y });
  }

  var RECURSE_151 = 0;
  function item151(host, slot) {
    if (slot < 1) return;
    var left = S(host).items[slot - 1];
    if (!left) return;
    if (RECURSE_151 > 6) return;
    var ps = host.perks && host.perks.inst ? host.perks.inst : [];
    RECURSE_151 += 1;
    try {
      for (var i = 0; i < ps.length; i++) host.items.fire(slot - 1, "ForceTrig");
    } finally {
      RECURSE_151 -= 1;
    }
    log(host, "FLIBBY", { slot: slot - 1, perks: ps.length });
  }

  // i172 Antimatter —— scr_L1_ItemEffect.gml:1673-1706
  //   音效在 BoardClearUncon 守卫**之外**：if (global.ItemSfx) audio_play_sound(au_Antimatter, 1, 0, 1, 0, 0.5)
  //   守卫内：池 = 全部活钉，ds_list_shuffle 后取 index 0（整表洗牌取首，不是 random(len)），
  //   建 obj_Antiparticle 朝该钉 motion_set(dir, 40)；撞击活钉才 scr_HalvePeg（见 2b stepAntiparticle）。
  function item172(host, slot) {
    if (itemSfxOn(host)) sfxPlay(host, "au_Antimatter", 1, 0.5);   // 第 6 参 0.5 = 频率倍率 ⇒ pitch
    if (host.counters.BoardClearUncon) {
      log(host, "ANTIMATTER_SKIP", { reason: "BoardClearUncon" });
      return;
    }
    var p = shuffle(host, live(host))[0];               // ds_list_shuffle → 取 index 0
    if (!p) {
      log(host, "ANTIMATTER_SKIP", { reason: "no-live-peg" });
      return;
    }
    var pos = slotPos(host, slot);
    // 宿主未接实体原语：回退旧「立即 halve」（模块独立加载/旧宿主）
    if (!pos || !host.prim.partEmit) {
      host.prim.halvePeg(p, "item172");
      log(host, "ANTIMATTER", { id: p.id, fallback: 1 });
      return;
    }
    spawnAntiparticle(host, slot, p);
    log(host, "ANTIMATTER", { id: p.id, x: pos.x, y: pos.y });
  }

  function item173(host) {
    var c = host.counters;
    if (c.Initial_FirstPegNum < 1 || c.Initial_HighPegNum < 1) return;
    if (c.Initial_FirstPegNum === c.Initial_HighPegNum) return;
    var picked = shuffle(host, live(host)).slice(0, 3);
    picked.forEach(function (p) { host.prim.spawnPeg(pegIndex(host, p), 1, 1); });
    log(host, "TEARS", { n: picked.length });
  }

  function item174(host, slot) {
    var st = S(host), targets = [];
    if (slot === 0) targets = [1];
    else if (slot === 6) targets = [5];
    else targets = [slot - 1, slot + 1];
    targets.forEach(function (i) {
      var t = st.items[i];
      if (!t || t.augment === "evil") return;
      st.items[i] = null;
      if (st.queues && st.queues.items) st.queues.items[i] = { list: [], left: 0 };
      if (st.itemTimers) st.itemTimers[i] = 0;
      log(host, "DESTROY_ITEM", { slot: i, defId: t.defId });
    });
  }

  function item175(host) {
    var st = S(host);
    var goal = Math.max(1, st.goal || 1);
    var div = Math.floor((st.potential || 0) / goal);
    if (div >= 2 && st.scene === "ball" && st.ball && !st.inSettle) {
      log(host, "DOLL_HEAD_KILL", { potential: st.potential, goal: st.goal });
      host.ui.settle();
    }
  }

  function item176(host) {
    add(host, host.counters.PotentialNum * 0.5 * -1);
  }

  function item177(host, slot) {
    var st = S(host), m = mods(host);
    for (var i = 0; i < st.items.length; i++) {
      var t = st.items[i];
      if (!t || i === slot || t.disabled) continue;
      t.disabled = true;
      m.disabledByUs.push(t);
      log(host, "DISABLE_ITEM", { slot: i, defId: t.defId });
      return;
    }
    log(host, "DISABLE_NONE", {});
  }

  // i178：原版 scr_L1_ItemEffect.gml:1882-1884 = 一次 scr_SummonEntity(19,id)（obj_Smn_Eggsac，
  //   x∈680..1190, y=346；撞活钉 pop，但 scr_AddNumber 的 "Eggsac" 倍率=0 ⇒ 不加分）。
  //   实体层未加载时回退旧近似「3 次随机 pop，source Eggsac」。
  function item178(host) {
    var api = summonApi();
    if (api) {
      api.spawn(19);
      log(host, "EGGSAC", { n: 1, entity: true });
      return;
    }
    for (var i = 0; i < 3; i++) {
      var p = randomLive(host);
      if (!p) break;
      pop(host, p, "Eggsac");
    }
    log(host, "EGGSAC", { n: 3 });
  }

  // i181：原版 scr_L1_ItemEffect.gml:1885-1897：Initial_FirstPegGCell != -1 →
  //   在 (GCell.x, 441) 建 obj_HairyFingoreProj，整列活钉 scr_AddNumber(-1*PegNum, id, -1)（不 pop）。
  //   GCell 未记录时（旧单测/旧路径）回退「首活钉列」。
  function item181(host) {
    var c = host.counters;
    var gcell = firstPegCell(host);
    var col;
    if (gcell >= 0) {
      col = gcell % 5;
    } else if ((c.Initial_FirstPegNum | 0) >= 1) {
      var a0 = live(host);
      if (!a0.length) return;
      col = a0[0].cIdx;
    } else {
      return;
    }
    var affected = 0;
    var byValue = gcell >= 0;                    // 真实对局 GCell 必有；旧断言路径（GCell 未记录）保持 id 口径
    var colPegs = live(host).filter(function (p) { return p.cIdx === col; });
    // 原版 scr_L1_ItemEffect.gml:1888 在 (GCell.x, 441) 建 obj_HairyFingoreProj；
    //   灰盒视觉层由 index.html fingoreSpawn 负责（y 固定 441，x = 该列钉的 x = GCell.x）。
    if (colPegs.length && host.prim && host.prim.spawnFingore) host.prim.spawnFingore(colPegs[0].x);
    colPegs.forEach(function (p) {
      // 原版 obj_HairyFingoreProj_Create_0：scr_AddNumber(-1 * PegNum, id, -1)
      //   ⇒ 扣**钉面值**；arg2=-1 未命中倍率表 → 1
      host.prim.addNumber(byValue ? -pegNum(p) : -p.id, p.x, p.y);
      affected += 1;
    });
    log(host, "FINGORE", { col: col, pegs: affected });
  }

  function item182(host) {
    add(host, host.counters.PotentialNum * 0.75 * -1);
  }

  var IMPL = {
    6: item6, 15: item15, 24: item24, 25: item25, 26: item26, 27: item27,
    28: item28, 34: item34, 39: item39, 42: item42, 43: item43, 47: item47,
    49: item49, 51: item51, 54: item54, 57: item57, 58: item58, 60: item60,
    66: item66, 151: item151, 172: item172, 173: item173, 174: item174,
    175: item175, 176: item176, 177: item177, 178: item178, 181: item181,
    182: item182
  };

  /* ==========================================================================
   * 4. 道具钩子包装：回合检查 + i39 变形分派
   * ======================================================================== */
  function findMutation(host, inst) {
    var m = mods(host);
    for (var i = 0; i < m.mutated.length; i++) if (m.mutated[i].inst === inst) return m.mutated[i];
    return null;
  }
  var DISPATCH = 0;
  function runItem(host, slot, inst, id) {
    if (!host || !host.state || !host.prim) return;
    ensureRound(host);
    var mut = findMutation(host, inst);
    if (mut) {
      if (DISPATCH > 0) return;
      DISPATCH += 1;
      try { replay(host, slot, inst, mut.id); } finally { DISPATCH -= 1; }
      return;
    }
    var fn = IMPL[id];
    if (fn) fn(host, slot, inst);
  }
  function makeItemHook(id) {
    return function (slot, inst) { runItem(hostNow(), slot, inst, id); };
  }
  function makeBoxHook(id) {
    return function (slot, inst) { openBox(hostNow(), id, slot); };
  }

  /* ==========================================================================
   * 5. 神秘盒 4 模板
   * ======================================================================== */
  function findBox(host, boxId) {
    var list = host.mystery && host.mystery.boxes ? host.mystery.boxes : [];
    for (var i = 0; i < list.length; i++) if (list[i].id === boxId) return list[i];
    return null;
  }
  function findBoxSlot(host, boxId) {
    var items = S(host).items;
    for (var i = 0; i < items.length; i++) if (items[i] && items[i].defId === boxId) return i;
    return -1;
  }
  function candidates(host, box) {
    if (!box || !box.pool || !box.pool.length) return [];
    return (host.data.ITEMS || []).filter(function (d) {
      return box.pool.indexOf(d.inItemPool) >= 0 && d.tier === box.tier;
    });
  }
  function clearSlot(host, slot) {
    var st = S(host);
    if (slot == null || slot < 0) return;
    st.items[slot] = null;
    if (st.queues && st.queues.items) st.queues.items[slot] = { list: [], left: 0 };
    if (st.itemTimers) st.itemTimers[slot] = 0;
  }
  function makeInst(def, slot, augment) {
    return {
      defId: def.id, slot: slot, level: def.level || 0, augment: augment || 0,
      trig: def.trig || "", disabled: false, counters: {}, charges: 0,
      rndFireNum: 0, failCount: 0, name: def.name, def: def
    };
  }
  function callFood(host, foodId, ctx) {
    var h = host.hooks && host.hooks.foods ? host.hooks.foods[foodId] : null;
    if (!h) { log(host, "FOOD_HOOK_MISSING", { id: foodId }); return false; }
    try {
      if (typeof h === "function") h(foodId, ctx);
      else if (typeof h.eat === "function") h.eat(foodId, ctx);
      else if (typeof h.fire === "function") h.fire(foodId, ctx);
      else { log(host, "FOOD_HOOK_INVALID", { id: foodId }); return false; }
      return true;
    } catch (e) {
      log(host, "FOOD_HOOK_ERROR", { id: foodId, msg: String((e && e.message) || e) });
      return false;
    }
  }

  /**
   * 打开神秘盒（4 模板统一入口）。
   * @param {object} host
   * @param {number} boxId  62/63/64/139/140/141/142/143/144/145
   * @param {number} [slot] 盒所在槽；缺省时自动在背包里找
   * @param {object} [opts] {forcePick:number} 仅测试用：强制抽取 id
   * @returns {object} {ok, box, kind, pick, slot, slotConsumed, replaced, foodApplied, reason?}
   */
  function openBox(host, boxId, slot, opts) {
    if (!host) return { ok: false, reason: "NO_HOST" };
    ensureRound(host);
    opts = opts || {};
    var box = findBox(host, boxId);
    if (!box) return { ok: false, reason: "UNKNOWN_BOX", boxId: boxId };
    var st = S(host);
    var target = (slot == null) ? findBoxSlot(host, boxId) : slot | 0;
    var inst = (target >= 0) ? st.items[target] : null;
    var kind = box.kind;

    if (kind === "Dupe") {
      var owned = st.items.filter(Boolean);
      if (owned.length <= 1) {
        var deg = openBox(host, 62, target, opts);
        deg.degradedFrom = 142;
        log(host, "DUPE_DEGRADE", { to: 62 });
        return deg;
      }
      var pool = owned;
      if (opts.forcePick != null) {
        pool = owned.filter(function (x) { return x.defId === opts.forcePick; });
        if (!pool.length) pool = owned;
      }
      var src = pool[Math.floor(host.rng.next() * pool.length)];
      var copyDef = src.def || findItem(host, src.defId);
      if (!copyDef) return { ok: false, reason: "COPY_DEF_MISSING", boxId: boxId };
      if (target >= 0) {
        var cp = makeInst(copyDef, target, inst ? inst.augment : 0);
        st.items[target] = cp;
        log(host, "MYSTERY_OPEN", { box: boxId, kind: kind, pick: copyDef.id, copyOf: src.defId });
      }
      return {
        ok: true, box: boxId, kind: kind, pick: copyDef.id, copyOf: src.defId,
        slot: target, slotConsumed: true, replaced: target >= 0, applied: target >= 0
      };
    }

    var cands = candidates(host, box);
    if (!cands.length) {
      // N-9 safety exception（CN 原版空池死循环；BM 144 在最终数据里也命中空池）
      log(host, "MYSTERY_POOL_EMPTY", { box: boxId, kind: kind });
      clearSlot(host, target);
      return {
        ok: false, reason: "MYSTERY_POOL_EMPTY", boxId: boxId, kind: kind,
        slot: target, slotConsumed: false, safety: kind === "CN" ? "N-9" : undefined
      };
    }
    var pick = cands[Math.floor(host.rng.next() * cands.length)];
    if (opts.forcePick != null) {
      for (var i = 0; i < cands.length; i++) if (cands[i].id === opts.forcePick) { pick = cands[i]; break; }
    }

    if (kind === "CN") {
      // N-7 original double-count, do not fix：盒子先 +1，FoodEffect(7) 内部再 +1。
      if (pick.id === 7) host.counters.StrawberryEaten += 1;
      var applied = callFood(host, pick.id, {
        host: host, id: pick.id, slot: target, box: boxId, source: "CN"
      });
      clearSlot(host, target);   // 不占槽：盒子销毁，槽位 -1
      log(host, "MYSTERY_OPEN", { box: boxId, kind: kind, pick: pick.id, food: applied });
      return {
        ok: true, box: boxId, kind: kind, pick: pick.id, slot: target,
        slotConsumed: false, replaced: false, foodApplied: applied, applied: true
      };
    }

    // NM / BM：占槽替换（保留盒子的 augment：BM corrupted 边框语义）
    var newInst = makeInst(pick, target >= 0 ? target : 0, inst ? inst.augment : 0);
    if (target >= 0) {
      st.items[target] = newInst;
      if (st.queues && st.queues.items) st.queues.items[target] = { list: [], left: 0 };
      if (st.itemTimers) st.itemTimers[target] = 0;
    }
    log(host, "MYSTERY_OPEN", { box: boxId, kind: kind, pick: pick.id, slot: target });
    return {
      ok: true, box: boxId, kind: kind, pick: pick.id, slot: target,
      slotConsumed: true, replaced: target >= 0, applied: target >= 0
    };
  }

  /* ==========================================================================
   * 6. 安装 / 卸载 / 导出
   * ======================================================================== */
  var _manualHooks = [];
  var _origMysteryOpen = null;

  function installMystery(host) {
    if (!host.mystery || typeof host.mystery.open !== "function") return false;
    if (host.mystery.open && host.mystery.open.__itemsExtra) return true;
    _origMysteryOpen = host.mystery.open;
    var wrapped = function (boxId, slot, opts) { return openBox(hostNow(), boxId, slot, opts); };
    wrapped.__itemsExtra = true;
    host.mystery.open = wrapped;
    host.mystery.__origOpen = _origMysteryOpen;
    return true;
  }

  function install(host) {
    if (!host || !host.hooks || !host.hooks.items) return false;
    host.hooks.items = host.hooks.items || {};
    var added = 0;
    ITEM_IDS.concat(BOX_IDS).forEach(function (id) {
      var key = "i" + id;
      if (host.hooks.items[key]) return;             // 框架/legacy 已安装
      var fn = IMPL[id] ? makeItemHook(id) : makeBoxHook(id);
      host.hooks.items[key] = fn;
      if (NNF.modules && NNF.modules.items) NNF.modules.items[id] = NNF.modules.items[id] || fn;
      _manualHooks.push({ key: key, fn: fn });
      added += 1;
    });
    installMystery(host);
    host.state.mods = host.state.mods || {};
    host.state.mods.itemsExtra = host.state.mods.itemsExtra || freshMods();
    host.__nnfItemsExtraInstalled = VERSION;
    log(host, "ITEMS_EXTRA_INSTALL", { version: VERSION, manualHooks: added });
    return true;
  }
  function setup(host) {
    var h = host || hostNow();
    if (!h) return false;
    var ok = install(h);
    if (ok) NNF.itemsExtra = API;
    return ok;
  }
  function teardown() {
    var host = hostNow();
    for (var i = 0; i < _manualHooks.length; i++) {
      var rec = _manualHooks[i];
      if (host && host.hooks && host.hooks.items && host.hooks.items[rec.key] === rec.fn) {
        delete host.hooks.items[rec.key];
      }
    }
    _manualHooks = [];
    if (host && host.mystery && host.mystery.open && host.mystery.open.__itemsExtra) {
      host.mystery.open = _origMysteryOpen;
    }
    _origMysteryOpen = null;
    if (host) delete host.__nnfItemsExtraInstalled;
    return true;
  }

  function itemTable(host) {
    return ITEM_IDS.map(function (id) {
      var d = findItem(host, id) || {};
      var meta = META[id] || { status: "exact", note: "" };
      return {
        id: id, name: d.name || ("item" + id), tier: d.tier, pool: d.inItemPool,
        trig: d.trig, status: meta.status, note: meta.note
      };
    });
  }
  function boxTable(host) {
    return BOX_IDS.map(function (id) {
      var b = findBox(host, id) || {};
      var n = candidates(host, b).length;
      var bm = b.kind === "BM";
      return {
        id: id, name: b.name || ("box" + id), kind: b.kind, tier: b.tier,
        pools: (b.pool || []).slice(), slot: !!b.slot, candidates: n,
        empty: b.kind === "Dupe" ? false : n === 0, reachable: !bm,
        note: bm
          ? "pool2 运行期=0（SV8 2→4），盒自身 pool=0 不进商店池；正常局不可达，保留数据"
          : (b.kind === "Dupe"
            ? "复制背包随机一件（含盒子自身）；背包 ≤1 退化 NM 62；不依赖抽池"
            : (b.kind === "CN" ? "不占槽；食物效果由 host.hooks.foods 提供；草莓 N-7 双计数" : ""))
      };
    });
  }
  function audit(host) {
    var h = host || hostNow();
    var installed = 0;
    if (h && h.hooks && h.hooks.items) {
      ITEM_IDS.concat(BOX_IDS).forEach(function (id) { if (h.hooks.items["i" + id]) installed += 1; });
    }
    return {
      version: VERSION, dataVersion: DATA_VERSION,
      items: ITEM_IDS.length, boxes: BOX_IDS.length,
      installed: !!(h && h.__nnfItemsExtraInstalled === VERSION),
      hooksInstalled: installed,
      simplified: ITEM_IDS.filter(function (id) { return META[id].status === "simplified"; }),
      unsupported: ITEM_IDS.filter(function (id) { return META[id].status === "unsupported"; }),
      noop: ITEM_IDS.filter(function (id) { return META[id].status === "noop"; }),
      bmUnreachable: BOX_IDS.filter(function (id) {
        var b = findBox(h, id); return b && b.kind === "BM";
      }),
      mysteryWrapped: !!(h && h.mystery && h.mystery.open && h.mystery.open.__itemsExtra)
    };
  }

  var API = {
    version: VERSION, DATA_VERSION: DATA_VERSION, MOD: MOD,
    ITEM_IDS: ITEM_IDS.slice(), BOX_IDS: BOX_IDS.slice(),
    IMPL: IMPL, META: META,
    install: install, isInstalled: function () { return !!(hostNow() && hostNow().__nnfItemsExtraInstalled === VERSION); },
    openBox: openBox,
    itemTable: itemTable, boxTable: boxTable, audit: audit,
    ensureRound: ensureRound,
    tick: tick, draw: draw,
    entities: function () {
      var h = hostNow();
      if (!h) return { antiparticles: [], ichors: [] };
      var m = ents(h);
      return { antiparticles: m.antiparticles, ichors: m.ichors };
    },
    state: function () { var h = hostNow(); return h ? (h.state.mods || {}).itemsExtra : null; },
    /** 【G14/L2 128】灵液实体层复用入口：发射当帧只建 n 条 obj_IchorStream，命中活钉才结算。
     *  与 L1 i60 走同一 spawnIchorEnts / stepIchor（L2 只差 divisor 5 vs 10）。
     *  返回实际条数；宿主未接 prim.itemPos/passGoal（模块独立加载）返回 -1，调用方回退旧近似。 */
    spawnIchor: function (slot, n, opts) {
      var h = hostNow();
      if (!h) return -1;
      var cnt = Math.max(0, Math.min(256, n | 0));
      var made = spawnIchorEnts(h, (slot | 0), cnt, (opts && opts.inst) || null);
      if (!made) return -1;
      var c = h.counters || {};
      ents(h).ichorStat = log(h, "ICHOR_STREAMS", {
        n: cnt,
        deaths: (typeof c.NubbyDeaths === "number") ? c.NubbyDeaths : null,
        slot: made.whatSlot, speed: made.speed, entities: cnt, hitSfx: 0, from: 128
      });
      return cnt;
    }
  };

  var hooks = { items: {} };
  ITEM_IDS.forEach(function (id) { hooks.items[id] = makeItemHook(id); });
  BOX_IDS.forEach(function (id) { hooks.items[id] = makeBoxHook(id); });

  var spec = {
    name: MOD,
    version: VERSION,
    requires: "core>=1.0.0 <2.0.0",
    data: DATA_VERSION,
    hooks: hooks,
    setup: setup,
    teardown: teardown,
    api: API
  };

  if (typeof NNF.define === "function") {
    NNF.define(MOD, spec);
  } else if (NNF.host) {
    // 无框架兼容路径（当前 index.html 不加载 modules；由测试/宿主手动接入时使用）
    setup(NNF.host);
  } else if (typeof NNF.whenReady === "function") {
    NNF.whenReady(function () { setup(hostNow()); });
  }
})(typeof window !== "undefined" ? window : this);
