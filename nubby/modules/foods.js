/* =============================================================================
 * NNF 食物模块（P1.5）· webgray/nubby/modules/foods.js
 * 版本：1.0.0 · 负责人：food-engineer · 日期：2026-11-23
 * 依赖：data.js（window.NNF_DATA）、modules/_framework.js（NNF.define）
 *
 * 写作用域：只写本文件与 tools/tests/test_foods.js；不改 index.html / data.js /
 *           其它模块 / 设计文档。
 *
 * 事实来源（逐行对照反编译）：
 *   - docs/reference/datawin/all_scripts/gml_GlobalScript_scr_FoodEffect.gml（20 食物）
 *   - docs/reference/datawin/all_scripts/gml_Object_obj_CafeMGMT_Create_0.gml（3 报价）
 *   - docs/reference/datawin/all_scripts/gml_Object_obj_RerollBtnCafe_Step_0.gml（reroll）
 *   - docs/reference/datawin/all_scripts/gml_Object_obj_CafeMouth_Step_0.gml（购买）
 *   - docs/reference/datawin/all_scripts/gml_Object_obj_CafeDoorSlider_Destroy_0.gml
 *     （Pickle Rat 离店结算）
 *   - docs/design/16-数据事实并入裁定.md（D16-3 / R1 / R4 / R5 / §3.2 / §4.3 / §8.5）
 *   - docs/reference/nubby-p1-facts.md §4（20 食物表）
 *
 * 重要裁定（doc16）：
 *   - 咖啡馆是「商店内门」（obj_GoToCafeBtn），不是 TIMELINE 6；TIMELINE 6 是
 *     ClawMachine 空轮，本模块不实现 ClawMachine。
 *   - 报价 3 个（不是 4 个）；reroll 消耗咖啡馆自己的 rerolls（初始 1）。
 *   - i38 Dave = tier1 / pool3 / price0；i38 与 i7 是 P1.5 新增/重写。
 *   - i81 / i147 静态 pool0；CH5 才把 i147 set3。
 *   - CN 盒抽到 7：先 StrawberryEaten+1，再 FoodEffect(7) 内部 +1 → 一次 +2。
 *
 * 批0e（2026-11-24）：食物升级 153-171/180 已接线 —— eat() 在 ctx.upgraded 为真时先查
 *   NNF.itemsUpgrade.UPGR_FOOD[baseId]（键 = 基础食物 id），命中即调用并 return；
 *   未命中（items_upgrade 未加载/该条未实现）才回退基础 EFFECTS[base]。
 *   EFFECTS 表与 PAIR_TO_BASE 均未改动（只加了 eat() 里的分派与 buildUpgrCtx）。
 *
 * 已知边界（未证实 / 依赖其它模块，见文件末尾 NOTES）：
 *   - 食物升级版效果由 items_upgrade.js 的 UPGR_FOOD 提供（批0e）；未加载该模块时
 *     吃升级版回退基础效果并打 flag=deviation="upgraded_food_effect_not_in_p15"。
 *   - Avocado 的 ComnOdds/RareOdds、Starfruit 的 JumbleCharges、Pickle Rat 的
 *     helper 在 P1.0 宿主中无消费方；本模块把值落在 S.mods.foods 供 P1.6/P2 接。
 *   - Tri-Bagel 依赖「最近购买」记录；宿主 buy() 无钩子，需要主控调用
 *     NNF.foods.notePurchase(id)，或后续给宿主补写点。
 * ========================================================================== */
