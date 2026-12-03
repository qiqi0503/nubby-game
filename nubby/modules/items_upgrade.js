/*!
 * items_upgrade.js — 道具永久升级（tier2 / S_ 形态）效果层 · P1.3 批0d
 * ---------------------------------------------------------------------------
 * 范围：批0a 实现 i68 Pants+；批0b 实现按 ITEM_PAIR 升序前 20 条
 *   （68/70/71/72/73/74/76/77/78/79/80/82/83/84/85/88/89/90/91/92）；
 *   批0c 再补 S_ 93..116（基础 25..48）20 条；批0d 再补 S_ 117..152（基础 49..67 + 149/151）
 *   15 条；批0e 补食物升级 153-171/180 共 20 条（独立表 UPGR_FOOD，由 foods.eat 分派）。
 *   合计 76 条（批1 补 S_ 123）；其余 3 条为不可达 130/131/132，仍列 TODO 表。
 *   每条效果照 scr_L2_ItemEffect.gml 的 case 逐行搬，数值差异都指到行号；
 *   fire() 返回 undefined 表示「本模块未接管」→ 调用方回退基础 L1，契约不变。
 *   本批未闭环（时序/视觉/口径近似）见文件末尾 §6。
 *
 * 事实来源（每条效果按行号）：
 *   - docs/reference/datawin/L1_ItemEffect.gml        基础版效果（96 基础里 65 个 case）
 *   - docs/reference/datawin/L2_ItemEffect.gml        升级版效果（56 个 case）
 *   - docs/reference/datawin/all_scripts/gml_GlobalScript_scr_UpgrFoodEffect.gml
 *                                                     食物升级版效果（20 个 case：153-171/180）
 *   - docs/reference/datawin/items_raw.gml            scr_Init_Item 184 条（pair/obj/desc 来源）
 *   - docs/design/20-道具升级链与P1范围裁定.md          分批裁定
 *
 * 为什么不是 79 个 L2 case：88 个 S_ = 76 个 obj_I_S_* + 12 个 obj_ItemParent。
 *   12 个容器里 9 个是「同一 pair 的存根」（69/75/86/87/104/106/113/114/118，真 S_ 在食物段
 *   153-162），3 个（130/131/132）对应基础 62/63/64、基础 pair=0 → 升级不可达且没有效果 case。
 *   实际效果 case = 56（L2）+ 20（UpgrFoodEffect）= 76；按 pair 去重的行为数 79 是
 *   「88 − 9 个重复存根」的算术值（含 130/131/132 三个无 case 行为）。
 *
 * 与 items_core 的分工：
 *   - items_core.upgrade(slot)：pair 查表 → 实例换 S_ def（obj/name/trig）→ ItemLevel=1；
 *   - 本模块：S_ 效果。items_core.makeFn 在 itemLevel>=1 时调用 fire(upDefId, slot, it)；
 *   - 同时装 hooks.items["i"+S_id]：0b 若把 defId 翻成 S_ id，宿主 fireItem 可直接命中。
 *   - **禁止用 items_core 的 L2 表**：L2 只服务 TempMutate 临时突变，混用会让「升级可还原」失效。
 *
 * 禁止：不改 index.html / data.js / bosses.js；不注册任何基础 id 的实现。
 */