(function (NNF) {
  "use strict";
  if (!NNF) {
    console.error("[nnf] core missing");
    return;
  }

  const MOD = "foods";
  const VERSION = "1.1.0";
  const DATA_VERSION = 1;

  // 20 个食物（顺序与 data.js FOODS 一致；id 与 facts §4 / precise 表一致）
  const FOOD_IDS = [7, 38, 1, 13, 18, 19, 36, 45, 46, 50, 61, 81, 129, 136, 137, 138, 146, 147, 148, 179];

  // 升级版 id（facts §2.3 升级规则：食物另成段 1→153、7→154 … 179→180）。
  // data.js 的 pair 字段对部分条目缺失（如 i7/i36 的 pair 为 null），这里按反编译
  // 规则补全，避免 Jolly Jelly / Tart Lard 依赖残缺数据。
  const FOOD_PAIR = {
    1: 153, 7: 154, 13: 155, 18: 156, 19: 157, 36: 158, 38: 159, 45: 160,
    46: 161, 50: 162, 61: 163, 81: 164, 129: 165, 136: 166, 137: 167,
    138: 168, 146: 169, 147: 170, 148: 171, 179: 180
  };

  // 咖啡馆赔率默认值（obj_LvlMGMT：ComnOdds=950 / RareOdds=50 / UltraRareOdds=2）
  const DEFAULT_ODDS = { comn: 950, rare: 50, ultra: 2 };

  // Moldy Sandwich 的 37 项道具触发词池（scr_FoodEffect.gml:625-663，逐项抄录；
  // 其中 2Popped 出现 3 次，保持原版权重）
  const ITEM_TRIGGER_POOL = [
    "PegFullPop", "HighestPop", "HalfSecond", "1Second", "1andHalfSecond",
    "2Second", "3Second", "4Second", "FirstPop", "NubbyDies",
    "NubbyBounce5", "NubbyBounce10", "HitWall2", "HitWall3", "HitWall5",
    "2Popped", "5Popped", "10Popped", "15Popped", "20Popped", "30Popped",
    "2Popped", "2Popped", "PegHalve2", "PegHalve3", "PegHalve4", "PegHalve5",
    "PegHalve10", "PegDouble2", "PegDouble3", "PegDouble5", "S1Trigger3",
    "S1Trigger10", "S3Trigger5", "S4Trigger2", "S6Trigger4"
  ];

  let H = null;                 // NNF_HOST
  let D = null;                 // NNF_DATA
  let api = null;               // NNF.foods 门面
  let installed = false;
  const ITEM_BY_ID = {};
  const PERK_BY_ID = {};
  const PAIR_TO_BASE = {};      // 升级食物 id → 基础食物 id（153..180 → 1..179）
  const BASE_PAIR = {};         // 基础食物 id → 升级食物 id
  const EFFECTS = {};           // foodId → function(ctx) -> outcome
  const CUSTOM = {};            // api.foods.define 覆盖（doc13 兼容，未用）

  /* ------------------------------------------------------------------ 小工具 */
  function st() { return H.state; }
  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function int(v, d) { return (typeof v === "number" && isFinite(v)) ? (v | 0) : d; }
  function ri(n) { return Math.floor(H.rng.next() * n); }
  function irange(a, b) { return a + Math.floor(H.rng.next() * (b - a + 1)); }
  // scr_UpdateSeed()：global.GameSeed += 1; random_set_seed(global.GameSeed)
  function advanceSeed() { H.rng.set((H.rng.seed() + 1) >>> 0); }
  function priceOf(id) { const it = ITEM_BY_ID[id]; return it ? H.items.priceOf(it) : 0; }
  function nameOf(id) {
    if (PAIR_TO_BASE[id] != null) {
      for (const k in BASE_PAIR) { if (BASE_PAIR[k] === id) return (ITEM_BY_ID[k] ? ITEM_BY_ID[k].name : "food") + "+"; }
    }
    return ITEM_BY_ID[id] ? ITEM_BY_ID[id].name : ("food #" + id);
  }
  function tierOf(id) { const it = ITEM_BY_ID[id]; return it ? it.tier : -1; }
  function maxMoney() { return H.constants && H.constants.MAX_MONEY != null ? H.constants.MAX_MONEY : 99; }
  function maxLivesCap() { return H.constants && H.constants.MAX_LIVES_CAP != null ? H.constants.MAX_LIVES_CAP : 10; }

  function freshState() {
    return {
      v: 1,
      lastEaten: null,
      lastEatenName: "",
      lastDispId: null,
      lastDispName: "",
      eaten: [],
      cafe: { offers: [], rerolls: 1, open: false, shopCycle: -1, recentBoughtSlot: -1 },
      pickleRatCharges: 0,
      jumbleCharges: 0,
      odds: { comn: DEFAULT_ODDS.comn, rare: DEFAULT_ODDS.rare, ultra: DEFAULT_ODDS.ultra },
      recentBoughtItem: null,
      // obj_ItemMGMT.Create:14  RecentBoughtItemName = scr_Text("tribagel_no_item")（EN "none"）
      //   ⇒ 灰盒 null = 「本局尚未购买」，渲染侧画 ?（不编造）。
      recentBoughtItemName: null,
      history: []
    };
  }
  function foodState() {
    const s = st();
    if (!s.mods) s.mods = {};
    if (!s.mods.foods || s.mods.foods.v !== 1) s.mods.foods = freshState();
    // 赔率单一源：宿主 S.shopOdds（普通店与咖啡馆共用）
    if (s.shopOdds) s.mods.foods.odds = s.shopOdds;
    return s.mods.foods;
  }
  function reset() {
    const s = st();
    const f = foodState();
    const n = freshState();
    for (const k in f) { if (Object.prototype.hasOwnProperty.call(f, k)) delete f[k]; }
    for (const k in n) { if (Object.prototype.hasOwnProperty.call(n, k)) f[k] = n[k]; }
    if (s.shopOdds) {
      s.shopOdds.comn = DEFAULT_ODDS.comn;
      s.shopOdds.rare = DEFAULT_ODDS.rare;
      s.shopOdds.ultra = DEFAULT_ODDS.ultra;
      f.odds = s.shopOdds;
    }
    return f;
  }

  /* ------------------------------------------------------------ 库存 / Perk */
  function items() { return st().items || (st().items = []); }
  /** 活道具的数组下标（按槽序）。S.items 是稀疏数组，不能假设下标连续。 */
  function aliveIndices() {
    const a = items(), out = [];
    for (let i = 0; i < a.length; i++) if (a[i]) out.push(i);
    return out;
  }
  function evil(it) {
    if (!it) return false;
    if (it.augment === "evil") return true;
    return !!(it.def && it.def.augment === "evil");
  }
  function itemDef(inst) { return (inst && inst.def) || ITEM_BY_ID[inst && inst.defId] || null; }
  function removeItemAt(i) {
    const a = items();
    if (i < 0 || i >= a.length) return null;
    const out = a.splice(i, 1)[0];
    for (let j = 0; j < a.length; j++) a[j].slot = j;
    return out;
  }
  // scr_MutateItem(0, id)：同槽生成新道具实例（新 id / 触发器 / 计数器归零）
  function mutateItemAt(i, newId, level) {
    const def = ITEM_BY_ID[newId];
    const a = items();
    if (!def || i < 0 || i >= a.length) return null;
    const inst = {
      defId: def.id, slot: i, level: int(level, 0), augment: 0,
      trig: def.trig || "", disabled: false, counters: {}, charges: 0,
      rndFireNum: 0, failCount: 0, name: def.name, def: def
    };
    a[i] = inst;
    return inst;
  }
  function upgradeItemAt(i) {
    const a = items();
    if (!a[i]) return false;
    const def = itemDef(a[i]);
    if (!def) return false;
    const pair = BASE_PAIR[def.id] != null ? BASE_PAIR[def.id] : def.pair;
    if (pair == null) return false;
    if (ITEM_BY_ID[pair]) return !!mutateItemAt(i, pair, 1);
    // P1 的 data.js 只收基础道具：升级版 def 缺失时原地克隆为 level=1，
    // 保留原 defId（后续触发仍走基础道具实现，记为已知降级）。
    const cur = a[i];
    if (int(cur.level, 0) === 1) return false;
    cur.level = 1;
    cur.upgradedId = pair;
    cur.name = def.name + "+";
    return true;
  }
  /** 在指定槽装「升级版」实例（批0e）。data.js 没有 68-180 的升级版 def，
   *  统一用「基底 defId + level 1 + upgradedId」表示；宿主 activateSlot 未导出，
   *  这里按 index.html:854-857 的口径手工累加 S.counters["SlotActv"+n]。 */
  function installUpgradedAt(slot, baseId) {
    const def = ITEM_BY_ID[baseId];
    const a = items();
    if (!def || slot == null || slot < 0) return null;
    const pair = BASE_PAIR[baseId] != null ? BASE_PAIR[baseId] : def.pair;
    const inst = {
      defId: def.id, slot: slot, level: 1, augment: 0, trig: def.trig || "",
      disabled: false, counters: {}, charges: 0, rndFireNum: 0, failCount: 0,
      name: def.name + "+", def: def, upgradedId: pair
    };
    a[slot] = inst;
    if (H.counters) {
      const k = "SlotActv" + Math.max(1, Math.min(7, slot + 1));
      H.counters[k] = int(H.counters[k], 0) + 1;
    }
    return inst;
  }
  function addPerk(perkId) {
    const def = PERK_BY_ID[perkId];
    if (!def) return null;
    return H.perks.add(def);
  }
  function lastPerkId() {
    const ps = st().perks;
    return (ps && ps.length) ? ps[ps.length - 1].defId : null;
  }

  /* --------------------------------------------------------------- 钱 / 命 */
  function addMoney(n) {
    const s = st();
    s.money = clamp((s.money || 0) + n, 0, maxMoney());
    return s.money;
  }
  function loseAllMoney() { st().money = 0; return 0; }
  function doubleMoney() { st().money = Math.min(maxMoney(), (st().money || 0) * 2); return st().money; }
  /** scr_GameEv("GainLife") + scr_EditLives(1,0,0,1)：+1 命并受 MaxLives/CAP 双重上限
   *  （与 L1 136 同式，但批0e 的 166 是无条件加命）。 */
  function addLife() {
    const s = st();
    try { H.bus.emit("GainLife"); } catch (e) { /* gameEv 不应抛，防御 */ }
    const cap = Math.min(s.maxLives != null ? s.maxLives : maxLivesCap(), maxLivesCap());
    s.lives = Math.min(cap, int(s.lives, 0) + 1);
    return s.lives;
  }

  /* ------------------------------------------------------------- 咖啡馆数据 */
  function cafePool() {
    return D.ITEMS.filter(function (it) { return it.inItemPool === 3; });
  }
  function makeOffer(slot, id) {
    const it = ITEM_BY_ID[id];
    return {
      slot: slot, id: id, price: priceOf(id), tier: it ? it.tier : -1,
      level: 1, sold: false
    };
  }
  /** 升级版报价（批0e 的 161/168 重建档位用）：id = 升级版、price = 基础价、
   *  level = 2（原版 ItemLevel 数组语义）、baseId 供 nameOf/描述反查。 */
  function makeUpOffer(slot, baseId) {
    const it = ITEM_BY_ID[baseId];
    const pair = BASE_PAIR[baseId] != null ? BASE_PAIR[baseId] : (it && it.pair);
    return {
      slot: slot, id: pair != null ? pair : baseId, baseId: baseId,
      price: priceOf(baseId), tier: it ? it.tier : -1, level: 2, sold: false
    };
  }
  /** scr_PermaUpgrCafe(id)（gml_GlobalScript_scr_PermaUpgrCafe.gml:1-20）：
   *    if (ItemLevel[arg0] == 1) { if (PermaUpgrade[arg0] == 1) return ItemPair[arg0]; return arg0; }
   *    return arg0;
   *  灰盒的 ItemLevel 只有报价上的 level（1=基础、2=升级版）；这里只处理基础 id。
   *  PermaUpgrade 由 165 Jolly Jelly+ 写入基础 id（items_upgrade.upgrJollyJellyFood，
   *  写入时懒初始化 f.permaUpgrade；未写入时表不存在，本函数按「无解锁」处理）。
   *  原版消费点 4 处：咖啡馆 Generate(3 报价) / 咖啡馆 Reroll / 46 Kidney Bean 进货
   *  / 138 Fava Bean 进货 —— 对应 generateOffers() 与 stockCafeOffer(tier)。 */
  function permaUpgrCafeId(id) {
    const f = foodState(), pu = f.permaUpgrade;
    if (!pu || pu[id] !== 1) return id;
    const it = ITEM_BY_ID[id];
    const pair = BASE_PAIR[id] != null ? BASE_PAIR[id] : (it && it.pair);
    return pair != null ? pair : id;
  }
  /** 生成一张咖啡馆报价：被 PermaUpgrade 顶成升级版时用 makeUpOffer（level=2、price=基础价）。 */
  function makeCafeOffer(slot, baseId) {
    return permaUpgrCafeId(baseId) === baseId ? makeOffer(slot, baseId) : makeUpOffer(slot, baseId);
  }
  // obj_CafeMGMT_Create_0：3 次报价，tier 分池 + 千分赔率 + Rare/Ultra 空池回退 Common。
  // 原版 do-while 直到 InItemPool==3；池内元素天然满足，故取一次即可。
  function generateOffers() {
    advanceSeed();
    const groups = { 0: [], 1: [], 2: [] };
    for (const it of cafePool()) {
      if (it.tier === 0 || it.tier === 1 || it.tier === 2) groups[it.tier].push(it);
    }
    const f = foodState();
    const odds = f.odds;
    const out = [];
    for (let slot = 1; slot <= 3; slot++) {
      const picker = irange(1, 1000);
      let hit;
      if (picker <= odds.comn) hit = 0; else hit = 1;
      if (picker <= odds.ultra) hit = 2;          // 极稀有优先（原版同序）
      let list = groups[hit] || groups[0];
      if (hit === 1 && !list.length) list = groups[0];
      if (hit === 2 && !list.length) list = groups[0];
      if (!list.length) {                         // N-9：空池保护（原版死循环）
        out.push({ slot: slot, id: null, price: 0, tier: -1, level: 0, sold: true, empty: true });
        continue;
      }
      const it = list[ri(list.length)];
      out.push(makeCafeOffer(slot, it.id));
    }
    f.cafe.offers = out;
    return out;
  }

  function offerView(o) {
    const affordable = o.id != null && !o.sold && st().money >= o.price;
    return {
      slot: o.slot, id: o.id, name: o.id == null ? "" : nameOf(o.id),
      price: o.price, tier: o.tier, level: o.level, sold: !!o.sold,
      affordable: affordable
    };
  }
  function cafeView() {
    const f = foodState();
    const c = f.cafe;
    return {
      open: !!c.open,
      shopCycle: c.shopCycle,
      rerolls: int(c.rerolls, 0),
      odds: { comn: f.odds.comn, rare: f.odds.rare, ultra: f.odds.ultra },
      recentBoughtSlot: c.recentBoughtSlot,
      offers: c.offers.map(offerView),
      recent: recent(),
      pickleRatCharges: int(f.pickleRatCharges, 0),
      jumbleCharges: int(f.jumbleCharges, 0),
      martRerolls: int(st().rerolls, 0)
    };
  }

  function openCafe() {
    const f = foodState();
    const c = f.cafe;
    const s = st();
    // 同一家商店内往返保留报价（obj_StoreCafeIOC 语义）；换商店才重抽。
    if (c.shopCycle !== s.shopsHit || !c.offers.length) generateOffers();
    c.open = true;
    c.shopCycle = s.shopsHit;
    c.recentBoughtSlot = -1;
    return cafeView();
  }

  function closeCafe() {
    const f = foodState();
    const c = f.cafe;
    if (!c.open) return { ok: false, reason: "CAFE_CLOSED" };
    // obj_CafeDoorSlider_Destroy_0：离店时每层 PickleRatCharges → 普通店 reroll +1
    const n = int(f.pickleRatCharges, 0);
    if (n > 0) {
      st().rerolls = int(st().rerolls, 0) + n;
      f.pickleRatCharges = 0;
    }
    c.open = false;
    return { ok: true, martRerollsGained: n, martRerolls: int(st().rerolls, 0) };
  }

  function rerollCafe() {
    const f = foodState();
    const c = f.cafe;
    if (!c.open) return { ok: false, reason: "CAFE_CLOSED" };
    if (int(c.rerolls, 0) <= 0) return { ok: false, reason: "NO_REROLLS" };
    c.rerolls = int(c.rerolls, 0) - 1;
    generateOffers();
    return { ok: true, rerolls: c.rerolls, offers: cafeView().offers };
  }

  function buy(slot) {
    const f = foodState();
    const c = f.cafe;
    if (!c.open) return { ok: false, reason: "CAFE_CLOSED" };
    let offer = null;
    for (const o of c.offers) { if (o.slot === slot) { offer = o; break; } }
    if (!offer || offer.sold || offer.id == null) return { ok: false, reason: "OFFER_SOLD" };
    if (st().money < offer.price) return { ok: false, reason: "NOT_ENOUGH_MONEY", price: offer.price, money: st().money };
    const id = offer.id;
    const price = offer.price;
    st().money -= price;
    offer.sold = true;
    offer.id = null;
    offer.price = 0;
    c.recentBoughtSlot = slot;             // obj_CafeMouth:55 在效果前写入
    const effect = eat(id, { source: "cafe", slot: slot, paid: price });
    return { ok: true, id: id, price: price, slot: slot, effect: effect };
  }

  // 咖啡馆「进货」：Kidney Bean(46) / Fava Bean(138)。
  // 原版按 RecentlyBoughtSlot 重建对应报价；scr_PermaUpgrCafe 对食物恒等（PermaUpgrade=0）。
  function stockCafeOffer(tier) {
    advanceSeed();
    const pool = D.ITEMS.filter(function (it) { return it.inItemPool === 3 && it.tier === tier; });
    if (!pool.length) return { ok: false, outcome: "cafe_pool_empty", tier: tier };
    const pick = pool[ri(pool.length)];
    const f = foodState();
    const slot = int(f.cafe.recentBoughtSlot, -1);
    if (slot < 1 || slot > 3) return { ok: false, outcome: "invalid_no_recent_slot", stored: pick.id, tier: tier };
    f.cafe.offers = f.cafe.offers.filter(function (o) { return o.slot !== slot; });
    const offer = makeCafeOffer(slot, pick.id);
    f.cafe.offers.push(offer);
    f.cafe.offers.sort(function (a, b) { return a.slot - b.slot; });
    return { outcome: "offer_stocked", tier: tier, slot: slot, id: offer.id, stored: pick.id, level: offer.level };
  }

  /* --------------------------------------------------------------- 20 效果 */
  // 所有函数只结算「立即效果」；RecentEatenFood / 事件派发在 eat() 统一处理。
  EFFECTS[7] = function () {                       // Strawberry
    H.counters.StrawberryEaten += 1;
    const n = clamp(H.counters.StrawberryEaten, 0, 7);
    addMoney(n);
    return { outcome: "strawberry_coins", coins: n, counter: H.counters.StrawberryEaten };
  };

  EFFECTS[38] = function () {                      // Dave
    advanceSeed();                                 // scr_UpdateSeed() 先于 choose
    if (H.rng.next() < 0.5) {                      // choose(0,1)：0 → Money=0
      loseAllMoney();
      return { outcome: "money_zeroed" };
    }
    doubleMoney();                                 // 1 → GhostCoinBig：金币 ×2
    return { outcome: "money_doubled", money: st().money };
  };

  EFFECTS[1] = function () {                       // Noodle
    const f = foodState();
    if (f.lastEaten == null) return { ok: false, outcome: "invalid_nothing_eaten" };
    // 原版按 ItemLevel[RecentEatenFood] 分支：1 → 原 id；2 → ItemPair（基础版）。
    // 两条路径都等价于「重放上一顿的基础效果」，见 facts §4。
    const base = PAIR_TO_BASE[f.lastEaten] || f.lastEaten;
    if (base === 1) return { ok: false, outcome: "invalid_self_reference" };
    const inner = runEffect(base, { replay: true });
    return { outcome: "noodle_replay", replayed: base, inner: inner };
  };

  EFFECTS[13] = function () {                      // Tart Lard
    const a = items();
    if (!a.length) return { ok: false, outcome: "invalid_no_items" };
    if (a.length === 1) {                          // 单件：先升级事件，再消失（净：删除）
      if (evil(a[0])) return { ok: false, outcome: "invalid_evil_item" };
      upgradeItemAt(0);
      removeItemAt(0);
      return { outcome: "single_item_consumed", removed: true, upgraded: true };
    }
    const left = a[0];
    const right = a[a.length - 1];
    let removed = false;
    let upgraded = false;
    let rightAlreadyUpgraded = false;
    if (!evil(left)) { removeItemAt(0); removed = true; }
    const riNow = items().indexOf(right);
    if (riNow >= 0 && !evil(right)) {
      if (int(right.level, 0) === 0) upgraded = !!upgradeItemAt(riNow);
      else rightAlreadyUpgraded = true;
    }
    return {
      outcome: rightAlreadyUpgraded ? "removed_left_right_already_upgraded" : "tart_lard",
      removed: removed, upgraded: upgraded, rightAlreadyUpgraded: rightAlreadyUpgraded
    };
  };

  EFFECTS[18] = function () {                      // Croissant → Perk 30
    const inst = addPerk(30);
    return inst ? { outcome: "perk_added", perk: 30, stacks: H.perks.stack(30) }
      : { ok: false, outcome: "perk_missing" };
  };

  EFFECTS[19] = function () {                      // Donut：复制最近获得的 Perk
    const pid = lastPerkId();
    if (pid == null) return { ok: false, outcome: "invalid_no_perk" };
    const inst = addPerk(pid);
    return inst ? { outcome: "perk_copied", perk: pid, stacks: H.perks.stack(pid) }
      : { ok: false, outcome: "perk_missing" };
  };

  EFFECTS[36] = function () {                      // HotDog-Dog：按当前命给钱
    const n = Math.max(0, int(st().lives, 0));
    addMoney(n);
    return { outcome: "coins_per_life", coins: n, lives: st().lives };
  };

  EFFECTS[45] = function () {                      // Shish Kebab → Perk 2
    const inst = addPerk(2);
    return inst ? { outcome: "perk_added", perk: 2, stacks: H.perks.stack(2) }
      : { ok: false, outcome: "perk_missing" };
  };

  EFFECTS[46] = function () { return stockCafeOffer(1); };   // Kidney Bean
  EFFECTS[138] = function () { return stockCafeOffer(2); };  // Fava Bean

  EFFECTS[50] = function () {                      // Pickle Rat：累积离店 reroll
    const f = foodState();
    f.pickleRatCharges = int(f.pickleRatCharges, 0) + 1;
    return { outcome: "pickle_rat_charge", charges: f.pickleRatCharges };
  };

  EFFECTS[61] = function () {                      // Lentil：随机替换全部非 evil 道具
    advanceSeed();
    const a = items();
    if (a.length <= 1) return { ok: false, outcome: "invalid_one_or_fewer" };
    const pool = D.ITEMS.filter(function (it) {
      return it.inItemPool === 1 || it.inItemPool === 2 || it.inItemPool === 4;
    });
    if (!pool.length) return { ok: false, outcome: "empty_item_pool" };
    let changed = 0;
    for (let i = 0; i < a.length; i++) {
      const inst = a[i];
      if (!inst || evil(inst)) continue;
      const cur = inst.defId;
      let nid = cur;
      for (let t = 0; t < 64; t++) {
        nid = pool[ri(pool.length)].id;
        if (nid !== cur) break;
      }
      if (nid === cur) continue;
      mutateItemAt(i, nid, 0);
      changed += 1;
    }
    return { outcome: "items_randomized", changed: changed };
  };

  EFFECTS[81] = function () {                      // Moldy Sandwich：随机化道具触发器
    const a = items();
    let changed = 0;
    for (const inst of a) {
      if (!inst) continue;
      const def = itemDef(inst);
      if (!def || def.type === 1) continue;        // 只改非食物道具（ItemType != 1）
      inst.trig = ITEM_TRIGGER_POOL[ri(ITEM_TRIGGER_POOL.length)];
      changed += 1;
    }
    return { outcome: "triggers_randomized", changed: changed };
  };

  EFFECTS[129] = function () {                     // Jolly Jelly：升级在售咖啡馆食物
    const f = foodState();
    let count = 0;
    for (const o of f.cafe.offers) {
      if (!o || o.sold || o.id == null) continue;
      if (int(o.level, 0) !== 1) continue;         // 原版 ItemLevel[OfferHeldItem] == 1
      const it = ITEM_BY_ID[o.id];
      const pair = BASE_PAIR[o.id] != null ? BASE_PAIR[o.id] : (it && it.pair);
      if (!it || pair == null) continue;
      o.id = pair;                                 // 基础 → 升级版 id（153-171）
      o.level = 2;                                 // 升级版 Level（数组语义 2）
      // 原版 IOCPrice = ItemPrice[升级版]，升级版 OffsetPrice 与基础版相同 → 价格不变
      count += 1;
    }
    return count ? { outcome: "offers_upgraded", count: count }
      : { ok: false, outcome: "invalid_no_normal_offers" };
  };

  EFFECTS[136] = function () {                     // Chip
    const s = st();
    if (s.lives < s.maxLives) {
      H.bus.emit("GainLife");                      // 原版先 GameEv 再 EditLives
      s.lives = Math.min(s.maxLives, maxLivesCap(), s.lives + 1);
      return { outcome: "life_gained", lives: s.lives };
    }
    if (s.lives === s.maxLives) {
      const f = foodState();
      f.cafe.rerolls = int(f.cafe.rerolls, 0) + 1;
      return { outcome: "cafe_reroll_gained", rerolls: f.cafe.rerolls };
    }
    return { ok: false, outcome: "no_effect_lives", lives: s.lives };
  };

  EFFECTS[137] = function () {                     // Avocado：ComnOdds -10 / RareOdds +10（普通店 + 咖啡馆）
    const f = foodState();
    const before = f.odds.comn + ":" + f.odds.rare;
    f.odds.comn = clamp(int(f.odds.comn, 0) - 10, 0, 1000);
    f.odds.rare = clamp(int(f.odds.rare, 0) + 10, 0, 1000);
    const hs = H.state && H.state.shopOdds;
    if (hs && hs !== f.odds) {                    // 已是同一对象时不重复扣减
      hs.comn = clamp(int(hs.comn, 950) - 10, 0, 1000);
      hs.rare = clamp(int(hs.rare, 50) + 10, 0, 1000);
    }
    const after = f.odds.comn + ":" + f.odds.rare;
    return { outcome: before === after ? "odds_unchanged" : "odds_shifted", comn: f.odds.comn, rare: f.odds.rare };
  };

  EFFECTS[146] = function () {                     // Starfruit：JumbleCharges +1
    const f = foodState();
    f.jumbleCharges = int(f.jumbleCharges, 0) + 1;
    return { outcome: "jumble_charge", charges: f.jumbleCharges };
  };

  EFFECTS[147] = function () {                     // Broken Chip：咖啡馆 reroll +1
    const f = foodState();
    f.cafe.rerolls = int(f.cafe.rerolls, 0) + 1;
    return { outcome: "cafe_reroll_gained", rerolls: f.cafe.rerolls };
  };

  EFFECTS[148] = function () {                     // Soup Crackers
    const a = items();
    if (!a.length) return { ok: false, outcome: "invalid_no_items" };
    if (a.length === 1) {                          // 单件：直接删除，不变乌贼
      if (evil(a[0])) return { ok: false, outcome: "invalid_evil_item" };
      removeItemAt(0);
      return { outcome: "single_item_removed", removed: true };
    }
    const left = a[0];
    const right = a[a.length - 1];
    let removed = false;
    let mutated = 0;
    if (!evil(left)) { removeItemAt(0); removed = true; }
    const riNow = items().indexOf(right);
    if (riNow >= 0 && !evil(right)) {
      const wasBase = int(right.level, 0) === 0;
      let target = wasBase ? 31 : 99;              // Mollusk / 升级 Mollusk
      let okM = false;
      if (ITEM_BY_ID[target]) okM = !!mutateItemAt(riNow, target, wasBase ? 0 : 1);
      else if (ITEM_BY_ID[31]) {                    // 升级版 def 缺失 → 基底 31 + level 1
        okM = !!mutateItemAt(riNow, 31, 1);
        target = 31;
      }
      mutated = okM ? target : 0;
    }
    return { outcome: "soup_crackers", removed: removed, mutated: mutated };
  };

  EFFECTS[179] = function () {                     // Tri-Bagel
    const f = foodState();
    if (f.recentBoughtItem == null) return { ok: false, outcome: "invalid_no_recent_purchase" };
    const a = items();
    if (!a.length) return { ok: false, outcome: "invalid_no_items" };
    const idx = a.length - 1;
    if (evil(a[idx])) return { ok: false, outcome: "invalid_evil_item" };
    if (!ITEM_BY_ID[f.recentBoughtItem]) return { ok: false, outcome: "invalid_purchase_id" };
    mutateItemAt(idx, f.recentBoughtItem, 0);
    return { outcome: "rightmost_replaced", id: f.recentBoughtItem };
  };

  /* ---------------------------------------------------------------- 执行器 */
  /** 批0e：取 items_upgrade 的食物升级实现（键 = 基础食物 id）。动态查找，
   *  兼容「foods 先加载、items_upgrade 后加载」的顺序；未加载返回 null。 */
  function upgrFoodOf(baseId) {
    const U = NNF && NNF.itemsUpgrade;
    const tbl = U && U.upgrFood;
    return (tbl && typeof tbl[baseId] === "function") ? tbl[baseId] : null;
  }

  /** 构造食物升级 ctx（只给 UPGR_FOOD 用，不对外暴露）。 */
  function buildUpgrCtx(foodId, baseId, opts) {
    opts = opts || {};
    const f = foodState();
    return {
      upgraded: true, foodId: foodId, baseId: baseId,
      source: opts.source || "eat", replay: !!opts.replay,
      h: H, st: st(), f: f, items: items(), data: D,
      constants: {
        MAX_MONEY: maxMoney(), MAX_LIVES_CAP: maxLivesCap(),
        MAX_LIVES: (H.constants && H.constants.MAX_LIVES != null) ? H.constants.MAX_LIVES : null
      },
      helpers: {
        clamp: clamp, int: int, ri: ri, priceOf: priceOf, nameOf: nameOf,
        advanceSeed: advanceSeed, maxMoney: maxMoney, maxLivesCap: maxLivesCap,
        itemDef: itemDef, evil: evil, aliveIndices: aliveIndices,
        removeItemAt: removeItemAt, mutateItemAt: mutateItemAt, upgradeItemAt: upgradeItemAt,
        installUpgradedAt: installUpgradedAt, makeUpOffer: makeUpOffer,
        addPerk: addPerk, addLife: addLife, addMoney: addMoney,
        loseAllMoney: loseAllMoney, doubleMoney: doubleMoney,
        triggerPool: function () { return ITEM_TRIGGER_POOL; },
        // Noodle+ 重放：必须走升级版 eat，才能与「吃基础食物」区分（153）
        eatReplay: function (id) { return eat(id, { replay: true, source: "noodle_plus" }); },
        ITEM_BY_ID: ITEM_BY_ID, BASE_PAIR: BASE_PAIR, PAIR_TO_BASE: PAIR_TO_BASE,
        PERK_BY_ID: PERK_BY_ID
      }
    };
  }

  /** 跑一条 UPGR_FOOD 实现；返回结构对齐 runEffect（ok/id/name）。 */
  function runUpgrEffect(fn, baseId, foodId, opts) {
    let out;
    try {
      out = fn(buildUpgrCtx(foodId, baseId, opts)) || {};
    } catch (e) {
      return { ok: false, outcome: "error", error: String(e && e.message ? e.message : e) };
    }
    if (out.ok !== false) out.ok = true;
    out.id = baseId;
    out.name = nameOf(foodId);
    out.foodId = foodId;
    return out;
  }

  function runEffect(foodId, ctx) {
    const fn = EFFECTS[foodId];
    if (!fn) return { ok: false, outcome: "no_effect" };
    let out;
    try {
      out = fn(ctx || {}) || {};
    } catch (e) {
      return { ok: false, outcome: "error", error: String(e && e.message ? e.message : e) };
    }
    if (out.ok !== false) out.ok = true;
    out.id = foodId;
    out.name = nameOf(foodId);
    return out;
  }

  function eat(foodId, opts) {
    opts = opts || {};
    const base = PAIR_TO_BASE[foodId] || foodId;
    if (FOOD_IDS.indexOf(base) < 0) return { ok: false, reason: "UNKNOWN_FOOD", id: foodId };
    const upgraded = PAIR_TO_BASE[foodId] != null;
    const f = foodState();
    // 批0e：升级食物优先交给 items_upgrade.UPGR_FOOD（键 = 基础 id）；
    //   未加载该模块或该条未实现时才回退基础 EFFECTS[base]（旧行为可复现）。
    const upgFn = upgraded ? upgrFoodOf(base) : null;
    const res = upgFn
      ? runUpgrEffect(upgFn, base, foodId, opts)
      : runEffect(base, { upgraded: upgraded, source: opts.source || "eat" });
    if (!opts.replay) {
      f.eaten.push(foodId);
      f.lastDispId = foodId;
      f.lastDispName = nameOf(foodId);
      // Noodle 只更新 Disp，不更新 RecentEatenFood（避免自我递归，scr_FoodEffect:571-585）
      if (base !== 1) {
        f.lastEaten = foodId;
        f.lastEatenName = nameOf(foodId);
      }
      f.history.push({
        id: foodId, outcome: res.outcome || "", round: st().round,
        source: opts.source || "eat", paid: opts.paid || 0
      });
      if (f.history.length > 100) f.history.shift();
      try { H.bus.emit("Eat"); } catch (e) { /* gameEv 不应抛，防御 */ }
    }
    res.upgraded = upgraded;
    if (upgraded && !upgFn) res.deviation = "upgraded_food_effect_not_in_p15";
    res.foodName = nameOf(foodId);
    return res;
  }

  // doc16 N-7：CN 盒抽到草莓时，盒脚本先 +1，再 scr_FoodEffect(7) 内部 +1 → 一次 +2。
  function eatCN(foodId) {
    if (foodId === 7) H.counters.StrawberryEaten += 1;
    return eat(foodId, { source: "cn_box" });
  }
  function addStrawberryEaten() {
    H.counters.StrawberryEaten += 1;
    return H.counters.StrawberryEaten;
  }

  function recent() {
    const f = foodState();
    if (f.lastEaten == null) return null;
    return {
      id: f.lastEaten,
      baseId: PAIR_TO_BASE[f.lastEaten] || f.lastEaten,
      name: nameOf(f.lastEaten),
      dispId: f.lastDispId,
      dispName: f.lastDispName
    };
  }

  /** 购买成交（obj_IOCDnd_Step_0.gml:118-119 与 :179-180，装入 / 合并两条分支各一次）：
   *      obj_ItemMGMT.RecentBoughtItem     = IOCId;
   *      obj_ItemMGMT.RecentBoughtItemName = obj_ItemMGMT.ItemID[RecentBoughtItem];
   *    → 原版存的是 **ItemID 里的名字字符串**（scr_Init_Item.gml:3 写入 scr_Text("item_nameN")），
   *      不是 id 数字。灰盒同步存一份名字快照，供 id 179/180 的 desc「(Currently: …)」使用。
   *    · 升级版 id（ITEMS_S）也可能被购买 —— ITEM_BY_ID 只收基础 91 条，故用 nameOf 解析：
   *      PAIR_TO_BASE 已登记升级版 → 返回「基础名 + "+"」，与原版 ItemID[pair] 一致。 */
  function notePurchase(id) {
    if (!ITEM_BY_ID[id] && PAIR_TO_BASE[id] == null) return null;
    const f = foodState();
    f.recentBoughtItem = id;
    f.recentBoughtItemName = nameOf(id);
    return id;
  }

  /* ------------------------------------------------------------ 注册 / 门面 */
  function buildMaps() {
    for (const it of D.ITEMS) ITEM_BY_ID[it.id] = it;
    for (const p of (D.PERKS || [])) PERK_BY_ID[p.id] = p;
    // 食物升级映射以反编译表为准：data.js 对 i7/i36 等条目的 pair 为 null。
    for (const id of FOOD_IDS) {
      const pair = FOOD_PAIR[id] != null ? FOOD_PAIR[id]
        : (ITEM_BY_ID[id] ? ITEM_BY_ID[id].pair : null);
      if (pair != null) {
        BASE_PAIR[id] = pair;
        PAIR_TO_BASE[pair] = id;
      }
    }
    // 非食物道具：优先 data.pair；缺省按反编译规则 0..67 → +68 补全
    //（P1 的 data.js 只收 95 条基础道具，升级版 def 不在表内，故仅登记映射）。
    for (const it of D.ITEMS) {
      if (BASE_PAIR[it.id] != null) continue;
      if (it.pair != null) {
        BASE_PAIR[it.id] = it.pair;
        if (PAIR_TO_BASE[it.pair] == null) PAIR_TO_BASE[it.pair] = it.id;
        continue;
      }
      if (it.id >= 0 && it.id <= 67) {
        BASE_PAIR[it.id] = it.id + 68;              // 反编译规则；def 是否收录由使用方判断
        if (PAIR_TO_BASE[it.id + 68] == null) PAIR_TO_BASE[it.id + 68] = it.id;
      }
    }
  }

  function foodView(id) {
    const it = ITEM_BY_ID[id];
    if (!it) return null;
    return {
      id: id, name: it.name, desc: it.desc || ("food #" + id),
      price: priceOf(id), tier: it.tier, pool: it.inItemPool,
      nameSource: "en-dump"
    };
  }

  function install(host, hook) {
    if (installed) return true;
    if (!host || !host.state) {
      console.error("[nnf:foods] host 不完整，无法安装");
      return false;
    }
    H = host;
    D = host.data || (typeof window !== "undefined" ? window.NNF_DATA : null);
    if (!D || !D.ITEMS) {
      console.error("[nnf:foods] 缺少 NNF_DATA");
      return false;
    }
    buildMaps();
    foodState();          // 初始化 S.mods.foods

    api = {
      version: VERSION,
      ids: FOOD_IDS.slice(),
      define: function (id, spec) {
        if (!spec || FOOD_IDS.indexOf(id) < 0) return false;
        CUSTOM[id] = spec;
        if (typeof spec.onEat === "function") {
          EFFECTS[id] = function (ctx) { return spec.onEat(ctx) || { outcome: "custom" }; };
        }
        return true;
      },
      list: function () { return FOOD_IDS.map(foodView); },
      food: foodView,
      openCafe: openCafe,
      closeCafe: closeCafe,
      reroll: rerollCafe,
      buy: buy,
      offers: function () { return cafeView().offers; },
      cafe: cafeView,
      view: cafeView,
      eat: eat,
      eatCN: eatCN,
      addStrawberryEaten: addStrawberryEaten,
      recent: recent,
      reset: reset,
      notePurchase: notePurchase,
      triggerPool: ITEM_TRIGGER_POOL.slice(),
      odds: function () { return foodState().odds; },
      state: function () { return foodState(); }
    };
    Object.defineProperty(api, "lastEaten", { get: function () { return foodState().lastEaten; } });
    Object.defineProperty(api, "installed", { get: function () { return installed; } });

    for (const id of FOOD_IDS) {
      const fn = (function (fid) {
        return function () { return eat(fid, { source: "hook" }); };
      })(id);
      if (typeof hook === "function") hook("foods", id, fn);
      else {
        H.hooks = H.hooks || {};
        H.hooks.foods = H.hooks.foods || {};
        H.hooks.foods[id] = fn;
      }
    }

    NNF.foods = api;
    installed = true;
    return true;
  }

  function teardown() {
    if (NNF.foods === api) delete NNF.foods;
    installed = false;
    H = null;
    api = null;
  }

  /* ------------------------------------------------------------- 框架接入 */
  if (typeof NNF.define === "function") {
    NNF.define(MOD, {
      version: VERSION,
      requires: "core>=1.0.0 <2.0.0",
      data: DATA_VERSION,
      setup: function (host, env) {
        const hook = env && typeof env.hook === "function" ? env.hook : null;
        install(host, hook);
      },
      teardown: teardown
    });
  } else if (NNF.host) {
    // 无框架（直接 script 后置加载）的兼容路径
    install(NNF.host, null);
  }

  /* NOTES（未证实 / 依赖边界）
   * 1) 食物升级版 153-171/180 不在 data.js（ITEMS 仅 95 条）。批0e 起升级效果由
   *    items_upgrade.js 的 UPGR_FOOD 提供（eat() 里按基础 id 分派）；只有 items_upgrade
   *    未加载或该条未实现时，才回退基础效果并在返回值打
   *    deviation="upgraded_food_effect_not_in_p15"。效果真源 scr_UpgrFoodEffect.gml。
   * 2) Avocado 的赔率已写入 S.mods.foods.odds，但 P1.0 商店开池是均匀随机，尚未消费
   *    该赔率；Starfruit 的 JumbleCharges、Pickle Rat 的 helper 消费方同理。
   * 3) Tri-Bagel 需要主控在普通店/黑市购买成功后调用 NNF.foods.notePurchase(id)；
   *    宿主 buy() 当前没有回调点（不能改 index.html）。
   * 4) 每局开始（startGame）不会重置 S.mods.foods；主控/测试需调用 NNF.foods.reset()。
   * 5) 未实现 ClawMachine（TIMELINE 6）；咖啡馆只由主控在商店内门调用 openCafe()。
   */
})(window.NNF);