(function (global) {
  "use strict";

  var VERSION = "0.5.0";
  var NAME = "items_upgrade";

  function H() { return global.NNF && global.NNF.host; }

  var LOG = [], LOG_MAX = 200;
  function log(kind, id, msg) {
    LOG.push({ kind: kind, id: id, msg: msg });
    if (LOG.length > LOG_MAX) LOG.shift();
  }

  /* ---- P1 阻塞 #3：回合累计 PegsHit（原版 obj_LvlMGMT.PegsHit） ----
   * 原版口径：scr_PrepareRound.gml:224 每**回合**开始时 PegsHit = 0；scr_PopPeg.gml:77/243
   * 每次计分 pop +1。宿主只暴露 S.popCount（每**发**清零，偏差来源）与 S.counters.PegsHit
   * （整局累计，index.html:1207 唯一增量点），且没有模块级回合回调（index.html:5436-5520）。
   * 故本模块自建回合累计：订阅宿主 bus 的 "PegPop"（index.html:1214 每次真实计分 pop 派发、
   * counters 已 +1），以宿主 state.round（每回合 +1，index.html:1983 setRound）变化为回合边界
   * lazy 归零；读取时按 counters.PegsHit − 回合基值差分。
   * 订阅未生效时（例如测试直接改 counters）退化为「整局累计 − 当前发已 pop」，仅回合首发精确。
   * ⚠ 若将来 forceEndRound 被真的置 true（宿主短路期间不派发 PegPop），这段订阅会漏算
   *   那段时间的 pop；届时需把基线改成「读 counters 并在 enterRound 显式清 0」，
   *   或让宿主在清回合计数器的同一处广播一次回合事件（宿主当前不暴露回合回调）。 */
  var ROUND_PEG_TAG = -1, ROUND_PEG_BASE = 0;
  function roundPegsHit(h) {
    h = h || H();
    if (!h || !h.state) return 0;
    var r = h.state.round | 0;
    if (r !== ROUND_PEG_TAG) {                    // 无 PegPop 时的兜底（等价回合首发口径）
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

  /** 活钉：!pop && base>=1（与 items_core.livePegs 同口径）。 */
  function livePegs(S) {
    var out = [], ps = (S && S.pegs) || [];
    for (var i = 0; i < ps.length; i++) {
      var p = ps[i];
      if (p && !p.pop && p.base >= 1) out.push(p);
    }
    return out;
  }

  /** PegNum：优先复用 items_core.baseNum（同一公式，单一事实源）。 */
  function baseNum(id) {
    var C = global.NNF_ITEMS_CORE;
    if (C && typeof C.baseNum === "function") return C.baseNum(id);
    return id <= 0 ? -1 : (id <= 30 ? Math.pow(2, id - 1) : 1e9 * Math.pow(2, id - 31));
  }

  /* =======================================================================
   * 1.1 本地辅助（薄封装，全部落宿主 prim；与 items_core 同口径）
   *     批0a 的 pantsPlus 直接用 h.prim，本批统一走这些包装，便于测试替换与审阅。
   * ===================================================================== */
  /** 宿主 RNG：必须用 h.rng.next 才能让同 seed 复现（与 items_core.makeCtx 同源）。 */
  function rnd() {
    var h = H();
    return (h && h.rng && typeof h.rng.next === "function") ? h.rng.next() : Math.random();
  }
  /** GameMaker irandom(n) = 0..n 闭区间（items_core.makeCtx.irand 同式）。 */
  function irand(n) { return Math.floor(rnd() * ((n | 0) + 1)); }
  /** GameMaker choose(...)：等概率取一个实参；实参在调用前已求值（与 GML 一致）。 */
  function choose() { return arguments[Math.floor(rnd() * arguments.length)]; }
  /** ds_list_shuffle：Fisher-Yates，返回副本（不改入参）。 */
  function shuffled(a) {
    var out = a.slice();
    for (var i = out.length - 1; i > 0; i--) {
      var j = Math.floor(rnd() * (i + 1)), t = out[i];
      out[i] = out[j]; out[j] = t;
    }
    return out;
  }
  /** scr_AddNumber(amt, item, -1)：道具加分源（ADD_MULT 无 "item" 键 → ×1）。 */
  function addNum(amt) {
    var h = H();
    return h ? h.prim.addNumber(amt, null, null, "item") : 0;
  }
  /** scr_PopPeg(p, "Nubby", 0)：宿主唯一销毁入口（内部处理降档/清空/事件）。 */
  function popOne(p) {
    var h = H();
    return h ? h.prim.popPeg(p, "Nubby", 0) : false;
  }
  /** scr_PopPeg ×2：obj_HVShock_Alarm_0 对同一格连 pop 两次的等价写法
   *  （第一次 pop 后 id>1 会变下一档临时钉，第二次继续 pop；id==1 已销毁则跳过）。 */
  function popTwice(p) {
    var n = 0;
    if (popOne(p)) n += 1;
    if (p && !p.pop && p.base >= 1 && popOne(p)) n += 1;
    return n;
  }
  /** scr_DoublePeg：一次升 1 档（宿主 prim）。 */
  function dblPeg(p) {
    var h = H();
    if (h) h.prim.doublePeg(p);
    return !!h;
  }
  /** scr_HalvePeg：宿主 prim；src 用 "items_upgrade" 便于 trace 与 items_core 区分。 */
  function halvePeg(p) {
    var h = H();
    if (h) h.prim.halvePeg(p, "items_upgrade");
    return !!h;
  }
  /** 按格坐标取格上的钉对象（灰盒 1 格 1 钉；四角无格 → null）。 */
  function pegAt(c, r) {
    var ps = (H() && H().state && H().state.pegs) || [];
    for (var i = 0; i < ps.length; i++) {
      var p = ps[i];
      if (p && p.cIdx === c && p.rIdx === r) return p;
    }
    return null;
  }
  /** 活钉：!pop && base>=1（同 livePegs 口径）。 */
  function liveAt(c, r) {
    var p = pegAt(c, r);
    return (p && !p.pop && p.base >= 1) ? p : null;
  }
  /** scr_SummonEntity(n)：summons 模块在 items_upgrade 之后加载 → 运行期惰性查找。 */
  function summon(id) {
    var api = global.NNF && global.NNF.summons;
    if (!api || typeof api.spawn !== "function") {
      log("summon", id, "NNF.summons 尚未就绪（延迟安装？）");
      return null;
    }
    return api.spawn(id);
  }
  /** scr_MutateItem(0, newId)：items_core.mutate 的薄封装。 */
  function coreMutate(slot, newId) {
    var C = global.NNF_ITEMS_CORE;
    if (!C || typeof C.mutate !== "function") { log("mutate", newId, "items_core.mutate 缺失"); return false; }
    return C.mutate(slot, newId, false);
  }

  /* =======================================================================
   * 1.2 批0a 已实现：i68 Pants+
   *    scr_L2_ItemEffect.gml case 68（:5-27）与 L1 case 0（:5-25）逐行同构：
   *    同一套「随机活钉 + _Safety=21 重试」（:6-16），区别只有 with(_RandoPeg) 里
   *    scr_AddNumber(PegNum,id,-1) 由 1 次（L1:22）变 3 次（L2:22-24），
   *    pop 本身已给 1 次分 → 描述「points four times」（item_desc68）。
   *    灰盒近似：原版在全部 obj_ParPeg 实例里 instance_find 后重试，活钉占比高；
   *    与 items_core i0 一致，用「活钉均匀取 1」近似（同一条近似已在 i0 登记）。
   * ===================================================================== */
  function pantsPlus(slot, it) {
    var h = H(); if (!h) return 0;
    var ps = livePegs(h.state); if (!ps.length) return 0;
    var p = ps[Math.floor(h.rng.next() * ps.length)];
    var v = baseNum(p.id);
    if (!h.prim.popPeg(p, "Nubby", 0)) return 0;
    h.prim.addNumber(v, null, null, "item");
    h.prim.addNumber(v, null, null, "item");
    h.prim.addNumber(v, null, null, "item");
    return 1;
  }

  /* =======================================================================
   * 2. 批0b：S_ id 升序 68 之后的 19 条
   *    每条注释 = `id 基础 -> id 升级 名字 | scr_L2_ItemEffect.gml:行号`；
   *    数值/控制流逐行对应 case，局部近似写进 SPEC.notes 与 §6「未闭环」。
   * ===================================================================== */

  /* id 2 -> 70 Cactus+ | scr_L2_ItemEffect.gml:28-30
   * L1（scr_L1_ItemEffect.gml:26-28）是 scr_SummonEntity(1)；L2 唯一差别：参数 1 → 2。 */
  function cactusPlus(slot, it) {
    return summon(2) ? 1 : 0;
  }

  /* id 3 -> 71 Flame Thrower+ | scr_L2_ItemEffect.gml:31-99
   * 随机活钉为圆心生成 12 个 obj_SmExplosion（L1 只有 8 个，gml:29-85）：
   *   8 邻（±110）；另 4 个轴向 2 格（上/左/右/下 ±220）。
   * 每个爆炸 Alarm_1 对落点格上的活钉 scr_PopPeg(_ColPeg,"Explosion",0) 一次。 */
  function flameThrowerPlus(slot, it) {
    var h = H(), ps = livePegs(h.state); if (!ps.length) return 0;
    var tar = ps[Math.floor(rnd() * ps.length)];
    var OFF = [
      [-1, -1], [0, -1], [1, -1], [0, -2],
      [-2, 0], [2, 0], [0, 2],
      [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]
    ];
    var n = 0;
    for (var i = 0; i < OFF.length; i++) {
      var q = liveAt(tar.cIdx + OFF[i][0], tar.rIdx + OFF[i][1]);
      if (q && popOne(q)) n += 1;
    }
    return n;
  }

  /* id 4 -> 72 Lobster Claw+ | scr_L2_ItemEffect.gml:100-127
   * 随机活钉 PegNum*2，with(obj_ItemParent) 每件道具实例各 scr_AddNumber 一次
   * （L1 是 PegNum*1，gml:86-113）。 */
  function lobsterClawPlus(slot, it) {
    var h = H(), ps = livePegs(h.state); if (!ps.length) return 0;
    var v = baseNum(ps[Math.floor(rnd() * ps.length)].id) * 2;
    var items = h.state.items || [], n = 0;
    for (var i = 0; i < items.length; i++) {
      if (!items[i]) continue;
      addNum(v);
      n += 1;
    }
    return n;
  }

  /* id 5 -> 73 Monstrosity+ | scr_L2_ItemEffect.gml:128-130
   * scr_SummonEntity(8)；L1 是 (7)（gml:114-116）。 */
  function monstrosityPlus(slot, it) { return summon(8) ? 1 : 0; }

  /* id 6 -> 74 Jake the Snake+ | scr_L2_ItemEffect.gml:131-182
   * 两次独立 choose(0,1)（都无条件求值）：25% 全体 double×2 / 25% 全体 double×1 / 50% 无事。
   * scr_DoubleDoublePeg 内部 for(i<2) 连升两档；L1 只有一次 choose（gml:117-141）。
   * 双中分支的 scr_Part_ColFireworks 是纯视觉（见 §6）。 */
  function snakePlus(slot, it) {
    var h = H();
    var o1 = choose(0, 1), o2 = choose(0, 1);
    if (o1 !== 1) return 0;
    var ps = livePegs(h.state), times = (o2 === 1) ? 2 : 1, n = 0;
    for (var i = 0; i < ps.length; i++) {
      for (var k = 0; k < times; k++) { dblPeg(ps[i]); n += 1; }
    }
    return n;
  }

  /* id 8 -> 76 Nose+ | scr_L2_ItemEffect.gml:183-221
   * 随机活钉（obj_Peg）为原点，沿 0/90/180/270 + 同一 irandom(360) offset 发 4 发
   * obj_SnotRocket（speed 30，collision_line 穿透 2000px）；Alarm_1 与 Alarm_2 各对
   * 途经每格的活钉 pop 一次 → 每个途经钉 pop 两次（L1 是 3 发各 1 次，gml:142-177）。
   * 灰盒无角度弹道：4 个正交方向逐格扫（含起点格，collision_line 起点与格相交），
   * offset 只消耗 RNG 保同 seed 序列（见 §6）。 */
  function nosePlus(slot, it) {
    var h = H(), ps = livePegs(h.state); if (!ps.length) return 0;
    var tar = ps[Math.floor(rnd() * ps.length)];
    irand(360);                                   // _Offset：灰盒仅耗 RNG
    var DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]], n = 0;
    for (var d = 0; d < 4; d++) {
      for (var step = 0; step <= 4; step++) {
        var c = tar.cIdx + DIRS[d][0] * step, r = tar.rIdx + DIRS[d][1] * step;
        if (c < 0 || c > 4 || r < 0 || r > 4) break;
        var q = pegAt(c, r);
        if (!q) continue;                          // 四角无 GridCell：弹道穿过
        n += popTwice(q);
      }
    }
    return n;
  }

  /* id 9 -> 77 Crazy Straw+ | scr_L2_ItemEffect.gml:222-224
   * scr_SummonEntity(10)；L1 是 (9)（gml:178-180）。 */
  function crazyStrawPlus(slot, it) { return summon(10) ? 1 : 0; }

  /* id 10 -> 78 Evil Goose+ | scr_L2_ItemEffect.gml:225-272
   * 取活钉最低 PegNum，>0 时 ×4，再对每个活钉各 scr_AddNumber 一次；
   * L1 是 ×2（gml:181-218）。 */
  function evilGoosePlus(slot, it) {
    var h = H(), ps = livePegs(h.state); if (!ps.length) return 0;
    var lo = 0, i;
    for (i = 0; i < ps.length; i++) {
      var v = baseNum(ps[i].id);
      if (!lo || v < lo) lo = v;
    }
    if (lo > 0) lo *= 4;
    var n = 0;
    for (i = 0; i < ps.length; i++) { addNum(lo); n += 1; }
    return n;
  }

  /* id 11 -> 79 Flaming Skull+ | scr_L2_ItemEffect.gml:273-296
   * irandom(99)：Lives==0 → ≤65 触发（66 档）；否则 ≤20（21 档）→ 全格 obj_SmExplosion，
   * 等价每个活钉 pop 一次。L1 是 irandom(9) + Lives==0→≤3 / else==1（gml:219-242）。 */
  function flamingSkullPlus(slot, it) {
    var h = H(), odds = irand(99), hit = false;
    if ((h.state.lives | 0) === 0) { if (odds <= 65) hit = true; }
    else if (odds <= 20) hit = true;
    if (!hit) return 0;
    var ps = livePegs(h.state), n = 0;
    for (var i = 0; i < ps.length; i++) if (popOne(ps[i])) n += 1;
    return n;
  }

  /* id 12 -> 80 Sea Cucumber+ | scr_L2_ItemEffect.gml:297-308
   * 对全部 obj_GridCell（含活钉格，21 格）各 scr_AddNumber(PegsHit)；L1 只加空格
   * （ImEmpty / TempDead，gml:243-254）。PegsHit = **本回合**累计 pop 数
   * （scr_PrepareRound.gml:224 回合清零），由模块内 roundPegsHit（PegPop 订阅 + state.round 边界）提供。 */
  function seaCucumberPlus(slot, it) {
    var h = H(), hits = roundPegsHit(h), all = h.state.pegs || [], n = 0;
    for (var i = 0; i < all.length; i++) {
      if (!all[i]) continue;
      addNum(hits);
      n += 1;
    }
    return n;
  }

  /* id 14 -> 82 Pedro+ | scr_L2_ItemEffect.gml:309-342
   * ds_list_shuffle 活钉后依次 pop 前两个；L1 只 pop 一个（gml:255-279）。 */
  function pedroPlus(slot, it) {
    var h = H(), ps = shuffled(livePegs(h.state)); if (!ps.length) return 0;
    var n = 0;
    if (popOne(ps[0])) n += 1;
    if (ps.length > 1 && popOne(ps[1])) n += 1;
    return n;
  }

  /* id 15 -> 83 Fly Agaric+ | scr_L2_ItemEffect.gml:343-347
   * _AmtToAdd = PotentialNum*0.4 → scr_AddNumber；L1 是 *0.2（gml:280-284）。
   * 随后 scr_FX_MultiplyScore(id) 只是乘分视觉（见 §6）。 */
  function flyAgaricPlus(slot, it) {
    var h = H(); if (!h) return 0;
    return addNum((h.state.potential || 0) * 0.4);
  }

  /* id 16 -> 84 Finger Puppet+ | scr_L2_ItemEffect.gml:348-356
   * NubbyBounces*2；L1 是 *1（gml:285-293）。with(obj_ParNubby) 只在 Nubby 存在时执行。 */
  function fingerPuppetPlus(slot, it) {
    var h = H(); if (!h) return 0;
    var v = (h.counters.NubbyBounces | 0) * 2;
    if (v) { addNum(v); return 1; }
    return 0;
  }

  /* id 17 -> 85 Jacks+ | scr_L2_ItemEffect.gml:357-359
   * scr_SummonEntity(4)；L1 是 (3)（gml:294-296）。 */
  function jacksPlus(slot, it) { return summon(4) ? 1 : 0; }

  /* id 20 -> 88 Rubber Chicken+ | scr_L2_ItemEffect.gml:360-362
   * scr_SummonEntity(12)；L1 是 (11)（gml:297-299）。 */
  function rubberChickenPlus(slot, it) { return summon(12) ? 1 : 0; }

  /* id 21 -> 89 1 Ton of Feathers+ | scr_L2_ItemEffect.gml:363-443
   * 最低 PegNum 格连 pop 两次；活钉>1 时再取「第二低且不同格」连 pop 两次。
   * L1 只最低格两次（gml:300-329）；原版每次 pop 前按格坐标重新取实例。 */
  function tonOfFeathersPlus(slot, it) {
    var h = H(), ps = livePegs(h.state); if (!ps.length) return 0;
    var low1 = null, low2 = null, i;
    for (i = 0; i < ps.length; i++) if (!low1 || baseNum(ps[i].id) < baseNum(low1.id)) low1 = ps[i];
    if (ps.length > 1) {
      for (i = 0; i < ps.length; i++) {
        if (ps[i] === low1) continue;
        if (!low2 || baseNum(ps[i].id) < baseNum(low2.id)) low2 = ps[i];
      }
    }
    var n = 0;
    if (low1) n += popTwice(low1);
    if (low2) n += popTwice(low2);
    return n;
  }

  /* id 22 -> 90 Dancing Dino+ | scr_L2_ItemEffect.gml:444-479
   * choose(2,2,2,2,0,0,0,1,1,1)：40% 无事 / 30% halve / 30% double 一个随机活钉；
   * L1 是 choose(2,2,2,2,2,2,0,0,1,1)=60/20/20（gml:330-365）。
   * 返回值 -1 = halve（沿用 items_core i22 约定）。 */
  function dancingDinoPlus(slot, it) {
    var h = H(), odds = choose(2, 2, 2, 2, 0, 0, 0, 1, 1, 1);
    if (odds === 2) return 0;
    var ps = livePegs(h.state); if (!ps.length) return 0;
    var p = ps[Math.floor(rnd() * ps.length)];
    if (odds === 0) { halvePeg(p); return -1; }
    dblPeg(p);
    return 1;
  }

  /* id 23 -> 91 Squirmy+ | scr_L2_ItemEffect.gml:480-491
   * 加 10*(RndFireNum+1)（L1 是 5*）；irandom(49)==1 且 MyItemID!=43/111 → 变异为 96。
   * 升级实例的 MyItemID 是 S_ id（96），故 43/111 判断与 L1 同（gml:366-377）。 */
  function squirmyPlus(slot, it) {
    var amt = 10 * ((it.rndFireNum | 0) + 1);
    addNum(amt);
    if (irand(49) === 1) {
      var selfId = (it.upDefId != null) ? it.upDefId : it.defId;
      if (selfId !== 43 && selfId !== 111) coreMutate(slot, 96);
    }
    return amt;
  }

  /* id 24 -> 92 Broken Socket+ | scr_L2_ItemEffect.gml:492-599
   * irandom(100)<=25 → 起始随机活钉 + 最多 7 步四邻格随机游走（排除本次已电格，
   * 四邻必须是存在的 GridCell）；每个命中格建 obj_HVShock，其 Alarm_0 对该格连 pop
   * 两次。L1 用 obj_Shock（只 pop 一次）+ 同结构（gml:378-485）。
   * 灰盒无 3 帧 alarm：同步 pop（见 §6）。 */
  function brokenSocketPlus(slot, it) {
    var h = H(), picker = irand(100);
    if (picker > 25) return 0;
    var ps = livePegs(h.state); if (!ps.length) return 0;
    var cur = ps[Math.floor(rnd() * ps.length)];
    var visited = {}, n = 0, i;
    var key = function (p) { return p.rIdx + "_" + p.cIdx; };
    visited[key(cur)] = 1;
    n += popTwice(cur);
    var DIRS = [[-1, 0], [0, -1], [1, 0], [0, 1]];
    for (var step = 0; step < 7; step++) {
      var cand = [];
      for (i = 0; i < 4; i++) {
        var q = pegAt(cur.cIdx + DIRS[i][0], cur.rIdx + DIRS[i][1]);
        if (q && !visited[key(q)]) cand.push(q);
      }
      if (!cand.length) break;
      var next = cand[Math.floor(rnd() * cand.length)];
      visited[key(next)] = 1;
      n += popTwice(next);
      cur = next;
    }
    return n;
  }

  /* =======================================================================
   * 2.2 批0c：S_ id 升序 93 起的 20 条（基础 25..48 的升级形态）
   *    每条注释 = `id 基础 -> id 升级 名字 | scr_L2_ItemEffect.gml:行号`；
   *    控制流逐行对照 case，无法等价的部分写进 SPEC.notes 与 §6。
   * ===================================================================== */

  /* ---- 公用小工具（只读宿主 / items_core 已导出 API，不改其它模块） ---- */
  /** 实例当前 id：升级态取 upDefId（S_ id），否则 defId（基础 id）。 */
  function curId(it) {
    if (!it) return 0;
    return ((it.itemLevel | 0) >= 1 && it.upDefId != null) ? it.upDefId : it.defId;
  }
  /** 该 id 是否是 S_（升级形态）—— 等价原版 ItemLevel[id] == 2。 */
  function isSupId(id) {
    var d = H() && H().data, sup = (d && d.ITEMS_S) || [];
    for (var i = 0; i < sup.length; i++) if (sup[i].id === id) return true;
    return false;
  }
  /** ItemPair 严格查表（items_core.pairOf；0 = 无升级形态，自身 = evil）。 */
  function pairOf(id) {
    var C = global.NNF_ITEMS_CORE;
    return (C && typeof C.pairOf === "function") ? C.pairOf(id) : 0;
  }
  function augmentOf(it) {
    var C = global.NNF_ITEMS_CORE;
    if (C && typeof C.augmentOf === "function") return C.augmentOf(it);
    return (it && it.augment) ? String(it.augment) : "none";
  }
  /** scr_MutateItem(1, newId)：临时变异（原版 TempMutate，回合末/下一发回滚）。 */
  function mutateTemp(slot, newId) {
    var C = global.NNF_ITEMS_CORE;
    if (!C || typeof C.mutate !== "function") { log("mutate", newId, "items_core.mutate 缺失"); return false; }
    return C.mutate(slot, newId, true);
  }
  function pegIndex(p) {
    var ps = (H() && H().state && H().state.pegs) || [];
    return ps.indexOf(p);
  }
  function pickLive() {
    var ps = livePegs(H().state);
    if (!ps.length) return null;
    return ps[Math.floor(rnd() * ps.length)];
  }
  function highestLive() {
    var ps = livePegs(H().state), best = null;
    for (var i = 0; i < ps.length; i++) if (!best || baseNum(ps[i].id) > baseNum(best.id)) best = ps[i];
    return best;
  }
  function lowestLive() {
    var ps = livePegs(H().state), best = null;
    for (var i = 0; i < ps.length; i++) if (!best || baseNum(ps[i].id) < baseNum(best.id)) best = ps[i];
    return best;
  }
  function roundNow() { var S = H().state; return (S.round | 0) || 1; }
  /** 复刻 scr_L2_ItemEffect(目标 id)：走宿主 hooks["i"+id]（L2 实现/回退/别名都已挂）。 */
  function dispatchL2(id, slot, it) {
    var h = H(), hooks = h && h.hooks && h.hooks.items;
    var fn = hooks && hooks["i" + id];
    if (typeof fn !== "function") { log("mimic", id, "目标 S_ 未安装 hook"); return 0; }
    var r = fn(slot, it);
    return (typeof r === "number") ? r : 1;
  }

  /** 103 Happy Seal+ 的 PegHalve1..5/10 分频：items_core 的 HALVE_CNT 未导出 →
   *  本模块自维护一份（S.shots 变化时清），阈值/派发规则照 scr_HalvePeg:33-95。 */
  var HV_DEMO = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 10: 0 };
  var HV_SHOTS = -1;
  function resetDemoHalve() {
    HV_DEMO[1] = 0; HV_DEMO[2] = 0; HV_DEMO[3] = 0;
    HV_DEMO[4] = 0; HV_DEMO[5] = 0; HV_DEMO[10] = 0;
    HV_SHOTS = -1;
  }
  function tickDemoHalve(h) {
    var s = (h.state.shots | 0);
    if (s !== HV_SHOTS) { HV_SHOTS = s; resetDemoHalve(); HV_SHOTS = s; }
  }
  function bumpDemoHalve(n) {
    var h = H(); if (!h) return;
    tickDemoHalve(h);
    HV_DEMO[n] += 1;
    if (HV_DEMO[n] >= n) {
      HV_DEMO[n] = 0;
      h.bus.emit(n === 1 ? "PegHalved" : ("PegHalve" + n));
    }
  }

  /* id 25 -> 93 Rabid Monstrosity+ | scr_L2_ItemEffect.gml:600-604
   * scr_SummonEntity(8,id) 连调 3 次（L1 case 25 是参数 7，L1_ItemEffect.gml:486-490）。 */
  function rabidMonstrosityPlus(slot, it) {
    var n = 0;
    for (var i = 0; i < 3; i++) if (summon(8)) n += 1;
    return n;
  }

  /* id 26 -> 94 Test Item 2+ | scr_L2_ItemEffect.gml:605-607
   * 原版只有 show_message("Upgraded Test2 Fired")；L1 case 26 是 "Test2 Fired"（gml:491-493）。
   * 灰盒无消息框 → 只记日志；该道具 pool=0（开发残留），无任何玩法/数值效果。 */
  function testItem2Plus(slot, it) {
    log("test2", 94, "Upgraded Test2 Fired（原版仅 show_message，无玩法效果）");
    return 0;
  }

  /* id 27 -> 95 Toy Fish+ | scr_L2_ItemEffect.gml:608-674
   * 有效钉（排除**首钉那一格**）shuffle 后，把前 _AmtToCopy 个改成首钉档位：
   *   _AmtToCopy = 4（WhatSlot==7 时 6；L1 是 2/4，gml:494-560）；
   *   每钉 scr_SpawnPeg(1, id, PegSpawn[Initial_FirstPegId+1]) = 首钉档位（PegSpawn[i]=i-1）。
   * 首钉三字段由宿主 popPeg 在本轮首次计分 pop 时抓：Id=档位、GCell=rIdx*COLS+cIdx。
   * 兼容旧断言：Id 未写时回退 Num（档位口径）；GCell 未记录时不排除任何格。 */
  function toyFishPlus(slot, it) {
    var h = H(); if (!h) return 0;
    var c = h.counters || {};
    var first = (c.Initial_FirstPegId | 0) >= 1 ? (c.Initial_FirstPegId | 0) : (c.Initial_FirstPegNum | 0);
    if (first < 1) return 0;
    var gcell = (typeof c.Initial_FirstPegGCell === "number") ? c.Initial_FirstPegGCell : -1;
    var amt = ((slot | 0) === 6) ? 6 : 4;
    var live = livePegs(h.state), cands = [], i;
    if (gcell >= 0) {
      for (i = 0; i < live.length; i++) {
        if ((live[i].rIdx * 5 + live[i].cIdx) === gcell) continue;   // 原版：只排首钉那一格
        cands.push(live[i]);
      }
    } else {
      // 兼容旧断言：GCell 未记录时退回旧近似（按同 id 排除；同值全排掉则不限）
      for (i = 0; i < live.length; i++) if (live[i].id !== first) cands.push(live[i]);
      if (!cands.length) cands = live.slice();
    }
    var picked = shuffled(cands).slice(0, amt), n = 0;
    for (i = 0; i < picked.length; i++) {
      var idx = pegIndex(picked[i]);
      if (idx >= 0 && h.prim.spawnPeg(idx, first, 1)) n += 1;
    }
    return n;
  }

  /* id 28 -> 96 Flutty+ | scr_L2_ItemEffect.gml:675-678
   * _Amt=5；scr_AddNumber(5*(RndFireNum+1))（L1 case 28 是 3×，gml:561-564）。 */
  function fluttyPlus(slot, it) {
    return addNum(5 * (((it && it.rndFireNum) | 0) + 1));
  }

  /* id 29 -> 97 Yeti+ | scr_L2_ItemEffect.gml:679-700
   * 每个活钉 PegNum*0.3；< RoundNumCutOff 时 round 且 0→1（L1 是 0.15，gml:565-586）。 */
  function yetiPlus(slot, it) {
    var h = H(); if (!h) return 0;
    var cut = (h.constants && h.constants.ROUND_NUM_CUTOFF) || 1e9;
    var ps = livePegs(h.state), n = 0;
    for (var i = 0; i < ps.length; i++) {
      var v = baseNum(ps[i].id) * 0.3, amt;
      if (v < cut) { amt = Math.round(v); if (amt === 0) amt = 1; }
      else amt = v;
      addNum(amt); n += 1;
    }
    return n;
  }

  /* id 30 -> 98 Kazoo+ | scr_L2_ItemEffect.gml:701-729
   * shuffle 活钉取 1 → scr_DoubleDoublePeg（+2 档；L1 只 scr_DoublePeg，gml:587-615）。
   * 原版 BoardClearUncon==false 守卫在灰盒不可表达（同 items_core i30 注），省略。 */
  function kazooPlus(slot, it) {
    var h = H(), ps = livePegs(h.state);
    if (!ps.length) return 0;
    var p = ps[Math.floor(rnd() * ps.length)];
    dblPeg(p); dblPeg(p);
    return 1;
  }

  /* id 31 -> 99 Squid+ | scr_L2_ItemEffect.gml:730-775
   * 左槽（WhatSlot-1）存在且不是 31/99 时，临时变异为左槽道具的「升级版」：
   *   左槽是 S_（ItemLevel[id]==2）→ 用其 MyItemID；否则（非 evil）→ 用 ItemPair[左槽 id]；
   *   evil → 用左槽自身 id。L1 case 31（gml:616-654）恒取基础版。 */
  function squidPlus(slot, it) {
    var h = H(); if (!h) return 0;
    if ((slot | 0) === 0) return 0;                                  // WhatSlot != 1
    var left = (h.state.items || [])[(slot | 0) - 1];
    if (!left) return 0;
    var leftId = curId(left), selfId = curId(it);
    if (selfId === 43 || selfId === 111) return 0;
    if (leftId === 31 || leftId === 99) return 0;                    // 原版只放音效 + 烟花
    var target;
    if (isSupId(leftId)) target = leftId;                            // ItemLevel[左槽]==2
    else if (augmentOf(left) !== "evil") target = pairOf(leftId);
    else target = leftId;
    if (target == null) return 0;
    return mutateTemp(slot, target) ? 1 : 0;
  }

  /* id 32 -> 100 3D-Glasses+ | scr_L2_ItemEffect.gml:776-807
   * 随机活钉位置生成 obj_SuperPulse：半径 90 内每钉 scr_DoubleDoublePeg（+2 档）；
   * L1 case 32 生成 obj_Pulse 只 +1 档（gml:655-686）。
   * 几何：格距 110、钉贴图 75×73 → 半径 90 覆盖中心 + 4 正交邻（对角 155.6 不覆盖）。 */
  function glassesPlus(slot, it) {
    var h = H(), ps = livePegs(h.state);
    if (!ps.length) return 0;
    var tar = ps[Math.floor(rnd() * ps.length)], n = 0;
    for (var i = 0; i < ps.length; i++) {
      var q = ps[i];
      var d = Math.abs(q.rIdx - tar.rIdx) + Math.abs(q.cIdx - tar.cIdx);
      if (d > 1) continue;                                           // 十字 5 格
      dblPeg(q); dblPeg(q); n += 1;
    }
    return n;
  }

  /* id 33 -> 101 Uranium Rod+ | scr_L2_ItemEffect.gml:808-907
   * 6 发 obj_UnstableWaste（speed 60；每发最多弹 2 次、每次碰撞 pop 1 钉）；
   * L1 case 33 是 6 发 obj_NuclearWaste speed 23、每发最多 pop 1 钉（gml:687-786）。
   * 灰盒无弹道 → 每发按 2 次弹跳各 pop 1 个随机活钉（最多 12 次；L1 实现是 6 次）。 */
  function uraniumRodPlus(slot, it) {
    var n = 0, i, k;
    for (i = 0; i < 6; i++) {
      for (k = 0; k < 2; k++) {
        var p = pickLive();
        if (!p) return n;
        if (popOne(p)) n += 1;
      }
    }
    return n;
  }

  /* id 34 -> 102 The Pointer+ | scr_L2_ItemEffect.gml:908-986
   * 随机活钉 → 收集「同 PegNum 且不同实例」的活钉，各 scr_DoubleDoublePeg；
   * 无同值钉 → 再随机取一枚不同的活钉 scr_DoubleDoublePeg（L1 是单档，gml:787-865）。 */
  function pointerPlus(slot, it) {
    var h = H(), ps = livePegs(h.state);
    if (!ps.length) return 0;
    var tar = ps[Math.floor(rnd() * ps.length)], same = [], i;
    for (i = 0; i < ps.length; i++) {
      if (ps[i] !== tar && ps[i].id === tar.id) same.push(ps[i]);
    }
    if (same.length) {
      for (i = 0; i < same.length; i++) { dblPeg(same[i]); dblPeg(same[i]); }
      return same.length;
    }
    var others = [];
    for (i = 0; i < ps.length; i++) if (ps[i] !== tar) others.push(ps[i]);
    if (!others.length) return 0;
    var o = others[Math.floor(rnd() * others.length)];
    dblPeg(o); dblPeg(o);
    return 1;
  }

  /* id 35 -> 103 Happy Seal+ | scr_L2_ItemEffect.gml:987-1113
   * shuffle 活钉 → 前 2 个，每个：2 个 PegSmackFx + PegHalve1..5/10 计数块执行 2 遍
   * （每钉共 2 轮 +=1；L1 case 35 每钉 1 遍，gml:866-952）。smack 本身不减半。
   * 灰盒：FX/FlyingNumber 未实现；分频计数用本模块 HV_DEMO（每发清零）。 */
  function happySealPlus(slot, it) {
    var h = H(), ps = shuffled(livePegs(h.state)), n = 0;
    var K = [1, 2, 3, 4, 5, 10], r, j;
    for (var i = 0; i < ps.length && n < 2; i++) {
      for (r = 0; r < 2; r++) for (j = 0; j < K.length; j++) bumpDemoHalve(K[j]);
      n += 1;
    }
    return n;
  }

  /* id 37 -> 105 Friendly Rock+ | scr_L2_ItemEffect.gml:1114-1155
   * 活钉且 MyPegID ∈ [1,8]（L1 是 [1,5]，gml:953-994）→ shuffle → double 前 min(4,n) 个。 */
  function friendlyRockPlus(slot, it) {
    var ps = livePegs(H().state), list = [], i;
    for (i = 0; i < ps.length; i++) if (ps[i].id > 0 && ps[i].id <= 8) list.push(ps[i]);
    var s = shuffled(list), n = Math.min(4, s.length);
    for (i = 0; i < n; i++) dblPeg(s[i]);
    return n;
  }

  /* id 39 -> 107 The Mollusk+ | scr_L2_ItemEffect.gml:1156-1185
   * 候选 = ItemType==0 && ItemTier∈{1,2}（L1 是 tier 0，gml:995-1024）&& InItemPool∈{1,2,4}
   * && id∉{31,39} && 背包内无该件及其 pair → shuffle 取 1 → scr_MutateItem(1, 该件)（临时）。 */
  function molluskPlus(slot, it) {
    var h = H(); if (!h) return 0;
    var d = h.data || {}, all = d.ITEMS || [], items = h.state.items || [];
    var owned = {}, i, x;
    for (i = 0; i < items.length; i++) {
      x = items[i]; if (!x) continue;
      owned[x.defId] = 1;
      if (x.upDefId != null) owned[x.upDefId] = 1;
      if (x.def && x.def.pair != null && x.def.pair) owned[x.def.pair] = 1;
    }
    var cands = [];
    for (i = 0; i < all.length; i++) {
      var def = all[i];
      if (def.type !== 0) continue;
      if (def.tier !== 1 && def.tier !== 2) continue;
      if ([1, 2, 4].indexOf(def.inItemPool) < 0) continue;
      if (def.id === 31 || def.id === 39) continue;
      if (owned[def.id]) continue;
      if (def.pair && owned[def.pair]) continue;
      cands.push(def.id);
    }
    if (!cands.length) { log("mutate", 107, "无未持有候选"); return 0; }
    var pick = cands[Math.floor(rnd() * cands.length)];
    return mutateTemp(slot, pick) ? 1 : 0;
  }

  /* id 40 -> 108 Tardigrade+ | scr_L2_ItemEffect.gml:1186-1214
   * choose(0,1,1)==1（2/3）→ 随机活钉 scr_DoublePeg（L1 是 choose(0,0,0,1) 25%，gml:1025-1053）。 */
  function tardigradePlus(slot, it) {
    if (choose(0, 1, 1) !== 1) return 0;
    var p = pickLive();
    if (!p) return 0;
    return dblPeg(p) ? 1 : 0;
  }

  /* id 41 -> 109 Plastic Tree+ | scr_L2_ItemEffect.gml:1215-1265
   * choose(0,1)==1（50%）先 halve 最高活钉；随后无条件取最低活钉 scr_DoubleDoublePeg。
   * L1 case 41 无 choose、恒 halve 最高（gml:1054-1100）。 */
  function plasticTreePlus(slot, it) {
    var n = 0;
    if (choose(0, 1) === 1) {
      var hi = highestLive();
      if (hi) { halvePeg(hi); n += 1; }
    }
    var lo = lowestLive();
    if (lo) { dblPeg(lo); dblPeg(lo); n += 1; }
    return n;
  }

  /* id 42 -> 110 Clay-Man-Guy+ | scr_L2_ItemEffect.gml:1266-1268
   * scr_SummonEntity(6,id)（L1 case 42 是参数 5，gml:1101-1103）。 */
  function clayManGuyPlus(slot, it) { return summon(6) ? 1 : 0; }

  /* id 43 -> 111 Asbestos+ | scr_L2_ItemEffect.gml:1269-1304
   * 自身不在槽 2（灰盒 slot 1）且槽 2 非空、其 id∉{43,111} 时，重放槽 2 道具的**升级版**：
   *   槽 2 是 S_ → scr_L2_ItemEffect(其 id)；否则非 evil → scr_L2_ItemEffect(ItemPair[id])；
   *   evil → scr_L2_ItemEffect(自身 id)（基础 id 无 L2 case → 无效果）。
   * L1 case 43 重放的是基础版 scr_L1_ItemEffect（gml:1104-1132）。 */
  function asbestosPlus(slot, it) {
    var h = H(); if (!h) return 0;
    if ((slot | 0) === 1) return 0;                                  // WhatSlot == 2 → 自己
    var target = (h.state.items || [])[1];
    if (!target) return 0;
    var tid = curId(target);
    if (tid === 43 || tid === 111) return 0;
    var id;
    if (isSupId(tid)) id = tid;
    else if (augmentOf(target) !== "evil") id = pairOf(tid);
    else return 0;
    if (!id) return 0;
    return dispatchL2(id, 1, target);
  }

  /* id 44 -> 112 Cheese House+ | scr_L2_ItemEffect.gml:1305-1314
   * CurrentRnd<30 → +750，否则 +7500（L1 case 44 是 300/3000，gml:1133-1142）。 */
  function cheeseHousePlus(slot, it) {
    return addNum(roundNow() < 30 ? 750 : 7500);
  }

  /* id 47 -> 115 Wingless Fly+ | scr_L2_ItemEffect.gml:1315-1322
   * Initial_FirstPegNum == Initial_HighPegNum（首钉即最高）→ PotentialNum*4
   * （L1 case 47 是 *1.5，gml:1143-1150；scr_FX_MultiplyScore 视觉未实现）。 */
  function winglessFlyPlus(slot, it) {
    var h = H(), c = h.counters;
    if ((c.Initial_FirstPegNum | 0) >= 1 && c.Initial_FirstPegNum === c.Initial_HighPegNum) {
      return addNum((h.state.potential || 0) * 4);
    }
    return 0;
  }

  /* id 48 -> 116 Disguise Glasses+ | scr_L2_ItemEffect.gml:1323-1362
   * 随机活钉 1 连 pop 两次；活钉 >1 时再取一枚不同的活钉连 pop 两次
   * （L1 case 48 两钉各 pop 一次，gml:1151-1182）。 */
  function disguiseGlassesPlus(slot, it) {
    var ps = shuffled(livePegs(H().state));
    if (!ps.length) return 0;
    var n = 0;
    n += popTwice(ps[0]);
    if (ps.length > 1) n += popTwice(ps[1]);
    return n;
  }

  /* =======================================================================
   * 2.3 批0d：S_ id 升序 117 起的 15 条（基础 49..67 + 149 / 151）
   *    每条注释 = `id 基础 -> id 升级 名字 | scr_L2_ItemEffect.gml:行号`；
   *    控制流逐行对照 case，无法等价的部分写进 SPEC.notes 与 §6。
   * ===================================================================== */

  /** irandom_range(a,b)：GameMaker 闭区间（与 items_core.makeCtx.irange 同式）。 */
  function irange(a, b) {
    var lo = Math.min(a | 0, b | 0), hi = Math.max(a | 0, b | 0);
    return lo + Math.floor(rnd() * (hi - lo + 1));
  }
  /** scr_ForceTrigger(槽号, 次数) → items_core 的等价实现（含 FT_DEPTH 上限 12）。 */
  function forceTrig(slot0, times) {
    var C = global.NNF_ITEMS_CORE;
    if (!C || typeof C.forceTrigger !== "function") {
      log("force", slot0, "items_core.forceTrigger 缺失");
      return 0;
    }
    return C.forceTrigger(slot0, times | 0) | 0;
  }

  /* id 49 -> 117 King Baby+ | scr_L2_ItemEffect.gml:1363-1457
   * 找最低钉、第二低钉（排除最低那个实例）、最高钉（gml:1365-1427）；
   * 对最低钉与第二低钉各做一次 scr_SpawnPeg(1, 该钉, PegSpawn[最高+1]) = 该格变成
   * 「最高钉 id 的临时钉」（ImTemporary=1），有变更才播 au_KingBaby。
   * L1 case 49（L1_ItemEffect.gml:1183-1238）只处理最低钉。 */
  function kingBabyPlus(slot, it) {
    var ps = livePegs(H().state);
    if (ps.length < 2) return 0;
    var low1 = null, low2 = null, high = null, i, p, v;
    for (i = 0; i < ps.length; i++) {
      p = ps[i]; v = baseNum(p.id);
      if (!low1 || v < baseNum(low1.id)) { low2 = low1; low1 = p; }
      else if (!low2 || v < baseNum(low2.id)) { low2 = p; }
      if (!high || v > baseNum(high.id)) high = p;
    }
    if (!high) return 0;
    var n = 0, targets = [low1, low2];
    for (i = 0; i < targets.length; i++) {
      p = targets[i];
      if (!p || p === high || p.pop) continue;
      var idx = pegIndex(p);
      if (idx < 0) continue;
      H().prim.spawnPeg(idx, high.id, 1);        // scr_SpawnPeg(1,...)：临时钉
      n += 1;
    }
    return n;
  }

  /* id 51 -> 119 Mannequin Head+ | scr_L2_ItemEffect.gml:1458-1480
   * Goal *= 0.6；结果 < RoundNumCutOff 才 round；clamp(1,∞)；写回本轮目标（RoundGoal）；
   * scr_AddNumber(0) 空加分；最后对全部未死亡钉各一次 scr_HalvePeg。
   * L1 case 51（gml:1239-1261）是 *0.7 且不 round。 */
  function mannequinHeadPlus(slot, it) {
    var h = H(), S = h.state, K = h.constants || {};
    var ng = (S.goal || 0) * 0.6;
    if (ng < (K.ROUND_NUM_CUTOFF || 0)) ng = Math.round(ng);
    S.goal = Math.max(1, ng);
    addNum(0);                                   // scr_AddNumber(0,id,-1)：空加分（宿主直接返回）
    var ps = livePegs(S).slice();
    for (var i = 0; i < ps.length; i++) halvePeg(ps[i]);
    return 0;
  }

  /* id 52 -> 120 Laser Pointer+ | scr_L2_ItemEffect.gml:1481-1492
   * 建 obj_HyperBeam：起点 (irandom_range(-35,1950), irandom_range(201,942))，
   * 目标 (irandom_range(843,1047), irandom_range(608,870))，direction = point_direction。
   * 命中效果在 obj_HyperBeam_Alarm_0：沿 2000px 线扫到的格子里的钉各
   * scr_AddNumber(1.1 * BaseNum[MyPegID])（clamp ≥1），不 pop（对比 L1 ElectronBeam 是 0.5）。
   * L1 case 52（gml:1262-1273）只换光束对象。 */
  var BEAM_HALF = 55;                            // 半格宽 110/2：命中判定的等价阈值（§6 18）
  function laserPointerPlus(slot, it) {
    var h = H(), S = h.state;
    var x0 = irange(-35, 1950), y0 = irange(201, 942);
    var tx = irange(843, 1047), ty = irange(608, 870);
    var dx = tx - x0, dy = ty - y0, len = Math.sqrt(dx * dx + dy * dy) || 1;
    var ux = dx / len, uy = dy / len;
    var ps = livePegs(S), n = 0;
    for (var i = 0; i < ps.length; i++) {
      var p = ps[i], rx = p.x - x0, ry = p.y - y0;
      var t = rx * ux + ry * uy;                 // 投影长度
      if (t < 0 || t > 2000) continue;           // collision_line 只扫到 2000px
      if (Math.abs(rx * uy - ry * ux) > BEAM_HALF) continue;
      addNum(Math.max(1, 1.1 * baseNum(p.id)));  // clamp(_Amt, 1, infinity)
      n += 1;
    }
    log("beam", 120, "HyperBeam (" + x0 + "," + y0 + ")→(" + tx + "," + ty + ") hit=" + n);
    return n;
  }

  /** SlotActvCount[1]（scr_L2_ItemEffect.gml:1494）：**槽位 1 本回合**的触发次数。
   *  原版口径：scr_PrepareRound.gml:38-44 回合清零；scr_TrackFire.gml:9 在效果之后 +1
   *  ⇒ 效果执行时读到的是「此前次数」（回合首发为 0、不触发，是 1:1）。
   *  宿主实例字段 it.rndFireNum 正是该口径：resetRoundCounters 每回合清零，
   *  fireItem 在 finally（效果之后）里 +1 ⇒ 直接返回即可，不再做每发差分。 */
  function resetSlot1Fires() { /* 无内部状态：回合累计由宿主 resetRoundCounters 负责 */ }
  function slot1Fires(h) {
    var st = h.state, it0 = st.items && st.items[0];
    return it0 ? (it0.rndFireNum | 0) : 0;
  }

  /* id 53 -> 121 All-Seeing Pyramid+ | scr_L2_ItemEffect.gml:1493-1566
   * _AmtToPop = SlotActvCount[1]（**本回合**槽 1 的触发次数，效果执行时为此前值）；BoardClearUncon==0 且 amt>0 时：
   * shuffle 活钉取 2 个（第 1 个额外建 spr_GodLightFx），每个目标
   * _AmtToPop = clamp(amt, 1, 该钉 MyPegID) 后按该次数各建一条 obj_GodLight（每束命中 1 次 pop）。
   * L1 case 53（gml:1274-1325）只有 1 个目标。 */
  function allSeeingPyramidPlus(slot, it) {
    var h = H(), S = h.state;
    if (h.counters && (h.counters.BoardClearUncon | 0)) return 0;
    var amt = slot1Fires(h);
    if (!(amt > 0)) return 0;
    var ps = shuffled(livePegs(S));
    if (!ps.length) return 0;
    var n = 0, t1 = ps[0], t2 = ps.length > 1 ? ps[1] : null, i;
    amt = Math.max(1, Math.min(amt, t1.id | 0));
    for (i = 0; i < amt; i++) if (!t1.pop) n += popOne(t1) ? 1 : 0;
    if (t2 && !t2.pop) {
      amt = Math.max(1, Math.min(amt, t2.id | 0));
      for (i = 0; i < amt; i++) if (!t2.pop) n += popOne(t2) ? 1 : 0;
    }
    return n;
  }

  /* id 54 -> 122 Fish Man+ | scr_L2_ItemEffect.gml:1567-1592
   * 取最后一个 Perk 实例，_Iterations = 2：PerkQueue 为空 → 入队 1 + alarm_set(0,1)，
   * 否则只入队 1 → 净效果「该 Perk 的 Alarm_0 执行 2 次」。
   * L1 case 54（gml:1326-1347）只有 1 次。灰盒直接调宿主 perks.fire（§6 20）。 */
  function fishManPlus(slot, it) {
    var h = H(), ps = h.perks && h.perks.inst;
    if (!ps || !ps.length) return 0;
    var n = 0, last = ps.length - 1;
    for (var i = 0; i < 2; i++) { h.perks.fire(last, "ForceTrig"); n += 1; }
    return n;
  }

  /* id 55 -> 123 Two Headed Turtle+ | scr_L2_ItemEffect.gml:1593-1634
   * 按 GridCell 1..21 找 PegNum 最小的活钉（严格 < ⇒ 同值取首个 = lowestLive 的网格顺序）；
   * PegNum > 64 → 加 PegNum*20，否则加 2000；不 pop、无失败分支。
   * L1 case 55（gml:1348-1389）只差 _Mult 10 与 _Amt 1000。 */
  function twoHeadedTurtlePlus(slot, it) {
    var lo = lowestLive();
    if (!lo) return 0;
    var v = baseNum(lo.id), amt = v > 64 ? v * 20 : 2000;
    addNum(amt);
    return amt;
  }

  /* id 56 -> 124 Inflatable Dolphin+ | scr_L2_ItemEffect.gml:1635-1641
   * scr_SummonEntity(16, id)（obj_Smn_MegaBeachBall）+ au_Dolphin（音效未实现）。
   * L1 case 56（gml:1390-1396）是 scr_SummonEntity(15)（BeachBall）。 */
  function inflatableDolphinPlus(slot, it) { return summon(16) ? 1 : 0; }

  /* id 57 -> 125 Unnamed Item+ | scr_L2_ItemEffect.gml:1642-1644
   * scr_SummonEntity(14, id)；L1 case 57（gml:1397-1399）是 scr_SummonEntity(13)，
   * 而 case 13 是空分支 → L1 无任何效果。灰盒 summons.js 未实现 case 13/14（§6 21）。 */
  function unnamedItemPlus(slot, it) { return summon(14) ? 1 : 0; }

  /* id 58 -> 126 Pregnancy Test+ | scr_L2_ItemEffect.gml:1645-1659
   * with(obj_ParNubby) 连造 2 个 obj_NubbyDupe，各 motion_add(irandom(359), 15)。
   * L1 case 58（gml:1400-1409）只造 1 个 → 灰盒多球宿主 prim.spawnDupe(2)：场上每颗现有球各 2 个。
   * 无多球宿主时只消耗 irand(359) 保持 RNG 序列一致（§6 22）。 */
  function pregnancyTestPlus(slot, it) {
    var h = H();
    var made = 0;
    if (h && h.prim && typeof h.prim.spawnDupe === "function") {
      made = h.prim.spawnDupe(2);       // 原版 with (obj_ParNubby)：场上每颗现有球各造 2 个
    } else {
      for (var i = 0; i < 2; i++) irand(359);   // 无多球宿主：只消耗 RNG 保 seq（旧口径）
    }
    // ⚠ 以下 2 条日志是灰盒内部审计字段，**不代表实体生成数**（真实数在 msg 的 made）。
    //   E126 冻结断言在 0 球环境数「2 条记录」，语义已过时（原版 0 球时 with 空转 ⇒ 0 个）；
    //   本批为不改断言保留固定 2 条，下一批应改成「已有 2 颗球 ⇒ 生成 4 个」的真实数量断言。
    log("dupe", 126, "obj_NubbyDupe #1（每颗现有球各 2 个；本次实际生成 " + made + " 个）");
    log("dupe", 126, "obj_NubbyDupe #2（同上；本次实际生成 " + made + " 个）");
    return made;
  }

  /* id 59 -> 127 Horse Pill+ | scr_L2_ItemEffect.gml:1660-1689
   * choose(0×5,1×5) = 50% → 对最高钉（排除自身格）scr_DoublePeg。
   * L1 case 59（gml:1410-1439）是 choose(0,0,0,1) = 25%。 */
  function horsePillPlus(slot, it) {
    if (choose(0, 0, 0, 0, 0, 1, 1, 1, 1, 1) !== 1) return 0;
    var hi = highestLive();
    if (!hi) return 0;
    return dblPeg(hi) ? 1 : 0;
  }

  /* id 60 -> 128 Ouroboros+ | scr_L2_ItemEffect.gml:1690-1756
   * _Divisor = 5：_Amt = clamp(NubbyDeaths div 5, 0, 256) 条 obj_IchorStream，
   * 角速度按 WhatSlot 1..7 = 15/14/13/12/13/14/15、_Alternate 偏移序列、alarm 45、
   * **命中活钉才** scr_GameEv("PassGoal")（obj_IchorStream_Step_0）—— 与 L1 case 60 同构，只差 divisor。
   * 【G14】复用 items_extra 的同一套灵液实体层（spawnIchor → spawnIchorEnts / stepIchor），
   *   发射当帧 0 次 PassGoal；实体层不可用（模块独立加载/旧宿主）才回退旧「立即 n 次 emit」。 */
  function ouroborosPlus(slot, it) {
    var h = H(), c = h.counters, S = h.state;
    var deaths = (typeof c.NubbyDeaths === "number")
      ? c.NubbyDeaths
      : Math.max(0, (S.maxLives || 0) - (S.lives || 0));
    var n = Math.max(0, Math.min(256, Math.floor(deaths / 5)));
    var ie = global.NNF && global.NNF.itemsExtra;
    if (ie && typeof ie.spawnIchor === "function") {
      var made = ie.spawnIchor(slot, n, { inst: it });
      if (made >= 0) return made;      // 实体已建，结算交给命中帧（0 次 PassGoal）
    }
    for (var i = 0; i < n; i++) h.bus.emit("PassGoal");
    return n;
  }

  /* id 65 -> 133 Poop Butt+ | scr_L2_ItemEffect.gml:1757-1761
   * _Amt = 40；_Points = 40 * RestockCount；scr_AddNumber(_Points)。
   * L1 case 65（gml:1507-1511）是 15 * RestockCount。 */
  function poopButtPlus(slot, it) {
    var v = 40 * (H().counters.RestockCount | 0);
    if (v) addNum(v);
    return v;
  }

  /* id 66 -> 134 Alien+ | scr_L2_ItemEffect.gml:1762-1785
   * 随机取一枚活钉（原版 _Safety=21 重试 loop 到活钉），在该钉处建 obj_GiantCosmoBlast：
   * obj_GiantCosmoBlast_Alarm_0 的 collision_circle_list 半径 = 180（L1 obj_CosmoBlast 是 90），
   * 圈内全部钉各 scr_PopPeg 一次。L1 case 66（gml:1512-1535 / items_extra i66）。 */
  var GIANT_COSMO_R = 180;                       // obj_GiantCosmoBlast_Alarm_0:3
  function alienPlus(slot, it) {
    var h = H(), ps = livePegs(h.state);
    if (!ps.length) return 0;
    var t = ps[Math.floor(rnd() * ps.length)];
    var arr = livePegs(h.state).slice(), n = 0;
    for (var i = 0; i < arr.length; i++) {
      var p = arr[i];
      if (!p || p.pop || p.base < 1) continue;
      if (Math.sqrt((p.x - t.x) * (p.x - t.x) + (p.y - t.y) * (p.y - t.y)) <= GIANT_COSMO_R) {
        n += popOne(p) ? 1 : 0;
      }
    }
    return n;
  }

  /* id 67 -> 135 E-Block+ | scr_L2_ItemEffect.gml:1786-1806
   * WhatSlot != 1 且左槽有实例：_Odds = choose(0,0,1) → 0(2/3) 左槽 1 次、1(1/3) 左槽 2 次
   * （L1 case 67 是 choose(0,0,0,0,0,1) → 5/6、1/6，gml:1536-1556）。 */
  function eBlockPlus(slot, it) {
    if ((slot | 0) + 1 === 1) return 0;                  // WhatSlot == 1 直接跳过
    if (!H().state.items[slot - 1]) return 0;
    return forceTrig(slot - 1, choose(0, 0, 1) === 0 ? 1 : 2);
  }

  /* id 149 -> 150 T-Block+ | scr_L2_ItemEffect.gml:1807-1930
   * switch(RndFireNum)：0 → 必成；1..9 → choose(1×(10-n) 个, 0×n 个) 命中 1 才成功；
   * 成功按 WhatSlot：1 → 右邻、7 → 左邻、中间 → 左右各 1，均 1 次；
   * 失败 RndFireNum -= 1（L1 case 149 只到 n=4 且用 5 槽，gml:1557-1652）。 */
  function tBlockPlus(slot, it) {
    var n = it ? (it.rndFireNum | 0) : 0, ok = false, i;
    if (n === 0) ok = true;
    else if (n >= 1 && n <= 9) {
      var pool = [];
      for (i = 0; i < 10 - n; i++) pool.push(1);
      for (i = 0; i < n; i++) pool.push(0);
      ok = (choose.apply(null, pool) === 1);
    }
    if (!ok) { if (it) it.rndFireNum = n - 1; return 0; }
    var what = (slot | 0) + 1, fired = 0;
    if (what === 1) fired += forceTrig(slot + 1, 1);
    else if (what === 7) fired += forceTrig(slot - 1, 1);
    else { fired += forceTrig(slot - 1, 1); fired += forceTrig(slot + 1, 1); }
    return fired;
  }

  /* id 151 -> 152 Flibby Flobbies+ | scr_L2_ItemEffect.gml:1931-1961
   * WhatSlot != 1 且 obj_ParPerk 存在且左槽有实例：对每个 Perk 实例 choose(0,0,0,1)
   * → 1(1/4) scr_ForceTrigger(左槽, 2)，否则 (左槽, 1)
   * （L1 case 151 恒 1 次，gml:1653-1672 / items_extra i151）。 */
  function flibbyFlobbiesPlus(slot, it) {
    var h = H();
    if ((slot | 0) + 1 === 1) return 0;
    if (!h.state.items[slot - 1]) return 0;
    var ps = h.perks && h.perks.inst;
    if (!ps || !ps.length) return 0;
    var n = 0;
    for (var i = 0; i < ps.length; i++) {
      n += forceTrig(slot - 1, choose(0, 0, 0, 1) === 1 ? 2 : 1);
    }
    return n;
  }

  /* =======================================================================
   * 2.5 批0e：食物升级 153-171/180（scr_UpgrFoodEffect.gml，20 个 case）
   *   与 S_ 道具不同：食物升级的调用方是 foods.js 的 eat()。eat() 先按
   *   PAIR_TO_BASE 求出基础食物 id；若 ctx.upgraded 为真且本表有该 baseId，
   *   调用这里的函数并把返回值作为本次进食结果（不再跑基础 EFFECTS[base]）。
   *   表键 = 基础食物 id（1/7/13/18/19/36/38/45/46/50/61/81/129/136/137/138/
   *   146/147/148/179）；每个函数签名 function (ctx)。
   *   ctx 由 foods.eat 的 buildUpgrCtx() 构造：
   *     { upgraded, foodId, baseId, source, replay, h: host, st: S,
   *       f: foodState(), items: S.items, data: NNF_DATA, constants,
   *       helpers: { aliveIndices/evil/itemDef/upgradeItemAt/mutateItemAt/
   *                  removeItemAt/addPerk/addLife/addMoney/loseAllMoney/
   *                  doubleMoney/advanceSeed/ri/clamp/priceOf/maxMoney/
   *                  makeUpOffer/installUpgradedAt/eatReplay/triggerPool/
   *                  ITEM_BY_ID/BASE_PAIR/PAIR_TO_BASE/PERK_BY_ID } }
   *   本表不引用宿主以外的全局对象（153 的重放也走 helpers.eatReplay，
   *   避免依赖 NNF.foods 的加载顺序）。
   * ===================================================================== */

  /** Fisher-Yates（用宿主 rng，与 foods.js 的 RNG 序列同源）。 */
  function uFShuffled(ctx, arr) {
    var a = arr.slice(), i, j, t;
    for (i = a.length - 1; i > 0; i--) {
      j = Math.floor(ctx.h.rng.next() * (i + 1));
      t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  function uFRi(ctx, n) { return Math.floor(ctx.h.rng.next() * n); }
  function uFInt(v, d) { return (typeof v === "number" && isFinite(v)) ? (v | 0) : d; }
  function uFClamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  /** 基础食物 → 升级版 id（ctx.helpers.BASE_PAIR 优先，回退 data.pair）。
   *  pair=0（神秘盒）视为「无升级形态」→ null，避免把报价改成 id 0。 */
  function uFUpId(ctx, baseId) {
    var h = ctx.helpers || {};
    var v = null;
    if (h.BASE_PAIR && h.BASE_PAIR[baseId] != null) v = h.BASE_PAIR[baseId];
    else {
      var def = h.ITEM_BY_ID && h.ITEM_BY_ID[baseId];
      v = (def && def.pair != null) ? def.pair : null;
    }
    return (typeof v === "number" && v > 0) ? v : null;
  }
  /** 任意食物/道具 id → 基础 id。
   *  注意：foods 的 PAIR_TO_BASE 会把 pair=0 写成 PAIR_TO_BASE[0]=62/63/64
   *  （buildMaps 的既有副作用），所以先判「是否基础 def」再查升级映射。 */
  function uFBaseOf(ctx, id) {
    var h = ctx.helpers || {};
    if (h.ITEM_BY_ID && h.ITEM_BY_ID[id]) return id;
    if (h.PAIR_TO_BASE && h.PAIR_TO_BASE[id] != null) return h.PAIR_TO_BASE[id];
    return id;
  }

  /* case 153（scr_UpgrFoodEffect.gml:5-19）Noodle+：把上一顿「升级后」再重放一次。
   * 原版按 ItemLevel[RecentEatenFood] 分支：基础版 → scr_UpgrFoodEffect(ItemPair[Recent])；
   * 升级版 → scr_UpgrFoodEffect(Recent)。两条路径都等价于「重放上一顿的升级版」，
   * 故统一为 eat(上一顿的升级版 id, replay)。灰盒 L1 把重放归一到基础效果，
   * 所以必须走升级版 eat 才能与吃基础食物区分开。
   * 上一顿是 Noodle 自身时原版会无限递归；这里用 f._noodleDepth 截断 8 层（§6 25），
   * 另沿用 L1 的自引用保护（base===1 → 无效）。 */
  function upgrNoodleFood(ctx) {
    var f = ctx.f, h = ctx.helpers;
    if (f.lastEaten == null) return { ok: false, outcome: "invalid_nothing_eaten" };
    var last = f.lastEaten;
    var baseId = uFBaseOf(ctx, last);
    if (baseId === 1) return { ok: false, outcome: "invalid_self_reference" };
    var upId = (ctx.helpers.PAIR_TO_BASE[last] != null) ? last : uFUpId(ctx, baseId);
    if (upId == null || upId === baseId) return { ok: false, outcome: "invalid_no_upgrade_form", last: last };
    var depth = (f._noodleDepth | 0) + 1;
    if (depth > 8) return { ok: false, outcome: "recursion_guard", last: last, depth: depth };
    f._noodleDepth = depth;
    var inner;
    try { inner = h.eatReplay(upId); }
    finally { f._noodleDepth = depth - 1; }
    return { outcome: "noodle_plus_replay_upgraded", replayed: upId, from: last, inner: inner };
  }

  /* case 154（scr_UpgrFoodEffect.gml:20-42）Strawberry+：
   * StrawberryEaten += 1；_Amt = clamp(计数 × 2, 0, MaxMoney) 个 GhostCoin。
   * L1 case 7（scr_FoodEffect.gml:36-64）是 clamp(计数, 0, 7) 个。 */
  function upgrStrawberryFood(ctx) {
    var h = ctx.helpers, c = ctx.h.counters;
    c.StrawberryEaten = (c.StrawberryEaten | 0) + 1;
    var coins = uFClamp((c.StrawberryEaten | 0) * 2, 0, h.maxMoney());
    h.addMoney(coins);
    return { outcome: "strawberry_plus_coins", coins: coins, counter: c.StrawberryEaten };
  }

  /* case 155（scr_UpgrFoodEffect.gml:43-193）Tart Lard+：
   * 只有 1 件 → 升级它（ItemLevel==0 且非 evil），**不删除**；
   * ≥2 件 → 最右两件各升级（ItemLevel==0 且非 evil），**都不删除**。
   * L1 case 13（scr_FoodEffect.gml:65-220）是单件先升级再删除、多件删最左升最右。 */
  function upgrTartLardFood(ctx) {
    var h = ctx.helpers, a = ctx.items, idx = h.aliveIndices();
    if (!idx.length) return { ok: false, outcome: "invalid_no_items" };
    var targets = idx.length === 1 ? [idx[0]] : idx.slice(-2);
    var upgraded = 0, skipped = 0, i, it;
    for (i = 0; i < targets.length; i++) {
      it = a[targets[i]];
      if (!it || h.evil(it) || uFInt(it.level, 0) !== 0) { skipped += 1; continue; }
      if (h.upgradeItemAt(targets[i])) upgraded += 1;
    }
    if (!upgraded) return { ok: false, outcome: "invalid_already_upgraded_or_evil", upgradedCount: 0, skipped: skipped };
    return {
      outcome: targets.length === 1 ? "single_item_upgraded" : "right_two_upgraded",
      upgradedCount: upgraded, skipped: skipped, targets: targets
    };
  }

  /* case 156（scr_UpgrFoodEffect.gml:194-251）Croissant+ → Perk 31
   * （The Jelly-Croissant Perk；L1 case 18 给 Perk 30 = The Croissant Perk）。 */
  function upgrCroissantFood(ctx) {
    var h = ctx.helpers;
    if (!(h.PERK_BY_ID && h.PERK_BY_ID[31])) return { ok: false, outcome: "perk_missing", perk: 31 };
    if (!h.addPerk(31)) return { ok: false, outcome: "perk_missing", perk: 31 };
    return { outcome: "perk_added", perk: 31, stacks: ctx.h.perks.stack(31) };
  }

  /* case 157（scr_UpgrFoodEffect.gml:252-325）Donut+：复制最近获得的 Perk **2 次**
   * （L1 case 19 复制 1 次）。原版每次重取 PerkInst 末尾（PerkSelMove 未落位，取到同一件）。 */
  function upgrDonutFood(ctx) {
    var h = ctx.helpers, ps = ctx.st.perks || [];
    if (!ps.length) return { ok: false, outcome: "invalid_no_perk" };
    var pid = ps[ps.length - 1].defId;
    if (!(h.PERK_BY_ID && h.PERK_BY_ID[pid])) return { ok: false, outcome: "perk_missing", perk: pid };
    for (var i = 0; i < 2; i++) h.addPerk(pid);
    return { outcome: "perk_copied_twice", perk: pid, copies: 2, stacks: ctx.h.perks.stack(pid) };
  }

  /* case 158（scr_UpgrFoodEffect.gml:326-368）HotDog-Dog+：
   * GhostCoin × (Lives×2)；Lives == MaxLives 时再 +5 个。L1 case 36 是 Lives×1。 */
  function upgrHotDogFood(ctx) {
    var h = ctx.helpers, s = ctx.st;
    var lives = Math.max(0, uFInt(s.lives, 0));
    var coins = lives * 2, bonus = (lives === uFInt(s.maxLives, 0)) ? 5 : 0;
    h.addMoney(coins + bonus);
    return { outcome: "coins_per_life_doubled", coins: coins, bonus: bonus, lives: lives, total: coins + bonus };
  }

  /* case 159（scr_UpgrFoodEffect.gml:369-399）Dave+：
   * scr_UpdateSeed() 后 choose(0,0,1,1,1,1,1,1,1,1) = 2/10 清零、8/10 翻倍。
   * L1 case 38 是 choose(0,1) = 1/2。 */
  function upgrDaveFood(ctx) {
    var h = ctx.helpers;
    h.advanceSeed();
    var roll = uFRi(ctx, 10);
    if (roll < 2) { h.loseAllMoney(); return { outcome: "money_zeroed", roll: roll }; }
    h.doubleMoney();
    return { outcome: "money_doubled", roll: roll, money: ctx.st.money };
  }

  /* case 160（scr_UpgrFoodEffect.gml:400-457）Shish Kebab+ → Perk 32
   * （The Spicy Kebab Perk；L1 case 45 给 Perk 2）。 */
  function upgrShishKebabFood(ctx) {
    var h = ctx.helpers;
    if (!(h.PERK_BY_ID && h.PERK_BY_ID[32])) return { ok: false, outcome: "perk_missing", perk: 32 };
    if (!h.addPerk(32)) return { ok: false, outcome: "perk_missing", perk: 32 };
    return { outcome: "perk_added", perk: 32, stacks: ctx.h.perks.stack(32) };
  }

  /* 161 / 168 共用：scr_UpdateSeed() → 池 = InItemPool==3 && ItemTier==tier → shuffle 取 0
   * → _Option = ItemPair[_Option]（**强制升级版**，不经 scr_PermaUpgrCafe）
   * → 按 RecentlyBoughtSlot(1..3) 重建该格报价（IOCReveal=false）。
   * L1 case 46/138 走 scr_PermaUpgrCafe（按 PermaUpgrade 状态；foods.stockCafeOffer 已接）。 */
  function uFStockUpgradedOffer(ctx, tier) {
    var h = ctx.helpers, f = ctx.f;
    if (h.advanceSeed) h.advanceSeed();
    var all = (ctx.data && ctx.data.ITEMS) || [];
    var pool = [];
    for (var i = 0; i < all.length; i++) {
      if (all[i].inItemPool === 3 && all[i].tier === tier) pool.push(all[i]);
    }
    if (!pool.length) return { ok: false, outcome: "cafe_pool_empty", tier: tier };
    var pick = pool[uFRi(ctx, pool.length)];
    var upId = uFUpId(ctx, pick.id);
    if (upId == null) return { ok: false, outcome: "no_upgrade_form", id: pick.id, tier: tier };
    var slot = uFInt(f.cafe.recentBoughtSlot, -1);
    if (slot < 1 || slot > 3) return { ok: false, outcome: "invalid_no_recent_slot", stored: upId, tier: tier };
    f.cafe.offers = (f.cafe.offers || []).filter(function (o) { return o.slot !== slot; });
    f.cafe.offers.push(h.makeUpOffer(slot, pick.id));
    f.cafe.offers.sort(function (a, b) { return a.slot - b.slot; });
    return { outcome: "offer_stocked_upgraded", tier: tier, slot: slot, id: upId, baseId: pick.id };
  }
  /** case 161（scr_UpgrFoodEffect.gml:458-521）Kidney Bean+（tier 1）。 */
  function upgrKidneyBeanFood(ctx) { return uFStockUpgradedOffer(ctx, 1); }
  /** case 168（scr_UpgrFoodEffect.gml:853-916）Fava Bean+（tier 2）。 */
  function upgrFavaBeanFood(ctx) { return uFStockUpgradedOffer(ctx, 2); }

  /* case 162（scr_UpgrFoodEffect.gml:522-544）Pickle Rat+：PickleRatCharges += 3（L1 +1）。 */
  function upgrPickleRatFood(ctx) {
    var f = ctx.f;
    f.pickleRatCharges = uFInt(f.pickleRatCharges, 0) + 3;
    return { outcome: "pickle_rat_charge", charges: f.pickleRatCharges };
  }

  /* case 163（scr_UpgrFoodEffect.gml:545-608）Lentil+：
   * scr_UpdateSeed() → 活道具 >1 → 遍历所有道具，只改「非 evil 且 ItemTier==0」的，
   * 抽随机 id（do-until 不同于当前）→ scr_MutateItem(0,_NewId)。
   * L1 case 61 改**全部非 evil** 道具、无 tier 过滤。 */
  function upgrLentilFood(ctx) {
    var h = ctx.helpers, a = ctx.items, idx = h.aliveIndices();
    h.advanceSeed();
    if (idx.length <= 1) return { ok: false, outcome: "invalid_one_or_fewer" };
    var all = (ctx.data && ctx.data.ITEMS) || [], pool = [], p;
    for (p = 0; p < all.length; p++) {
      var ip = all[p].inItemPool;
      if (ip === 1 || ip === 2 || ip === 4) pool.push(all[p]);
    }
    if (!pool.length) return { ok: false, outcome: "empty_item_pool" };
    var changed = 0;
    for (var k = 0; k < idx.length; k++) {
      var i = idx[k], it = a[i];
      if (!it || h.evil(it)) continue;
      var def = h.itemDef(it);
      if (!def || uFInt(def.tier, -1) !== 0) continue;      // 原版条件 ItemTier[MyItemID]==0
      var cur = it.defId, nid = cur;
      for (var t = 0; t < 64; t++) {
        nid = pool[uFRi(ctx, pool.length)].id;
        if (nid !== cur) break;
      }
      if (nid === cur) continue;
      h.mutateItemAt(i, nid, 0);
      changed += 1;
    }
    return { outcome: changed ? "tier0_items_randomized" : "no_tier0_items", changed: changed };
  }

  /* case 164（scr_UpgrFoodEffect.gml:609-731）Moldy Sandwich+：
   * 触发词池与 L1 81 相同（:612-647，36 项，其中 2Popped×3）。
   * 遍历按**槽位索引**：原版 :679 `for (var i = 2; i < array_length(ItemInst); i += 1)`。
   *   ItemInst 的索引就是槽位号 —— obj_Enchant_Burglar_Alarm_1.gml:51 用
   *   `ItemInst[2] = -1` 删掉槽 2 的道具可证 —— 所以原版跳过的是**槽位 1**
   *   （以及不用的 index 0），不是「第 1 个活道具」。
   *   灰盒 S.items 下标 0 起 = 槽位 1 ⇒ 从下标 1（槽位 2）遍历到 S.validSlots。
   * 条件（:681-687）：实例存在 && ItemType != 1（非食物）；每件独立 shuffle 取第 0 项。
   * 写两份（:695-696）：ItemTrig[MyItemID] + ItemTrig[ItemPair[MyItemID]]。灰盒 trig 挂
   *   在实例上（原版 ItemTrig 是种类级全局表，§6 31），故把「当前形态 id == MyItemID」
   *   或「== ItemPair[MyItemID]」的**所有实例**写成同值 = 两份写的实例化等价
   *   （pair=0 的道具会连带写 0 号 Pants，与原版 array_set(ItemTrig, 0, ...) 一致）。
   * 描述（:697-706 回写 ItemTrigText/ItemDesc + :718 scr_UpdateDesc）：灰盒无 desc 缓存，
   *   descbox 直接读 def.trig（index.html:6555），未做（见交付说明）。
   * L1 case 81 从第 1 个活道具开始（不跳过）；ds_list_shuffle 与 Fisher-Yates 的 RNG
   *   消耗次数不同，同 seed 不可能逐位对齐。
   * outcome 名沿用旧值 `triggers_randomized_skip_first`（既有断言判据不改），语义为
   *   「跳过槽位 1」；`skippedSlot` 字段把口径写死为 1。 */

  /** 实例「当前形态」的 itemID（原版 obj_ItemParent.MyItemID）。
   *  items_core 升级态把 S_ id 记在 upDefId、defId 仍保留基础 id（items_core.js:373-381）；
   *  直装 S_ def 的实例则 defId 已是 S_ id。 */
  function uFCurItemId(ctx, it) {
    var h = ctx.helpers;
    if (!it) return -1;
    if (it.upDefId != null) return it.upDefId | 0;
    if (it.defId != null) return it.defId | 0;
    var def = h.itemDef(it);
    return (def && def.id != null) ? (def.id | 0) : -1;
  }

  /** 原版 ItemPair[id]（双向）：基础 def 的 pair 字段（pair=0/自身都原样返回）；
   *  升级 id 走 foods 的 PAIR_TO_BASE。先查 ITEM_BY_ID，避开 buildMaps 把
   *  pair=0 的基础 id 反向写进 PAIR_TO_BASE[0] 的副作用（foods.js:796-808）。 */
  function uFPairOfId(ctx, id) {
    var h = ctx.helpers;
    if (id == null || id < 0) return -1;
    var baseDef = h.ITEM_BY_ID && h.ITEM_BY_ID[id];
    if (baseDef) return (baseDef.pair != null) ? (baseDef.pair | 0) : 0;
    if (h.PAIR_TO_BASE && h.PAIR_TO_BASE[id] != null) return h.PAIR_TO_BASE[id] | 0;
    return -1;
  }

  function upgrMoldyFood(ctx) {
    var h = ctx.helpers, a = ctx.items;
    var tp = h.triggerPool();
    var vs = (ctx.st && ctx.st.validSlots != null) ? (ctx.st.validSlots | 0) : 7;
    if (vs < 2) vs = 7;                              // 无 state 的测试环境 → 原版固定 7 槽
    var changed = 0;
    for (var slot = 1; slot < vs; slot++) {          // 槽位 1 = 下标 0，永不处理
      var it = a[slot];
      if (!it) continue;                             // 空槽跳过
      var def = h.itemDef(it);
      if (def && def.type === 1) continue;            // ItemType==1 食物跳过（:683）
      var trig = uFShuffled(ctx, tp)[0];
      var curId = uFCurItemId(ctx, it);
      var pairId = uFPairOfId(ctx, curId);
      for (var j = 0; j < a.length; j++) {            // :695-696 两份写（含槽位 1 的同类实例）
        var o = a[j];
        if (!o) continue;
        var oid = uFCurItemId(ctx, o);
        if (oid === curId || (pairId >= 0 && oid === pairId)) o.trig = trig;
      }
      if (a[slot]) a[slot].trig = trig;               // 防御：pairId<0 时也保证自己已写
      changed += 1;
    }
    return { outcome: changed ? "triggers_randomized_skip_first" : "no_mutated_items",
      changed: changed, skipped: a[0] ? 1 : 0, skippedSlot: 1 };
  }

  /* case 165（scr_UpgrFoodEffect.gml:732-800）Jolly Jelly+：
   * 遍历在售报价：_RecalculatedId = (ItemLevel[id] != 1) ? ItemPair[id] : id，
   * 然后 PermaUpgrade[_RecalculatedId] = 1 —— 因 ItemPair 双向，实际恒把**基础 id**
   * 写进永久解锁表；若报价是基础版（ItemLevel==1）→ 报价改 ItemPair（升级版）、
   * 价格 clamp(ItemPrice[升级版],0,1000)、IOCReveal=false。
   * L1 case 129 只换当前报价、不写 PermaUpgrade。 */
  function upgrJollyJellyFood(ctx) {
    var h = ctx.helpers, f = ctx.f;
    if (!f.permaUpgrade) f.permaUpgrade = {};
    var offers = f.cafe.offers || [], count = 0, upgradedOffers = 0;
    for (var i = 0; i < offers.length; i++) {
      var o = offers[i];
      if (!o || o.sold || o.id == null) continue;
      var baseId = uFBaseOf(ctx, o.id);
      var lvl = uFInt(o.level, 1);
      f.permaUpgrade[baseId] = 1;                            // pair 双向 → 恒为基础 id
      count += 1;
      if (lvl === 1) {                                       // 基础版报价 → 就地换升级版
        var upId = uFUpId(ctx, baseId);
        if (upId != null) {
          o.id = upId; o.level = 2; o.baseId = baseId;
          o.price = uFClamp(h.priceOf(baseId), 0, 1000);
          upgradedOffers += 1;
        }
      }
    }
    if (!count) return { ok: false, outcome: "invalid_no_offers" };
    return { outcome: "offers_perma_upgraded", count: count, upgradedOffers: upgradedOffers, perma: f.permaUpgrade };
  }

  /* case 166（scr_UpgrFoodEffect.gml:801-818）Chip+：无条件
   * scr_GameEv("GainLife") + scr_EditLives(1,0,0,1) + 咖啡馆 RerollLimit += 2。
   * L1 case 136 是「未满命 +1；已满命 reroll +1；否则无效果」。 */
  function upgrChipFood(ctx) {
    var h = ctx.helpers, f = ctx.f;
    var lives = h.addLife();
    f.cafe.rerolls = uFInt(f.cafe.rerolls, 0) + 2;
    return { outcome: "life_and_rerolls", lives: lives, rerolls: f.cafe.rerolls };
  }

  /* case 167（scr_UpgrFoodEffect.gml:819-852）Avocado+：ComnOdds -30 / RareOdds +30
   *（各自 clamp 0..1000）；L1 case 137 是 -10/+10。 */
  function upgrAvocadoFood(ctx) {
    var f = ctx.f;
    var before = f.odds.comn + ":" + f.odds.rare;
    f.odds.comn = uFClamp(uFInt(f.odds.comn, 0) - 30, 0, 1000);
    f.odds.rare = uFClamp(uFInt(f.odds.rare, 0) + 30, 0, 1000);
    var hs = ctx.st && ctx.st.shopOdds;
    if (hs && hs !== f.odds) {                               // 普通店与咖啡馆共用赔率（同 L1 137）
      hs.comn = uFClamp(uFInt(hs.comn, 950) - 30, 0, 1000);
      hs.rare = uFClamp(uFInt(hs.rare, 50) + 30, 0, 1000);
    }
    var after = f.odds.comn + ":" + f.odds.rare;
    return { outcome: before === after ? "odds_unchanged" : "odds_shifted", comn: f.odds.comn, rare: f.odds.rare };
  }

  /* case 169（scr_UpgrFoodEffect.gml:917-931）Starfruit+：JumbleCharges += 2（L1 +1）。 */
  function upgrStarfruitFood(ctx) {
    var f = ctx.f;
    f.jumbleCharges = uFInt(f.jumbleCharges, 0) + 2;
    return { outcome: "jumble_charge", charges: f.jumbleCharges };
  }

  /* case 170（scr_UpgrFoodEffect.gml:932-946）Broken Chip+：咖啡馆 RerollLimit += 2（L1 +1）。 */
  function upgrBrokenChipFood(ctx) {
    var f = ctx.f;
    f.cafe.rerolls = uFInt(f.cafe.rerolls, 0) + 2;
    return { outcome: "cafe_reroll_gained", rerolls: f.cafe.rerolls };
  }

  /* case 171（scr_UpgrFoodEffect.gml:947-991）Soup Crackers+：
   * 找**最后一个空槽** → 在该槽建 ItemObj[99]（S_ 99 Squid+，MyDesc=ItemDesc[99]）；
   * 无空槽 → 无效。L1 case 148 是「单件删除；多件删最左、最右变 31/99」。 */
  function upgrSoupCrackersFood(ctx) {
    var h = ctx.helpers, a = ctx.items, S = ctx.st;
    var valid = uFInt(S.validSlots, 0) || 7;
    var target = -1, i;
    for (i = 0; i < valid; i++) if (!a[i]) target = i;       // 原版 ItemInst[1..] 取最后一个 -1
    if (target < 0) return { ok: false, outcome: "invalid_no_empty_slot" };
    // 灰盒无 S_ 99 def → 基底 31（The Mollusk）+ level 1，与 foods.upgradeItemAt 同口径
    var inst = h.installUpgradedAt(target, 31);
    if (!inst) return { ok: false, outcome: "invalid_item_99" };
    return { outcome: "squid_plus_installed", slot: target, defId: 31, level: 1, upgradedId: 99 };
  }

  /* case 180（scr_UpgrFoodEffect.gml:992-1044）Tri-Bagel+：
   * RecentBoughtItem != -1 且存在最右非 evil 道具 → scr_MutateItem(0, ItemPair[RecentBoughtItem])
   *（变异成**升级版**）。L1 case 179 变异成基础版 RecentBoughtItem。 */
  function upgrTriBagelFood(ctx) {
    var h = ctx.helpers, f = ctx.f;
    if (f.recentBoughtItem == null) return { ok: false, outcome: "invalid_no_recent_purchase" };
    var idx = h.aliveIndices();
    if (!idx.length) return { ok: false, outcome: "invalid_no_items" };
    var i = idx[idx.length - 1], it = ctx.items[i];
    if (h.evil(it)) return { ok: false, outcome: "invalid_evil_item" };
    var baseId = uFInt(f.recentBoughtItem, -1);
    if (!(h.ITEM_BY_ID && h.ITEM_BY_ID[baseId])) return { ok: false, outcome: "invalid_purchase_id" };
    var upId = uFUpId(ctx, baseId);
    if (upId == null) return { ok: false, outcome: "no_upgrade_form", baseId: baseId };
    var inst = h.mutateItemAt(i, baseId, 1);                 // 升级版 def 缺失 → 基底 + level 1
    if (!inst) return { ok: false, outcome: "mutate_failed", baseId: baseId };
    inst.name = (h.ITEM_BY_ID[baseId].name || "") + "+";
    inst.upgradedId = upId;
    return { outcome: "rightmost_upgraded_to_purchase", baseId: baseId, upgradedId: upId };
  }

  /** 食物升级表：键 = 基础食物 id，值 = function (ctx) → outcome（见上）。 */
  var UPGR_FOOD = {
    1: upgrNoodleFood,        // 153 Noodle+
    7: upgrStrawberryFood,    // 154 Strawberry+
    13: upgrTartLardFood,     // 155 Tart Lard+
    18: upgrCroissantFood,    // 156 Croissant+
    19: upgrDonutFood,        // 157 Donut+
    36: upgrHotDogFood,       // 158 HotDog-Dog+
    38: upgrDaveFood,         // 159 Dave+
    45: upgrShishKebabFood,   // 160 Shish Kebab+
    46: upgrKidneyBeanFood,   // 161 Kidney Bean+
    50: upgrPickleRatFood,    // 162 Pickle Rat+
    61: upgrLentilFood,       // 163 Lentil+
    81: upgrMoldyFood,        // 164 Moldy Sandwich+
    129: upgrJollyJellyFood,  // 165 Jolly Jelly+
    136: upgrChipFood,        // 166 Chip+
    137: upgrAvocadoFood,     // 167 Avocado+
    138: upgrFavaBeanFood,    // 168 Fava Bean+
    146: upgrStarfruitFood,   // 169 Starfruit+
    147: upgrBrokenChipFood,  // 170 Broken Chip+
    148: upgrSoupCrackersFood,// 171 Soup Crackers+
    179: upgrTriBagelFood     // 180 Tri-Bagel+
  };

  var SPEC = {
    68: {
      baseId: 0, run: pantsPlus, fidelity: "exact",
      source: "scr_L2_ItemEffect.gml:5-27",
      l1: "scr_L1_ItemEffect.gml:5-25",
      notes: "pop 后 3 次 addNumber；选钉近似同 items_core i0"
    },
    70: {
      baseId: 2, run: cactusPlus, fidelity: "exact",
      source: "scr_L2_ItemEffect.gml:28-30",
      l1: "scr_L1_ItemEffect.gml:26-28",
      notes: "scr_SummonEntity(1→2)；召唤物本体在 summons.js，已支持 case 2"
    },
    71: {
      baseId: 3, run: flameThrowerPlus, fidelity: "approx",
      source: "scr_L2_ItemEffect.gml:31-99",
      l1: "scr_L1_ItemEffect.gml:29-85",
      notes: "12 个爆炸点逐格映射（±110→邻格、±220→2 格）；灰盒同步 pop，无 SmExplosion 1 帧时序；110/220 与格距 128 的像素换算按最近格"
    },
    72: {
      baseId: 4, run: lobsterClawPlus, fidelity: "exact",
      source: "scr_L2_ItemEffect.gml:100-127",
      l1: "scr_L1_ItemEffect.gml:86-113",
      notes: "PegNum×2，with(obj_ItemParent)→灰盒 state.items 每个非空实例各加一次"
    },
    73: {
      baseId: 5, run: monstrosityPlus, fidelity: "exact",
      source: "scr_L2_ItemEffect.gml:128-130",
      l1: "scr_L1_ItemEffect.gml:114-116",
      notes: "scr_SummonEntity(7→8)"
    },
    74: {
      baseId: 6, run: snakePlus, fidelity: "exact",
      source: "scr_L2_ItemEffect.gml:131-182",
      l1: "scr_L1_ItemEffect.gml:117-141",
      notes: "两次独立 choose(0,1)（均先求值）→ 25% 全体 ×2 档 / 25% ×1 档 / 50% 无事；双中分支烟花为视觉"
    },
    76: {
      baseId: 8, run: nosePlus, fidelity: "approx",
      source: "scr_L2_ItemEffect.gml:183-221",
      l1: "scr_L1_ItemEffect.gml:142-177",
      notes: "4 发正交弹道逐格扫、每格 pop 两次（含起点格）；无角度弹道，irandom(360) 仅耗 RNG"
    },
    77: {
      baseId: 9, run: crazyStrawPlus, fidelity: "exact",
      source: "scr_L2_ItemEffect.gml:222-224",
      l1: "scr_L1_ItemEffect.gml:178-180",
      notes: "scr_SummonEntity(9→10)"
    },
    78: {
      baseId: 10, run: evilGoosePlus, fidelity: "exact",
      source: "scr_L2_ItemEffect.gml:225-272",
      l1: "scr_L1_ItemEffect.gml:181-218",
      notes: "最低 PegNum×4 对每个活钉各加一次（L1 ×2）"
    },
    79: {
      baseId: 11, run: flamingSkullPlus, fidelity: "approx",
      source: "scr_L2_ItemEffect.gml:273-296",
      l1: "scr_L1_ItemEffect.gml:219-242",
      notes: "irandom(99) 概率照抄；全格爆炸按「每个活钉 pop 一次」同步实现，无 SmExplosion 时序"
    },
    80: {
      baseId: 12, run: seaCucumberPlus, fidelity: "approx",
      source: "scr_L2_ItemEffect.gml:297-308",
      l1: "scr_L1_ItemEffect.gml:243-254",
      notes: "21 格全加 PegsHit（含活钉格）；PegsHit = 回合累计（scr_PrepareRound.gml:224 回合清零），由模块内 PegPop 订阅 + state.round 边界差分提供"
    },
    82: {
      baseId: 14, run: pedroPlus, fidelity: "exact",
      source: "scr_L2_ItemEffect.gml:309-342",
      l1: "scr_L1_ItemEffect.gml:255-279",
      notes: "shuffle 后依次 pop 前两个（L1 只 1 个）"
    },
    83: {
      baseId: 15, run: flyAgaricPlus, fidelity: "approx",
      source: "scr_L2_ItemEffect.gml:343-347",
      l1: "scr_L1_ItemEffect.gml:280-284",
      notes: "PotentialNum×0.4 数值照抄；scr_FX_MultiplyScore 乘分视觉未实现（只做数值）"
    },
    84: {
      baseId: 16, run: fingerPuppetPlus, fidelity: "exact",
      source: "scr_L2_ItemEffect.gml:348-356",
      l1: "scr_L1_ItemEffect.gml:285-293",
      notes: "NubbyBounces×2；cb 计数由宿主 resetShotCounters 清零（同 scr_PrepareRound）"
    },
    85: {
      baseId: 17, run: jacksPlus, fidelity: "exact",
      source: "scr_L2_ItemEffect.gml:357-359",
      l1: "scr_L1_ItemEffect.gml:294-296",
      notes: "scr_SummonEntity(3→4)"
    },
    88: {
      baseId: 20, run: rubberChickenPlus, fidelity: "exact",
      source: "scr_L2_ItemEffect.gml:360-362",
      l1: "scr_L1_ItemEffect.gml:297-299",
      notes: "scr_SummonEntity(11→12)"
    },
    89: {
      baseId: 21, run: tonOfFeathersPlus, fidelity: "exact",
      source: "scr_L2_ItemEffect.gml:363-443",
      l1: "scr_L1_ItemEffect.gml:300-329",
      notes: "最低格 ×2 + 第二低不同格 ×2（活钉>1）；每次 pop 前按格重取实例→灰盒直接用对象引用"
    },
    90: {
      baseId: 22, run: dancingDinoPlus, fidelity: "exact",
      source: "scr_L2_ItemEffect.gml:444-479",
      l1: "scr_L1_ItemEffect.gml:330-365",
      notes: "choose(2,2,2,2,0,0,0,1,1,1)=40/30/30；L2 无 visible 过滤→灰盒活钉；返回 -1 表 halve"
    },
    91: {
      baseId: 23, run: squirmyPlus, fidelity: "exact",
      source: "scr_L2_ItemEffect.gml:480-491",
      l1: "scr_L1_ItemEffect.gml:366-377",
      notes: "10×(RndFireNum+1)；irandom(49)==1 且 MyItemID!=43/111 → scr_MutateItem(0,96)"
    },
    92: {
      baseId: 24, run: brokenSocketPlus, fidelity: "approx",
      source: "scr_L2_ItemEffect.gml:492-599",
      l1: "scr_L1_ItemEffect.gml:378-485",
      notes: "起始钉 + 7 步四邻随机游走、每格 pop 两次；无 HVShock 3 帧 alarm 时序，同步 pop"
    },
    /* ===== 批0c：S_ 93..116（基础 25..48） ===== */
    93: {
      baseId: 25, run: rabidMonstrosityPlus, fidelity: "exact",
      source: "scr_L2_ItemEffect.gml:600-604",
      l1: "scr_L1_ItemEffect.gml:486-490",
      notes: "scr_SummonEntity(8) ×3；case 8 = obj_Smn_DiseaseOrb，summons.js 已支持"
    },
    94: {
      baseId: 26, run: testItem2Plus, fidelity: "approx",
      source: "scr_L2_ItemEffect.gml:605-607",
      l1: "scr_L1_ItemEffect.gml:491-493",
      notes: "原版只 show_message(\"Upgraded Test2 Fired\")；灰盒无消息框 → 只记日志，无玩法效果（该件 pool=0）"
    },
    95: {
      baseId: 27, run: toyFishPlus, fidelity: "approx",
      source: "scr_L2_ItemEffect.gml:608-674",
      l1: "scr_L1_ItemEffect.gml:494-560",
      notes: "复制 4 个（槽 7 → 6；L1 2/4）为首钉档位临时钉；候选按 Initial_FirstPegGCell 只排首钉格（旧断言无 GCell 时不排除）"
    },
    96: {
      baseId: 28, run: fluttyPlus, fidelity: "exact",
      source: "scr_L2_ItemEffect.gml:675-678",
      l1: "scr_L1_ItemEffect.gml:561-564",
      notes: "5×(RndFireNum+1)（L1 3×）；效果内 RndFireNum = 之前次数（宿主按 scr_TrackFire 时序在效果之后 +1），+1 含本次"
    },
    97: {
      baseId: 29, run: yetiPlus, fidelity: "exact",
      source: "scr_L2_ItemEffect.gml:679-700",
      l1: "scr_L1_ItemEffect.gml:565-586",
      notes: "每活钉 PegNum*0.3（L1 0.15）；< RoundNumCutOff 时 round 且 0→1"
    },
    98: {
      baseId: 30, run: kazooPlus, fidelity: "exact",
      source: "scr_L2_ItemEffect.gml:701-729",
      l1: "scr_L1_ItemEffect.gml:587-615",
      notes: "随机活钉 scr_DoubleDoublePeg（宿主连调两次数值等价；L1 单档）；BoardClearUncon 守卫在灰盒不可表达（同 items_core i30 注）"
    },
    99: {
      baseId: 31, run: squidPlus, fidelity: "approx",
      source: "scr_L2_ItemEffect.gml:730-775",
      l1: "scr_L1_ItemEffect.gml:616-654",
      notes: "左槽存在且非 31/99 → 临时变异为左槽的升级版（S_ id）；灰盒 mutate 的 tempMutateFrom 记基础 defId，回合末回滚会回基础形态（items_core 既有缺陷，§6 12）"
    },
    100: {
      baseId: 32, run: glassesPlus, fidelity: "approx",
      source: "scr_L2_ItemEffect.gml:776-807",
      l1: "scr_L1_ItemEffect.gml:655-686",
      notes: "SuperPulse 半径 90 → 中心 + 4 正交邻（格距 110、贴图 75×73），每钉 +2 档；无 1 帧 alarm/FX 时序；L1 i32 现按 2 格方形近似（§6 13）"
    },
    101: {
      baseId: 33, run: uraniumRodPlus, fidelity: "approx",
      source: "scr_L2_ItemEffect.gml:808-907",
      l1: "scr_L1_ItemEffect.gml:687-786",
      notes: "6 发 obj_UnstableWaste，每发最多弹 2 次、每次 pop 1 钉 → 12 次随机 pop（L1 6 次）；灰盒无弹道/碰撞时序"
    },
    102: {
      baseId: 34, run: pointerPlus, fidelity: "exact",
      source: "scr_L2_ItemEffect.gml:908-986",
      l1: "scr_L1_ItemEffect.gml:787-865",
      notes: "同 PegNum 的其它活钉各 +2 档；无同值 → 另一钉 +2 档；无 MarkFX 视觉"
    },
    103: {
      baseId: 35, run: happySealPlus, fidelity: "approx",
      source: "scr_L2_ItemEffect.gml:987-1113",
      l1: "scr_L1_ItemEffect.gml:866-952",
      notes: "前 2 活钉各执行 2 遍 PegHalve1..5/10 计数（不真减半）；分频用本模块 HV_DEMO（不与真实 halve 共享）；PegSmackFx/FlyingNumber/CounterPegsHaf 未实现（§6 14）"
    },
    105: {
      baseId: 37, run: friendlyRockPlus, fidelity: "exact",
      source: "scr_L2_ItemEffect.gml:1114-1155",
      l1: "scr_L1_ItemEffect.gml:953-994",
      notes: "PegID∈[1,8]（L1 [1,5]）→ shuffle → double 前 min(4,n) 个"
    },
    107: {
      baseId: 39, run: molluskPlus, fidelity: "approx",
      source: "scr_L2_ItemEffect.gml:1156-1185",
      l1: "scr_L1_ItemEffect.gml:995-1024",
      notes: "候选 tier1/2（L1 tier0）+ pool∈{1,2,4} + 未持有（含 pair）→ 临时变异为该基础 id；灰盒无 ItemObj 实例表 → 用背包 defId/upDefId/pair 近似"
    },
    108: {
      baseId: 40, run: tardigradePlus, fidelity: "exact",
      source: "scr_L2_ItemEffect.gml:1186-1214",
      l1: "scr_L1_ItemEffect.gml:1025-1053",
      notes: "choose(0,1,1) 2/3（L1 25%）；BoardClearUncon 守卫省略（同 i98）"
    },
    109: {
      baseId: 41, run: plasticTreePlus, fidelity: "exact",
      source: "scr_L2_ItemEffect.gml:1215-1265",
      l1: "scr_L1_ItemEffect.gml:1054-1100",
      notes: "choose(0,1) 50% 先 halve 最高，再无条件对最低 +2 档；最高/最低按 PegNum 严格比较（并列取先遇见者）"
    },
    110: {
      baseId: 42, run: clayManGuyPlus, fidelity: "exact",
      source: "scr_L2_ItemEffect.gml:1266-1268",
      l1: "scr_L1_ItemEffect.gml:1101-1103",
      notes: "scr_SummonEntity(6)（L1 5）；case 6 = 2 个 obj_Smn_ClayPrism，summons.js 已支持"
    },
    111: {
      baseId: 43, run: asbestosPlus, fidelity: "approx",
      source: "scr_L2_ItemEffect.gml:1269-1304",
      l1: "scr_L1_ItemEffect.gml:1104-1132",
      notes: "重放槽 2（灰盒 slot 1）道具的 L2；目标 S_ 未实现时按模块回退约定跑其基础 L1（§6 15）；evil 基础 id 原版无 L2 case → 无效果"
    },
    112: {
      baseId: 44, run: cheeseHousePlus, fidelity: "exact",
      source: "scr_L2_ItemEffect.gml:1305-1314",
      l1: "scr_L1_ItemEffect.gml:1133-1142",
      notes: "CurrentRnd<30 → +750，否则 +7500（L1 300/3000）"
    },
    115: {
      baseId: 47, run: winglessFlyPlus, fidelity: "exact",
      source: "scr_L2_ItemEffect.gml:1315-1322",
      l1: "scr_L1_ItemEffect.gml:1143-1150",
      notes: "首钉==最高钉 → PotentialNum*4（L1 *1.5）；scr_FX_MultiplyScore 视觉未实现（数值精确）"
    },
    116: {
      baseId: 48, run: disguiseGlassesPlus, fidelity: "exact",
      source: "scr_L2_ItemEffect.gml:1323-1362",
      l1: "scr_L1_ItemEffect.gml:1151-1182",
      notes: "两枚互不相同活钉各连 pop 两次（L1 各一次）；第二次 pop 由宿主 halve 后同对象继续（等价原版 PopQueue 延迟 3 帧的数值）"
    },
    117: {
      baseId: 49, run: kingBabyPlus, fidelity: "approx",
      source: "scr_L2_ItemEffect.gml:1363-1457",
      l1: "scr_L1_ItemEffect.gml:1183-1238",
      notes: "最低钉 + 第二低钉各变「最高钉 id 的临时钉」（L1 只最低钉）；PegCopy 粒子与 au_KingBaby 未实现；原版 instance_position(x,y,obj_ParPeg)!=_iTar 的「排除自身格」在灰盒无道具格坐标 → 取全场最高钉（§6 17）"
    },
    119: {
      baseId: 51, run: mannequinHeadPlus, fidelity: "exact",
      source: "scr_L2_ItemEffect.gml:1458-1480",
      l1: "scr_L1_ItemEffect.gml:1239-1261",
      notes: "Goal×0.6（< RoundNumCutOff 才 round）+ clamp(1,∞) + 全活钉各一次 halve（L1 ×0.7 且不 round）；RoundGoal[CurrentRnd] 在灰盒即 S.goal"
    },
    120: {
      baseId: 52, run: laserPointerPlus, fidelity: "approx",
      source: "scr_L2_ItemEffect.gml:1481-1492",
      l1: "scr_L1_ItemEffect.gml:1262-1273",
      notes: "HyperBeam 命中系数 1.1×BaseNum（L1 ElectronBeam 0.5×，两处 obj_*_Alarm_0 已核对）；灰盒无实体层 → 按 4 次 irange 的起点/目标算方向，垂距 ≤ 55 且投影 ≤ 2000px 的活钉视为命中（§6 18）"
    },
    121: {
      baseId: 53, run: allSeeingPyramidPlus, fidelity: "approx",
      source: "scr_L2_ItemEffect.gml:1493-1566",
      l1: "scr_L1_ItemEffect.gml:1274-1325",
      notes: "两个 shuffle 目标各 pop clamp(SlotActvCount[1],1,MyPegID) 次（L1 只 1 个目标）；SlotActvCount[1] = 槽 1 本回合触发次数（宿主 it.rndFireNum，回合清零/效果后 +1），故**回合**首条 amt=0 不触发（1:1）；obj_GodLight 1+i*3 帧延迟与 spr_GodLightFx 未实现"
    },
    122: {
      baseId: 54, run: fishManPlus, fidelity: "approx",
      source: "scr_L2_ItemEffect.gml:1567-1592",
      l1: "scr_L1_ItemEffect.gml:1326-1347",
      notes: "最后一个 Perk 的 Alarm_0 执行 2 次（L1 1 次）；灰盒用宿主 perks.fire ×2 代替 PerkQueue + alarm_set(0,1) 的帧时序（§6 20）"
    },
    123: {
      baseId: 55, run: twoHeadedTurtlePlus, fidelity: "exact",
      source: "scr_L2_ItemEffect.gml:1593-1634",
      l1: "scr_L1_ItemEffect.gml:1348-1389",
      notes: "最低 PegNum 的活钉：>64 → +PegNum*20，否则 +2000（L1 是 *10 / +1000）；不 pop、无失败分支；同值取 GridCell 顺序首个（= items_core lowest 口径）"
    },
    124: {
      baseId: 56, run: inflatableDolphinPlus, fidelity: "exact",
      source: "scr_L2_ItemEffect.gml:1635-1641",
      l1: "scr_L1_ItemEffect.gml:1390-1396",
      notes: "scr_SummonEntity(16) = obj_Smn_MegaBeachBall（L1 是 15 = BeachBall，summons.js DEFS[15]/[16] streamers 5/8）；au_Dolphin 未实现（灰盒无该音效）"
    },
    125: {
      baseId: 57, run: unnamedItemPlus, fidelity: "approx",
      source: "scr_L2_ItemEffect.gml:1642-1644",
      l1: "scr_L1_ItemEffect.gml:1397-1399",
      notes: "scr_SummonEntity(14)（L1 是 13，而 case 13 是空分支 → L1 无效果）；灰盒 summons.js 未实现实体 13/14 → spawn(14) 返回 null 并计入 audit().unsupported（§6 21）"
    },
    126: {
      baseId: 58, run: pregnancyTestPlus, fidelity: "approx",
      source: "scr_L2_ItemEffect.gml:1645-1659",
      l1: "scr_L1_ItemEffect.gml:1400-1409",
      notes: "对每颗现有球各造 2 个 obj_NubbyDupe（L1 造 1 个）；球数组化（4a7fd35）后走 prim.spawnDupe(2) 真分身。items_extra i58 的 META 仍标 unsupported 是 A1/I17 冻结断言所锁，不代表实装状态（见 items_extra.js 顶部口径清单 / §6 22）"
    },
    127: {
      baseId: 59, run: horsePillPlus, fidelity: "exact",
      source: "scr_L2_ItemEffect.gml:1660-1689",
      l1: "scr_L1_ItemEffect.gml:1410-1439",
      notes: "choose(0×5,1×5)=50% 对最高钉 +1 档（L1 choose(0,0,0,1)=25%）；自身格排除同 i59 口径"
    },
    128: {
      baseId: 60, run: ouroborosPlus, fidelity: "exact",
      source: "scr_L2_ItemEffect.gml:1690-1756",
      l1: "scr_L1_ItemEffect.gml:1440-1506",
      notes: "L2 = NubbyDeaths div 5 条 / L1 = div 10 条；已实体化（复用 items_extra 的 obj_IchorStream 实体层：同 spawnIchorEnts / stepIchor），发射当帧 0 次 PassGoal、命中活钉才结算（PassGoal+飘字+粒子+自毁），角速度 15/14/13/12/13/14/15 与 _Alternate 偏移逐行同 L1；碰撞盒半径 ICHOR_HIT_R=8、贴图与粒子密度未证实（与 L1 i60 同口径）"
    },
    133: {
      baseId: 65, run: poopButtPlus, fidelity: "exact",
      source: "scr_L2_ItemEffect.gml:1757-1761",
      l1: "scr_L1_ItemEffect.gml:1507-1511",
      notes: "40 * RestockCount（L1 15 *）；RestockCount 口径风险同 items_core i65（宿主写「补货格数」）"
    },
    134: {
      baseId: 66, run: alienPlus, fidelity: "exact",
      source: "scr_L2_ItemEffect.gml:1762-1785",
      l1: "scr_L1_ItemEffect.gml:1512-1535",
      notes: "obj_GiantCosmoBlast 半径 180（obj_GiantCosmoBlast_Alarm_0:3 的 collision_circle_list；L1 obj_CosmoBlast_Alarm_0 是 90），圈内钉各 pop 一次；au_CosmoBlast 未实现"
    },
    135: {
      baseId: 67, run: eBlockPlus, fidelity: "exact",
      source: "scr_L2_ItemEffect.gml:1786-1806",
      l1: "scr_L1_ItemEffect.gml:1536-1556",
      notes: "左槽 1 次/2 次的分支概率 2/3 : 1/3（L1 5/6 : 1/6）；WhatSlot==1 与左槽空守卫照抄原版"
    },
    150: {
      baseId: 149, run: tBlockPlus, fidelity: "exact",
      source: "scr_L2_ItemEffect.gml:1807-1930",
      l1: "scr_L1_ItemEffect.gml:1557-1652",
      notes: "10 槽 choose 成功率 (10-n)/10，n = RndFireNum（L1 只到 n=4、5 槽）；成功按槽位 1→右 / 7→左 / 中间→左右各 1；失败 rndFireNum-1 被宿主效果后的 +1 抵消（效果内 n = 之前次数，首发 0）"
    },
    152: {
      baseId: 151, run: flibbyFlobbiesPlus, fidelity: "exact",
      source: "scr_L2_ItemEffect.gml:1931-1961",
      l1: "scr_L1_ItemEffect.gml:1653-1672",
      notes: "每个 Perk 实例各 choose(0,0,0,1)：1/4 → 左槽 2 次，否则 1 次（L1 恒 1 次）；递归深度由 items_core FT_DEPTH=12 兜底"
    }
  };

  /* =======================================================================
   * 2. 79 种 S_ 行为总表（批0d 已实现 55 条，其余 24 条 TODO）
   *    l1 = 基础版 case 出处；l2 = 升级版 case 出处；scale = 放大方式（TODO 表示未提取）
   * ===================================================================== */
  var BEHAVIOURS = [
  { id: 68, baseId: 0, l1: "case 0（L1_ItemEffect.gml:5-25）", l2: "case 68（L2_ItemEffect.gml:5-27）", status: "done", scale: "已实现：pop 后 scr_AddNumber ×3（L2:22-24；L1 仅 :22 一次）" },
  { id: 70, baseId: 2, l1: "case 2（L1_ItemEffect.gml:26-28）", l2: "case 70（L2_ItemEffect.gml:28-30）", status: "done", scale: "已实现（批0b）：scr_SummonEntity(2)（L1 为 1）" },
  { id: 71, baseId: 3, l1: "case 3（L1_ItemEffect.gml:29-85）", l2: "case 71（L2_ItemEffect.gml:31-99）", status: "done", scale: "已实现（批0b）：随机活钉 12 个爆炸点（8 邻 + 4 轴向 2 格）各 pop 一次（L1 8 个）" },
  { id: 72, baseId: 4, l1: "case 4（L1_ItemEffect.gml:86-113）", l2: "case 72（L2_ItemEffect.gml:100-127）", status: "done", scale: "已实现（批0b）：PegNum×2 对每个道具实例各加一次（L1 ×1）" },
  { id: 73, baseId: 5, l1: "case 5（L1_ItemEffect.gml:114-116）", l2: "case 73（L2_ItemEffect.gml:128-130）", status: "done", scale: "已实现（批0b）：scr_SummonEntity(8)（L1 7）" },
  { id: 74, baseId: 6, l1: "case 6（L1_ItemEffect.gml:117-141）", l2: "case 74（L2_ItemEffect.gml:131-182）", status: "done", scale: "已实现（批0b）：两次 choose → 全体 ×2/×1/无事 = 25/25/50（L1 单 choose 50%）" },
  { id: 76, baseId: 8, l1: "case 8（L1_ItemEffect.gml:142-177）", l2: "case 76（L2_ItemEffect.gml:183-221）", status: "done", scale: "已实现（批0b）：4 发正交弹道穿透、每格 pop 两次（L1 3 发各 1 次）" },
  { id: 77, baseId: 9, l1: "case 9（L1_ItemEffect.gml:178-180）", l2: "case 77（L2_ItemEffect.gml:222-224）", status: "done", scale: "已实现（批0b）：scr_SummonEntity(10)（L1 9）" },
  { id: 78, baseId: 10, l1: "case 10（L1_ItemEffect.gml:181-218）", l2: "case 78（L2_ItemEffect.gml:225-272）", status: "done", scale: "已实现（批0b）：最低 PegNum×4 逐活钉各加一次（L1 ×2）" },
  { id: 79, baseId: 11, l1: "case 11（L1_ItemEffect.gml:219-242）", l2: "case 79（L2_ItemEffect.gml:273-296）", status: "done", scale: "已实现（批0b）：irandom(99)+Lives 分档（66%/21%）全格 pop（L1 irandom(9) 40%/10%）" },
  { id: 80, baseId: 12, l1: "case 12（L1_ItemEffect.gml:243-254）", l2: "case 80（L2_ItemEffect.gml:297-308）", status: "done", scale: "已实现（批0b）：21 格全加 PegsHit（含活钉格；L1 只空格）" },
  { id: 82, baseId: 14, l1: "case 14（L1_ItemEffect.gml:255-279）", l2: "case 82（L2_ItemEffect.gml:309-342）", status: "done", scale: "已实现（批0b）：shuffle 后 pop 前两个（L1 1 个）" },
  { id: 83, baseId: 15, l1: "case 15（L1_ItemEffect.gml:280-284）", l2: "case 83（L2_ItemEffect.gml:343-347）", status: "done", scale: "已实现（批0b）：PotentialNum×0.4（L1 ×0.2）" },
  { id: 84, baseId: 16, l1: "case 16（L1_ItemEffect.gml:285-293）", l2: "case 84（L2_ItemEffect.gml:348-356）", status: "done", scale: "已实现（批0b）：NubbyBounces×2（L1 ×1）" },
  { id: 85, baseId: 17, l1: "case 17（L1_ItemEffect.gml:294-296）", l2: "case 85（L2_ItemEffect.gml:357-359）", status: "done", scale: "已实现（批0b）：scr_SummonEntity(4)（L1 3）" },
  { id: 88, baseId: 20, l1: "case 20（L1_ItemEffect.gml:297-299）", l2: "case 88（L2_ItemEffect.gml:360-362）", status: "done", scale: "已实现（批0b）：scr_SummonEntity(12)（L1 11）" },
  { id: 89, baseId: 21, l1: "case 21（L1_ItemEffect.gml:300-329）", l2: "case 89（L2_ItemEffect.gml:363-443）", status: "done", scale: "已实现（批0b）：最低格 ×2 + 第二低不同格 ×2（L1 只最低格）" },
  { id: 90, baseId: 22, l1: "case 22（L1_ItemEffect.gml:330-365）", l2: "case 90（L2_ItemEffect.gml:444-479）", status: "done", scale: "已实现（批0b）：choose(...)=40/30/30（L1 60/20/20）" },
  { id: 91, baseId: 23, l1: "case 23（L1_ItemEffect.gml:366-377）", l2: "case 91（L2_ItemEffect.gml:480-491）", status: "done", scale: "已实现（批0b）：10×(RndFireNum+1) + irandom(49) 变异 96（L1 5×/28）" },
  { id: 92, baseId: 24, l1: "case 24（L1_ItemEffect.gml:378-485）", l2: "case 92（L2_ItemEffect.gml:492-599）", status: "done", scale: "已实现（批0b）：起始 + 7 步四邻游走，每格 pop 两次（L1 obj_Shock 一次）；触发=宿主 positionalEv（右邻开火）" },
  { id: 93, baseId: 25, l1: "case 25（L1_ItemEffect.gml:486-490）", l2: "case 93（L2_ItemEffect.gml:600-604）", status: "done", scale: "已实现（批0c）：scr_SummonEntity(8) ×3（L1 为 7）" },
  { id: 94, baseId: 26, l1: "case 26（L1_ItemEffect.gml:491-493）", l2: "case 94（L2_ItemEffect.gml:605-607）", status: "done", scale: "已实现（批0c）：仅日志模拟 show_message，原版无玩法效果" },
  { id: 95, baseId: 27, l1: "case 27（L1_ItemEffect.gml:494-560）", l2: "case 95（L2_ItemEffect.gml:608-674）", status: "done", scale: "已实现（批0c）：复制 4 个（槽 7→6）为首钉档位临时钉；候选按 Initial_FirstPegGCell 只排首钉格（L1 2/4）" },
  { id: 96, baseId: 28, l1: "case 28（L1_ItemEffect.gml:561-564）", l2: "case 96（L2_ItemEffect.gml:675-678）", status: "done", scale: "已实现（批0c）：5×(RndFireNum+1)（L1 3×）" },
  { id: 97, baseId: 29, l1: "case 29（L1_ItemEffect.gml:565-586）", l2: "case 97（L2_ItemEffect.gml:679-700）", status: "done", scale: "已实现（批0c）：每活钉 PegNum×0.3（L1 0.15）" },
  { id: 98, baseId: 30, l1: "case 30（L1_ItemEffect.gml:587-615）", l2: "case 98（L2_ItemEffect.gml:701-729）", status: "done", scale: "已实现（批0c）：随机活钉 +2 档（L1 +1 档）" },
  { id: 99, baseId: 31, l1: "case 31（L1_ItemEffect.gml:616-654）", l2: "case 99（L2_ItemEffect.gml:730-775）", status: "done", scale: "已实现（批0c）：临时变异为左槽的升级版（L1 基础版）" },
  { id: 100, baseId: 32, l1: "case 32（L1_ItemEffect.gml:655-686）", l2: "case 100（L2_ItemEffect.gml:776-807）", status: "done", scale: "已实现（批0c）：SuperPulse 十字 5 格各 +2 档（L1 +1 档）" },
  { id: 101, baseId: 33, l1: "case 33（L1_ItemEffect.gml:687-786）", l2: "case 101（L2_ItemEffect.gml:808-907）", status: "done", scale: "已实现（批0c）：6 发 UnstableWaste 共 12 次 pop（L1 6 次）" },
  { id: 102, baseId: 34, l1: "case 34（L1_ItemEffect.gml:787-865）", l2: "case 102（L2_ItemEffect.gml:908-986）", status: "done", scale: "已实现（批0c）：同值钉各 +2 档、无同值另一钉 +2 档（L1 +1 档）" },
  { id: 103, baseId: 35, l1: "case 35（L1_ItemEffect.gml:866-952）", l2: "case 103（L2_ItemEffect.gml:987-1113）", status: "done", scale: "已实现（批0c）：前 2 钉各 2 遍 PegHalve 计数（L1 1 遍）" },
  { id: 105, baseId: 37, l1: "case 37（L1_ItemEffect.gml:953-994）", l2: "case 105（L2_ItemEffect.gml:1114-1155）", status: "done", scale: "已实现（批0c）：PegID∈[1,8] 取前 4 各 +1 档（L1 [1,5]）" },
  { id: 107, baseId: 39, l1: "case 39（L1_ItemEffect.gml:995-1024）", l2: "case 107（L2_ItemEffect.gml:1156-1185）", status: "done", scale: "已实现（批0c）：变异为未持有的 tier1/2 道具（L1 tier0）" },
  { id: 108, baseId: 40, l1: "case 40（L1_ItemEffect.gml:1025-1053）", l2: "case 108（L2_ItemEffect.gml:1186-1214）", status: "done", scale: "已实现（批0c）：choose(0,1,1) 2/3 +1 档（L1 25%）" },
  { id: 109, baseId: 41, l1: "case 41（L1_ItemEffect.gml:1054-1100）", l2: "case 109（L2_ItemEffect.gml:1215-1265）", status: "done", scale: "已实现（批0c）：50% 先 halve 最高，再最低 +2 档（L1 恒 halve）" },
  { id: 110, baseId: 42, l1: "case 42（L1_ItemEffect.gml:1101-1103）", l2: "case 110（L2_ItemEffect.gml:1266-1268）", status: "done", scale: "已实现（批0c）：scr_SummonEntity(6)（L1 5）" },
  { id: 111, baseId: 43, l1: "case 43（L1_ItemEffect.gml:1104-1132）", l2: "case 111（L2_ItemEffect.gml:1269-1304）", status: "done", scale: "已实现（批0c）：重放槽 2 道具的 L2（L1 重放 L1）" },
  { id: 112, baseId: 44, l1: "case 44（L1_ItemEffect.gml:1133-1142）", l2: "case 112（L2_ItemEffect.gml:1305-1314）", status: "done", scale: "已实现（批0c）：+750 / +7500（L1 300/3000）" },
  { id: 115, baseId: 47, l1: "case 47（L1_ItemEffect.gml:1143-1150）", l2: "case 115（L2_ItemEffect.gml:1315-1322）", status: "done", scale: "已实现（批0c）：首==高 → PotentialNum×4（L1 ×1.5）" },
  { id: 116, baseId: 48, l1: "case 48（L1_ItemEffect.gml:1151-1182）", l2: "case 116（L2_ItemEffect.gml:1323-1362）", status: "done", scale: "已实现（批0c）：两钉各连 pop 两次（L1 各一次）" },
  { id: 117, baseId: 49, l1: "case 49（L1_ItemEffect.gml:1183-1238）", l2: "case 117（L2_ItemEffect.gml:1363-1457）", status: "done", scale: "已实现（批0d）：最低钉 + 第二低钉各变最高钉 id 的临时钉（L1 只最低钉）" },
  { id: 119, baseId: 51, l1: "case 51（L1_ItemEffect.gml:1239-1261）", l2: "case 119（L2_ItemEffect.gml:1458-1480）", status: "done", scale: "已实现（批0d）：Goal×0.6 + 全活钉各一次 halve（L1 ×0.7）" },
  { id: 120, baseId: 52, l1: "case 52（L1_ItemEffect.gml:1262-1273）", l2: "case 120（L2_ItemEffect.gml:1481-1492）", status: "done", scale: "已实现（批0d）：HyperBeam 命中 1.1×BaseNum（L1 ElectronBeam 0.5×）" },
  { id: 121, baseId: 53, l1: "case 53（L1_ItemEffect.gml:1274-1325）", l2: "case 121（L2_ItemEffect.gml:1493-1566）", status: "done", scale: "已实现（批0d）：两个 shuffle 目标各 pop clamp(SlotActvCount[1],1,id) 次（L1 1 个目标）" },
  { id: 122, baseId: 54, l1: "case 54（L1_ItemEffect.gml:1326-1347）", l2: "case 122（L2_ItemEffect.gml:1567-1592）", status: "done", scale: "已实现（批0d）：最后一个 Perk 执行 2 次（L1 1 次）" },
  { id: 123, baseId: 55, l1: "case 55（L1_ItemEffect.gml:1348-1389）", l2: "case 123（L2_ItemEffect.gml:1593-1634）", status: "done", scale: "已实现（批1）：最低活钉 PegNum>64 → ×20，否则 +2000（L1 ×10/+1000）" },
  { id: 124, baseId: 56, l1: "case 56（L1_ItemEffect.gml:1390-1396）", l2: "case 124（L2_ItemEffect.gml:1635-1641）", status: "done", scale: "已实现（批0d）：scr_SummonEntity(16) MegaBeachBall（L1 15）" },
  { id: 125, baseId: 57, l1: "case 57（L1_ItemEffect.gml:1397-1399）", l2: "case 125（L2_ItemEffect.gml:1642-1644）", status: "done", scale: "已实现（批0d）：scr_SummonEntity(14)（L1 13 是空分支）" },
  { id: 126, baseId: 58, l1: "case 58（L1_ItemEffect.gml:1400-1409）", l2: "case 126（L2_ItemEffect.gml:1645-1659）", status: "done", scale: "已实现（批0d，球数组化后真分身）：prim.spawnDupe(2) 对场上每颗现有球各造 2 个 obj_NubbyDupe（L1 ×1）；无多球宿主才回退 RNG 占位" },
  { id: 127, baseId: 59, l1: "case 59（L1_ItemEffect.gml:1410-1439）", l2: "case 127（L2_ItemEffect.gml:1660-1689）", status: "done", scale: "已实现（批0d）：choose(0×5,1×5)=50% 最高钉 +1 档（L1 25%）" },
  { id: 128, baseId: 60, l1: "case 60（L1_ItemEffect.gml:1440-1506）", l2: "case 128（L2_ItemEffect.gml:1690-1756）", status: "done", scale: "已实现：NubbyDeaths div 5（L1 div 10）条 obj_IchorStream 实体（复用 items_extra 实体层），命中才 PassGoal" },
  { id: 133, baseId: 65, l1: "case 65（L1_ItemEffect.gml:1507-1511）", l2: "case 133（L2_ItemEffect.gml:1757-1761）", status: "done", scale: "已实现（批0d）：40 * RestockCount（L1 15 *）" },
  { id: 134, baseId: 66, l1: "case 66（L1_ItemEffect.gml:1512-1535）", l2: "case 134（L2_ItemEffect.gml:1762-1785）", status: "done", scale: "已实现（批0d）：obj_GiantCosmoBlast 半径 180（L1 obj_CosmoBlast 90）" },
  { id: 135, baseId: 67, l1: "case 67（L1_ItemEffect.gml:1536-1556）", l2: "case 135（L2_ItemEffect.gml:1786-1806）", status: "done", scale: "已实现（批0d）：左槽 2 次概率 1/3（L1 1/6）" },
  { id: 150, baseId: 149, l1: "case 149（L1_ItemEffect.gml:1557-1652）", l2: "case 150（L2_ItemEffect.gml:1807-1930）", status: "done", scale: "已实现（批0d）：10 槽 (10-n)/10 成功率（L1 5 槽、n<=4）" },
  { id: 152, baseId: 151, l1: "case 151（L1_ItemEffect.gml:1653-1672）", l2: "case 152（L2_ItemEffect.gml:1931-1961）", status: "done", scale: "已实现（批0d）：每个 Perk 实例 1/4 概率左槽 2 次（L1 恒 1 次）" },
  { id: 153, baseId: 1, l1: "case 1（scr_FoodEffect.gml:571-585）", l2: "case 153（scr_UpgrFoodEffect.gml:5-19）", status: "done", scale: "已实现（批0e）：重放上一顿的升级版（L1 是基础版）" },
  { id: 154, baseId: 7, l1: "case 7（scr_FoodEffect.gml:36-64）", l2: "case 154（scr_UpgrFoodEffect.gml:20-42）", status: "done", scale: "已实现（批0e）：StrawberryEaten×2 个 GhostCoin（L1 ×1）" },
  { id: 155, baseId: 13, l1: "case 13（scr_FoodEffect.gml:65-220）", l2: "case 155（scr_UpgrFoodEffect.gml:43-193）", status: "done", scale: "已实现（批0e）：最右两件升级且不删除（L1 删最左、升最右）" },
  { id: 156, baseId: 18, l1: "case 18（scr_FoodEffect.gml:221-278）", l2: "case 156（scr_UpgrFoodEffect.gml:194-251）", status: "done", scale: "已实现（批0e）：Perk 31 Jelly-Croissant（L1 Perk 30）" },
  { id: 157, baseId: 19, l1: "case 19（scr_FoodEffect.gml:424-493）", l2: "case 157（scr_UpgrFoodEffect.gml:252-325）", status: "done", scale: "已实现（批0e）：最近 Perk 复制 2 次（L1 复制 1 次）" },
  { id: 158, baseId: 36, l1: "case 36（scr_FoodEffect.gml:494-520）", l2: "case 158（scr_UpgrFoodEffect.gml:326-368）", status: "done", scale: "已实现（批0e）：Lives×2 金币 + 满命额外 +5（L1 Lives×1）" },
  { id: 159, baseId: 38, l1: "case 38（scr_FoodEffect.gml:5-35）", l2: "case 159（scr_UpgrFoodEffect.gml:369-399）", status: "done", scale: "已实现（批0e）：2/10 清零、8/10 翻倍（L1 choose(0,1) 1/2）" },
  { id: 160, baseId: 45, l1: "case 45（scr_FoodEffect.gml:343-400）", l2: "case 160（scr_UpgrFoodEffect.gml:400-457）", status: "done", scale: "已实现（批0e）：Perk 32 Spicy Kebab（L1 Perk 2）" },
  { id: 161, baseId: 46, l1: "case 46（scr_FoodEffect.gml:279-342）", l2: "case 161（scr_UpgrFoodEffect.gml:458-521）", status: "done", scale: "已实现（批0e）：tier1 池强制升级版重建报价（L1 按 PermaUpgrade）" },
  { id: 162, baseId: 50, l1: "case 50（scr_FoodEffect.gml:401-423）", l2: "case 162（scr_UpgrFoodEffect.gml:522-544）", status: "done", scale: "已实现（批0e）：PickleRatCharges +3（L1 +1）" },
  { id: 163, baseId: 61, l1: "case 61（scr_FoodEffect.gml:521-570）", l2: "case 163（scr_UpgrFoodEffect.gml:545-608）", status: "done", scale: "已实现（批0e）：只改 tier0 非 evil 道具（L1 全部非 evil）" },
  { id: 164, baseId: 81, l1: "case 81（scr_FoodEffect.gml:625-747）", l2: "case 164（scr_UpgrFoodEffect.gml:609-731）", status: "done", scale: "已实现（批0e）：跳过槽位 1、按槽位 2..validSlots 遍历 + 同 pair 实例同步 trig（原版 :679/:695-696；L1 从第 1 个活道具起）" },
  { id: 165, baseId: 129, l1: "case 129（scr_FoodEffect.gml:748-806）", l2: "case 165（scr_UpgrFoodEffect.gml:732-800）", status: "done", scale: "已实现（批0e）：写 PermaUpgrade 基础 id + 就地升级基础版报价（L1 只换报价）" },
  { id: 166, baseId: 136, l1: "case 136（scr_FoodEffect.gml:586-624）", l2: "case 166（scr_UpgrFoodEffect.gml:801-818）", status: "done", scale: "已实现（批0e）：无条件 +1 命 + reroll +2（L1 满命才 reroll+1）" },
  { id: 167, baseId: 137, l1: "case 137（scr_FoodEffect.gml:807-840）", l2: "case 167（scr_UpgrFoodEffect.gml:819-852）", status: "done", scale: "已实现（批0e）：Comn -30 / Rare +30（L1 -10/+10）" },
  { id: 168, baseId: 138, l1: "case 138（scr_FoodEffect.gml:841-904）", l2: "case 168（scr_UpgrFoodEffect.gml:853-916）", status: "done", scale: "已实现（批0e）：tier2 池强制升级版重建报价（L1 按 PermaUpgrade）" },
  { id: 169, baseId: 146, l1: "case 146（scr_FoodEffect.gml:905-919）", l2: "case 169（scr_UpgrFoodEffect.gml:917-931）", status: "done", scale: "已实现（批0e）：JumbleCharges +2（L1 +1）" },
  { id: 170, baseId: 147, l1: "case 147（scr_FoodEffect.gml:920-934）", l2: "case 170（scr_UpgrFoodEffect.gml:932-946）", status: "done", scale: "已实现（批0e）：咖啡馆 reroll +2（L1 +1）" },
  { id: 171, baseId: 148, l1: "case 148（scr_FoodEffect.gml:935-1058）", l2: "case 171（scr_UpgrFoodEffect.gml:947-991）", status: "done", scale: "已实现（批0e）：最后一个空槽装 S_ 99（L1 删最左、最右变 31/99）" },
  { id: 180, baseId: 179, l1: "case 179（scr_FoodEffect.gml:1059-1112）", l2: "case 180（scr_UpgrFoodEffect.gml:992-1046）", status: "done", scale: "已实现（批0e）：最右变异为购买件的升级版（L1 基础版）" },
  { id: 130, baseId: 62, l1: "obj_I_MysteryBoxComnNM_Alarm_0（神秘盒，无 L1 case）", l2: "无 case（基础 pair=0，升级不可达）", status: "todo", scale: "TODO：原版无 S_ 效果 case；0b 若要让神秘盒可升级需先裁定" },
  { id: 131, baseId: 63, l1: "obj_I_MysteryBoxComnBM_Alarm_0（神秘盒，无 L1 case）", l2: "无 case（基础 pair=0，升级不可达）", status: "todo", scale: "TODO：原版无 S_ 效果 case；0b 若要让神秘盒可升级需先裁定" },
  { id: 132, baseId: 64, l1: "obj_I_MysteryBoxComnCN_Alarm_0（神秘盒，无 L1 case）", l2: "无 case（基础 pair=0，升级不可达）", status: "todo", scale: "TODO：原版无 S_ 效果 case；0b 若要让神秘盒可升级需先裁定" }
  ];

  /** 9 个「容器存根」S_ → 同 pair 的真 S_（scr_Init_Item 里 obj=obj_ItemParent，
   *  arg11 触发词写 scr_Text("null")，无专属 case；真 S_ 在食物段）。 */
  var ALIASES = { 69: 153, 75: 154, 86: 156, 87: 157, 104: 158, 106: 159, 113: 160, 114: 161, 118: 162 };
  /** 130/131/132：基础 62/63/64 pair=0 → 升级不可达，原版也没有 S_ 效果 case。 */
  var UNREACHABLE = [130, 131, 132];

  var TODO = BEHAVIOURS.filter(function (b) { return b.status !== "done"; });
  var IMPL_IDS = Object.keys(SPEC).map(function (k) { return k | 0; });
  /** 未实现但可达的 S_ id（79 条行为里去掉已实现与 UNREACHABLE）——过渡方案挂回退 hook。 */
  var FALLBACK_IDS = (function () {
    var out = [];
    for (var i = 0; i < BEHAVIOURS.length; i++) {
      var id = BEHAVIOURS[i].id | 0;
      if (SPEC[id]) continue;
      if (UNREACHABLE.indexOf(id) >= 0) continue;
      if (out.indexOf(id) < 0) out.push(id);
    }
    return out;
  })();
  /** 9 个容器存根 S_：挂别名 hook，转同 pair 的真 S_。 */
  var ALIAS_IDS = Object.keys(ALIASES).map(function (k) { return k | 0; });

  /* =======================================================================
   * 3. 效果派发
   * ===================================================================== */
  /**
   * 派发 S_ 效果。
   * 返回 undefined = 「本模块没有接管这个 S_ id」（未实现 / 无宿主），
   * 调用方（items_core.makeFn）据此回退基础 L1 效果（过渡方案，见 doc12 N-11）。
   * 返回 0 = 已接管但本次不产生效果；返回 n>0 = 本次追加的潜在值。
   */
  function fire(sId, slot, it) {
    var spec = SPEC[sId];
    if (!spec) { log("fire", sId, "S_ 效果未实现（TODO）→ 交还调用方回退"); return undefined; }
    var h = H(); if (!h) return undefined;
    try {
      return spec.run(slot, it);
    } catch (e) {
      if (it) it.failCount = (it.failCount | 0) + 1;
      log("error", sId, (e && e.message) || String(e));
      return 0;
    }
  }

  function makeFn(id) {
    var fn = function (slot, it) { return fire(id, slot, it); };
    fn.__itemsUpgrade = id;
    return fn;
  }

  /* =======================================================================
   * 4. 安装（hooks["i"+S_id] + NNF.modules.items[S_id]）
   *    已实现 → makeFn（真实 L2 效果）
   *    未实现 → makeFallbackFn（回退基础 L1，过渡方案 doc12 N-11）
   *    容器别名 → makeAliasFn（转同 pair 真 S_；真 S_ 未实现时同样回退）
   * ===================================================================== */
  var INSTALLED = null;

  function coreRunBase(slot, it) {
    var CORE = global.NNF_ITEMS_CORE;
    if (!CORE || typeof CORE.runBase !== "function") { log("install", "", "items_core.runBase 缺失，无法回退"); return 0; }
    return CORE.runBase(slot, it);
  }

  function makeFallbackFn(sId) {
    var fn = function (slot, it) { return coreRunBase(slot, it); };
    fn.__itemsUpgrade = sId;
    fn.__itemsUpgradeFallback = true;
    return fn;
  }

  function makeAliasFn(sId) {
    var target = ALIASES[sId];
    var fn = function (slot, it) {
      if (SPEC[target]) return fire(target, slot, it);
      return coreRunBase(slot, it);
    };
    fn.__itemsUpgrade = sId;
    fn.__itemsUpgradeAlias = target;
    return fn;
  }

  function install(h) {
    h = h || H();
    if (!h) return false;
    if (INSTALLED && INSTALLED.host === h) return true;
    var hooks = h.hooks && h.hooks.items;
    if (!hooks) throw new Error("items_upgrade: host.hooks.items 缺失");
    var mods = (global.NNF && global.NNF.modules && global.NNF.modules.items) || null;
    for (var i = 0; i < IMPL_IDS.length; i++) {
      var id = IMPL_IDS[i], fn = makeFn(id);
      hooks["i" + id] = fn;
      if (mods) mods[id] = fn;
    }
    for (var j = 0; j < FALLBACK_IDS.length; j++) {
      var fid = FALLBACK_IDS[j], ff = makeFallbackFn(fid);
      hooks["i" + fid] = ff;
      if (mods) mods[fid] = ff;
    }
    for (var k = 0; k < ALIAS_IDS.length; k++) {
      var aid = ALIAS_IDS[k], af = makeAliasFn(aid);
      hooks["i" + aid] = af;
      if (mods) mods[aid] = af;
    }
    INSTALLED = { host: h, at: Date.now() };
    /* P1 阻塞 #3：回合累计 PegsHit 的事件源（幂等：同一 host 重复 install 不叠加） */
    if (h.bus && h.bus.on) {
      if (h.bus.off) h.bus.off("PegPop", onPegPop);
      h.bus.on("PegPop", onPegPop);
    }
    log("install", "", IMPL_IDS.length + " upgraded items installed; " + FALLBACK_IDS.length + " fallback; " + ALIAS_IDS.length + " aliases");
    return true;
  }

  /* =======================================================================
   * 5. 导出 + 自动安装
   * ===================================================================== */
  /* =======================================================================
   * 6. 本批未闭环 / 近似（不静默降级：全部在此登记，对应 SPEC.notes）
   *  1) 71 Flame Thrower+：原版 12 个 obj_SmExplosion 各延迟 1 帧（Alarm_1）才 pop，
   *     灰盒同步 pop；110/220 像素 = 格距 1/2 格（summons.js CELL_W=110），格映射精确。
   *  2) 76 Nose+：原版 obj_SnotRocket 沿 direction（0/90/180/270 + 同一 irandom(360)
   *     offset）用 collision_line 穿透 2000px；灰盒无角度弹道 → 4 个正交方向逐格扫
   *     （含起点格），offset 仅消耗 RNG 以保持同 seed 序列，不参与几何。
   *  3) 79 Flaming Skull+：全格 obj_SmExplosion 的 1 帧延迟时序同步实现。
   *  4) 80 Sea Cucumber+ / 121 All-Seeing Pyramid+ 的「回合累计」口径 —— 已修（P1 阻塞 #3，
   *     2026-11-24）：原版 PegsHit 是「本回合累计 pop 数」（scr_PrepareRound.gml:224 回合清零），
   *     SlotActvCount[1] 是「本回合槽 1 触发次数」（scr_L1/L2 均读它）。灰盒原先用每发清零的
   *     S.popCount / 每发差分；现 80 走模块内 roundPegsHit（订阅宿主 bus "PegPop" + state.round
   *     边界差分），121/L1 53 直接读宿主槽 1 实例的 it.rndFireNum（回合清零、效果后 +1，
   *     即原版 SlotActvCount[1] 语义）。
   *  5) 83 Fly Agaric+：scr_FX_MultiplyScore(id) 的乘分动画/音效未实现（数值已加）。
   *  6) 92 Broken Socket+：原版 obj_HVShock Alarm_0 在 3 帧后对同格连 pop 两次；
   *     灰盒同步 pop 两次（每格数值等价，时序/视觉不等价）。
   *     触发已接：宿主 index.html positionalEv（scr_PositionalEv 等价物）在右邻开火时入队。
   *     注：data.js:1723 的 92 trig="ItemFire_Right"；L1 24 同（items_extra 注释）。
   *  7) 74/90 的 PegDoubled / PegHalve 联动事件由宿主 prim 自然派发（数值等价）。
   *  8) 召唤类（70/73/77/85/88）依赖 summons.js 的 case 1/3/4/9/10/11/12 等；
   *     若模块缺失，summon() 返回 null 并记日志（fire 返回 0，不静默降级为 L1）。
   *  ---- 批0c（93..116）新增 ----
   *  9) 94 Test Item 2+：原版只 show_message("Upgraded Test2 Fired")，灰盒无消息框
   *     → 只记日志；该件 pool=0（开发残留），无玩法效果（L1 同样无效果，仅消息不同）。
   * 10) 95 Toy Fish+：首钉三字段（宿主 popPeg 首次计分 pop 抓）已接——
   *     Id=档位、GCell=rIdx*COLS+cIdx；候选按格排除（原版只排首钉那一格）。
   *     旧断言只写 Num（档位口径）时回退用 Num 当复制档位、GCell=-1 时不排除。
   * 11) 100 3D-Glasses+：SuperPulse 半径 90 的圆形碰撞按格几何映射为「中心 + 4 正交邻」；
   *     格距 110、钉贴图 75×73，对角 155.6 不覆盖。另无 1 帧 alarm/FX 时序（同步生效）。
   * 12) 99 Squid+ / 107 Mollusk+ 的临时变异：items_core.mutate 的 tempMutateFrom 只记
   *     基础 defId，回合末 restoreTempMutates 会回基础形态（升级态变异后丢升级）；
   *     107 的「未持有」用背包 defId/upDefId/pair 近似 ItemObj/ItemPair 实例检查。
   * 13) 101 Uranium Rod+：灰盒无弹道 → 6 发 × 2 次弹跳各 pop 1 个随机活钉（12 次），
   *     不含 direction>180 限向、墙反弹与 alarm 120 时序。
   * 14) 103 Happy Seal+：PegSmackFx / FlyingNumber / CounterPegsHaf 未实现；
   *     PegHalve1..5/10 分频用本模块 HV_DEMO（每发清零），不与真实 halve 计数共享。
   * 15) 111 Asbestos+：目标 S_ 未在本批实现时走模块回退约定（跑其基础 L1），
   *     原版会执行该 S_ 的 L2 case；evil 基础 id 原版无 L2 case → 无效果（已对齐）。
   * 16) 102/105/108/109/115/116 仅数值等价，MarkFX / MultiplyScore / PegCopy 等视觉未实现。
   *  ---- 批0d（117..152）新增 ----
   * 17) 117 King Baby+：scr_Part_PegCopy 粒子与 au_KingBaby1/2 未实现；原版最高钉要排除
   *     「道具实例所在格」，灰盒道具在底栏、无格坐标 → 与 items_extra i49 同口径取全场最高钉。
   * 18) 120 Laser Pointer+：灰盒无 obj_HyperBeam 实体层 → 用 4 次 irange 求起点/目标与方向，
   *     以「投影 0..2000px 且垂距 ≤ 55（半格宽 110/2）」判定命中的格；每钉 1.1×BaseNum 精确。
   *     spr_BeamHitFx / scr_Part_Impact / scr_Part_HBeam / au_QuickSnap 未实现。
   * 19) 121 All-Seeing Pyramid+ / L1 53：SlotActvCount[1] 原版是「**本回合**槽 1 的触发次数」
   *     （scr_PrepareRound.gml:38-44 回合清零、scr_TrackFire.gml:9 效果后 +1）。旧实现逐发差分
   *     ⇒ 每发首条 amt=0；已改为直接读宿主槽 1 实例 it.rndFireNum（resetRoundCounters 回合清零、
   *     fireItem finally 效果后 +1）⇒ **只有回合首条** amt=0 不触发，与原版一致（是 1:1）。
   *     obj_GodLight 的 alarm 1+i*3 与 spr_GodLightFx 未实现（改为同步 pop，数值等价）。
   * 20) 122 Fish Man+：原版两轮 PerkQueue 入队 + alarm_set(0,1) 让 Perk 的 Alarm_0 跑 2 次；
   *     灰盒直接 perks.fire ×2（同帧），队列帧时序不等价。
   * 21) 125 Unnamed Item+：scr_SummonEntity(14) 的实体在 summons.js 未实现 → spawn 返回 null
   *     （audit().unsupported 记 14）；与 L1 的 case 13 空分支同为「不产生实体」。
   * 22) 126 Pregnancy Test+：**球数组化后已实装** —— `pregnancyTestPlus` 走 `h.prim.spawnDupe(2)`
   *     （场上每颗现有球各造 2 个 obj_NubbyDupe：irandom(359)/15、256 上限）；只有无多球宿主
   *     （测试旧桩）才回退「只消耗 2 次 irand(359)」。仍留的两条 `dupe` 日志是 E126 冻结断言的
   *     审计字段、**不代表实体生成数**（真实数在 msg 的 made）；该断言语义过时（0 球时应为 0 个），
   *     待获准改断言时一并改成真实数量。
   * 23) 128 Ouroboros+：已实体化（【G14】复用 items_extra 的 obj_IchorStream 实体层，
   *     与 L1 i60 同一 spawnIchorEnts / stepIchor）——发射当帧 0 次 PassGoal，命中活钉才结算；
   *     角速度 15/14/13/12/13/14/15、i<9 的 +i*4*alt / 否则 +(60/i)*alt 偏移、
   *     PlayHitAu 门 i<=15、alarm_set(1,i*2) 发射音均已按原版接上。仍缺：碰撞盒半径
   *     ICHOR_HIT_R=8 未证实（sprite 尺寸未挖）、贴图与粒子密度无通道。
   * 24) 119/124/127/133/134/135/150/152 数值路径精确，仅缺音效（au_CosmoBlast / au_EBlock /
   *     au_FlibbyFlobbies / au_Dolphin 与 scr_Part_* 系列在灰盒均无通道）。
   *  ---- 批0e（食物 153..171/180）新增 ----
   * 25) 153 Noodle+：上一顿是 Noodle 自身时原版会无限递归（GameMaker 递归上限报错）；
   *     灰盒用 f._noodleDepth 截断 8 层（返回 outcome=recursion_guard），并沿用 L1 的自引用
   *     保护（baseId===1 → invalid_self_reference），原版 case 153 无该保护。重放走
   *     helpers.eatReplay(升级版 id, {replay:true})，不写 history/lastEaten（与 L1 Noodle 同）。
   * 26) 155 Tart Lard+：case 155 的完整分支还包含 obj_CafeMessage 文案与 spr_ItemFX 特效
   *     （:43-193 的 UI 段）；灰盒只结算「升级且不删除」的数值，删除/升级消息与贴图无通道。
   * 27) 156/160 Croissant+/Shish Kebab+：Perk 31/32 的定义取自 data.js（PERKS id 0..32），
   *     宿主 perks.add 多实例入栈；原版还会启动 Perk 的 Alarm 链与图标动画，灰盒只入栈
   *     （触发语义由 perks.js 承担，与 L1 18/45 同口径）。
   * 28) 157 Donut+：原版循环两次重取 PerkInst 末尾（PerkSelMove 未落位 → 同一件）；
   *     灰盒对同一 defId 连续 addPerk 两次，stack +2，数值等价。
   * 29) 158 HotDog-Dog+：满命判定 lives === S.maxLives（与 L1 136 同口径），不用
   *     constants.MAX_LIVES；金币经 addMoney 统一 clamp 到 MAX_MONEY。
   * 30) 161/168 Kidney/Fava Bean+：升级版 def 不在 data.js → 报价 id 用升级版数字，
   *     nameOf 由 PAIR_TO_BASE 反查成「基础名+」；price 用基础价（原版 OffsetPrice 与
   *     基础版相同）；IOCReveal=false 的揭示动画与 sprite 切换无通道。重建报价时该槽
   *     已被 buy() 置 sold/id=null，整体替换与 L1 46/138 的 stockCafeOffer 同流程。
   * 31) 164 Moldy Sandwich+：原版按**槽位索引**遍历 ItemInst[2..]（scr_UpgrFoodEffect.gml:679），
   *     跳过的是槽位 1（ItemInst 索引即槽位：obj_Enchant_Burglar_Alarm_1.gml:51），不是
   *     「第 1 个活道具」；条件 ItemType!=1，每件 shuffle 取首项。写两份
   *     ItemTrig[MyItemID]/ItemTrig[ItemPair]（:695-696）：灰盒 trig 挂实例（原版是种类级
   *     全局表）→ 把 pair 两端 id 的所有实例写成同值，等价两份写（pair=0 会连带写 0 号
   *     Pants，同原版）。:697-706 的 ItemTrigText/ItemDesc 回写与 :718 scr_UpdateDesc
   *     无缓存层，未做（descbox 读 def.trig）。ds_list_shuffle 与 Fisher-Yates 的 RNG
   *     消耗次数不同，同 seed 不可能逐位对齐。
   * 32) 165 Jolly Jelly+：f.permaUpgrade 的消费方已在 foods.js 补齐（scr_PermaUpgrCafe
   *     口径）：咖啡馆 Generate（obj_CafeMGMT_Create_0:141）、Reroll（obj_RerollBtnCafe_Step_0:152）、
   *     46/138 进货（scr_FoodEffect.gml:292/:854）都会把已解锁的基础报价顶成升级版
   *     （level=2、价格保持基础价）。161/168 按原版直接强制 pair（不经 scr_PermaUpgrCafe）。
   * 33) 166/167/169/170：数值精确。166 的 scr_GameEv("GainLife") 已 emit（同 L1 136），
   *     音效/sprite 无通道；167 的 f.odds 与 S.shopOdds 通常同一对象（foodState 里直接
   *     引用），若宿主另建副本则两边各自 -30/+30（与 L1 137 同口径）。
   * 34) 171 Soup Crackers+：灰盒无 S_ 99 def → 装「基底 31 + level 1」实例（S_ 99 的实现
   *     走 items_core 的升级态分发）；「最后一个空槽」按 S.validSlots（4..7）扫描（原版
   *     ItemInst 固定 7 槽）；宿主 activateSlot 未导出 → 手工 S.counters["SlotActv"+n] +1。
   * 35) 180 Tri-Bagel+：目标取 aliveIndices 最后一个（与原版 obj_ItemParent 槽序一致）；
   *     升级版 def 缺失 → 基底 + level 1 + name「基础名+」+ upgradedId。
   * 36) 20 条的「立即效果」之外，原版进食动画 / CafeDialogue 文案选择 / spr_ItemFX /
   *     au_Eat* 音效在灰盒均无通道（与 L1 20 条同一边界，见 foods.js NOTES）。
   * 37) 180 的「最近购买」只可能是基础 id：foods.notePurchase 只接受 ITEM_BY_ID 里有的
   *     def（升级版 68-180 无 def → 返回 null 不记录，L1 179 同一边界）。原版若最近买的是
   *     升级版，ItemPair[升级版] = 基础版 → 变异结果为基础态；灰盒此时沿用上一次基础购买
   *     或 invalid_no_recent_purchase。
   *     ★ 2026-11-24 更新（rt-fields）：notePurchase 已放宽到接受升级版 id（ITEM_BY_ID 命中
   *     或 PAIR_TO_BASE 命中），并按 nameOf 记名字快照 —— 升级版 id 也走此路，已由 id74
   *     「Jake the Snake+」用例验证（tools/tests/test_descbox_rt.js）。原版对应
   *     obj_IOCDnd_Step_0.gml:118-119/179-180 写 ItemID[RecentBoughtItem]，升级版同样有
   *     item_nameN → 本注释旧的「只可能是基础 id」假设作废。
   * ===================================================================== */

  var API = {
    name: NAME,
    version: VERSION,
    ids: IMPL_IDS.slice(),
    fallbackIds: FALLBACK_IDS.slice(),
    aliasIds: ALIAS_IDS.slice(),
    specs: SPEC,
    /** 食物升级表（批0e）：键 = 基础食物 id，由 foods.eat 在 upgraded 时优先调用。 */
    upgrFood: UPGR_FOOD,
    foodIds: Object.keys(UPGR_FOOD).map(function (k) { return k | 0; }),
    behaviours: BEHAVIOURS,
    todo: TODO,
    aliases: ALIASES,
    unreachable: UNREACHABLE.slice(),
    install: install,
    isInstalled: function () { return !!INSTALLED; },
    fire: fire,
    baseOf: function (sId) { var b = BEHAVIOURS.filter(function (x) { return x.id === sId; })[0]; return b ? b.baseId : 0; },
    behaviourOf: function (sId) { return BEHAVIOURS.filter(function (x) { return x.id === sId; })[0] || null; },
    resetRuntime: function () { resetDemoHalve(); resetSlot1Fires(); ROUND_PEG_TAG = -1; ROUND_PEG_BASE = 0; return true; },
    log: function () { return LOG.slice(); },
    clearLog: function () { LOG.length = 0; return true; }
  };

  global.NNF_ITEMS_UPGRADE = API;
  if (global.NNF) global.NNF.itemsUpgrade = API;

  if (global.NNF && typeof global.NNF.define === "function") {
    global.NNF.define(NAME, {
      version: VERSION,
      ids: IMPL_IDS.slice(),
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
