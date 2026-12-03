/* ============================================================================================
 * blackmarket.js — 原版黑市（Black Market）1:1 复刻
 *
 * 唯一事实来源：docs/reference/nubby-blackmarket-facts.md（529 行）
 * 反编译真源（/tmp/nnf_dump/CodeEntries/，逐行读过；行号为对应脚本文件内行号）：
 *   - gml_Object_obj_LvlMGMT_Alarm_8.gml:1-19        入口：TimeLine==1 && 持 obj_Unq_SuspiciousKey
 *                                                      → obj_BMLock(945,622) + obj_UseBMKeyBtn(951,837)
 *                                                        + obj_SkipBMBtn(1205,671)
 *   - gml_Object_obj_BMLock_Create_0.gml:1-16         alpha 0 / LockInitAnim / LIA_Spd=12 / Interval=4 /
 *                                                      alarm_set(0,20) / 停 ParPeg+GridCell / PauseGame
 *   - gml_Object_obj_BMLock_Step_0.gml:1-108          抖动 → 钥匙飞入 → 开门 → 30 帧 → 进店 → 20 帧 → 销毁
 *   - gml_Object_obj_BMLock_Draw_0.gml:1-9            BMLockBG + GUIOutline + bmdoorprompt + draw_self
 *   - gml_Object_obj_BMLock_Alarm_1/2.gml             ShopsHit += 1 / scr_GiveItemBM(-1) / 20 帧后销毁
 *   - gml_Object_obj_UseBMKeyBtn_*.gml                两态按钮（Idle/Hov）+ 按下置 UsedBMKey
 *   - gml_Object_obj_SkipBMBtn_*.gml                  ShopsHit += 1 + scr_GiveItem(-1) + SkippedBMSeq=1
 *   - gml_GlobalScript_scr_GiveItemBM.gml:1-179       建池 / 抽 3 张 / 建 3 卡 / 建底框+按钮+aura
 *   - gml_Object_obj_BlackMarketMGMT_*.gml            InBMSeq / IOC 坐标 / pickone 文本 / 关店清场
 *   - gml_Object_obj_ItemOfferCellBM_*.gml            揭示 27/31/35 / 剪影 / hover / 起拖 obj_IOCDnd
 *   - gml_Object_obj_RerollBtnBM_Step_0.gml:1-223     免费重抽（耗 obj_ItemMGMT.BaseRerolls）
 *   - gml_Object_obj_DoneBtnBM_Step_0.gml:1-73        Done 三卡销毁 + CloseBM + ClearedScreen
 *   - gml_Object_obj_RarityOddsBox_Draw_0.gml:1-18    rareitemodds 文本
 *   - gml_Object_obj_BMAura_Step_0.gml:1-46           光晕四态（0/1 hover/2 拖拽/3 关店）
 *   - gml_Object_obj_BMBG/BMTxt_Step_0.gml            image_alpha = ShopFadeVal
 *
 * 职责边界：
 *   - 本模块只接管「商店轮且持有 S_ 钥匙」这一条路径（TIMELINE type==1 且 S.unqKeys.suspicious>0）。
 *     无钥匙的商店轮、爪机轮、咖啡馆、Boss 轮全部不碰。
 *   - 不实现：Freeze / 扩槽 / 咖啡馆入口 / 卖道具箭头（事实文档 §7：黑市没有这些）。
 *   - 拖拽复用宿主 obj_IOCDnd 等价物（S.dnd / dndBegin / dndStep / dndRelease 的 kind==="bm" 分支），
 *     黑市侧只提供 offer/canDrag/onBought；黑市免费（不扣 S.money）。
 *
 * 宿主接线（index.html，逐行带【黑市】注释）：
 *   <script src="modules/blackmarket.js"></script>
 *   enterRound() type===1 → NNF.blackmarket.openDoor()（返回 false 才走普通 openShop）
 *   stepFrame()          → NNF.blackmarket.tick()
 *   draw()               → NNF.blackmarket.draw({...})（含 covering 覆盖层）
 *   onMouseDown()        → NNF.blackmarket.click(p) / cardIndexAt + dndBegin("bm")
 *   dndBegin/dndStep/dndRelease/drawSlotOptions/drawMergeBoxes → kind==="bm" 分支
 *   startGame()          → NNF.blackmarket.reset()
 * ============================================================================================ */
(function (NNF) {
  "use strict";
  if (!NNF) return;

  var MOD = "blackmarket";
  var VERSION = "1.0.0";

  /* ------------------------------------------------------------------------------------------
   * 1. 原版常量（每条标出处；未证实的标「未证实」）
   * ---------------------------------------------------------------------------------------- */
  var DOOR = { x: 945, y: 622, w: 174, h: 238 };        // LvlMGMT_Alarm_8.gml:7 + spr_BMLock 174×238
  var DOOR_BG = { x: 947, y: 676, w: 680, h: 808 };     // BMLock_Draw_0.gml:2（spr_BMLockBG 680×808）
  var DOOR_PROMPT = { x: 945, y: 413 };                 // BMLock_Draw_0.gml:6-7（x 为实例 x）
  var USE_BTN = { x: 951, y: 837, w: 219, h: 98 };      // LvlMGMT_Alarm_8.gml:8 + spr_UseBMKeyBtn 219×98
  var SKIP_BTN = { x: 1205, y: 671, w: 99, h: 64 };     // LvlMGMT_Alarm_8.gml:9 + spr_SkipBMBtn 99×64
  var LIA_START_DEL_TIME = 6;                            // BMLock_Create_0.gml:5
  var LIA_SPD0 = 12;                                     // :6
  var LIA_INTERVAL = 4;                                  // :7
  var LIA_FRIC = 1;                                      // :9
  var LIA_STOP = 3;                                      // Step_0.gml:22（LIA_Spd<=3 停）
  var DOOR_ARM_ALARM = 20;                               // Create_0.gml:16 alarm_set(0,20)
  var KEY_START = { x: 649, y: 310, s: 0.5 };            // obj_UnqItemMGMT_Create_0.gml:1-4
  var KEY_TARGET = { x: 945, y: 676 };                   // Step_0.gml:49-50（_TarX=x, _TarY=y+54）
  var KEY_SPD = 15;                                      // Step_0.gml:57
  var KEY_STEP = 0.1;                                    // :53-56 / :64-67
  var DOOR_OPEN_FRAMES = 6;                              // spr_BMLock 6 帧（Step_0.gml:84-99）
  var DOOR_OPEN_ALARM = 30;                              // Step_0.gml:97
  var DOOR_CLOSE_ALARM = 20;                             // Step_0.gml:104
  var BM_BACKER = { x: 946, y: 676, w: 682, h: 808 };    // scr_GiveItemBM:35 (605,272) + spr_BMBacker 682×808（origin 推定左上）
  var CARD_CX = [945, 810, 1076];                        // scr_GiveItemBM:141/148/155（IOCXCoordBM）
  var CARD_CY = [619, 885, 885];                         // BlackMarketMGMT_Create_0.gml:9-14
  var CARD_W = 106;                                      // spr_BMIOC 106×106
  var REVEAL_FRAMES = [27, 31, 35];                      // Alarm_5(1)+Alarm_0(1)+25/29/33（Alarm_0.gml:1-15）
  var BM_TEXT = { x: 943, y: 355, w: 479, h: 110 };      // scr_GiveItemBM:172（spr_BMText 479×110/10 帧）
  var BM_TEXT_FRAMES = 10;
  var BM_AURA = { x: 941, y: 765, w: 330, h: 330 };      // :173（spr_BMAura 330×330）
  var PICKONE = { x: 949, y: 765 };                      // BlackMarketMGMT_Draw_0.gml:7
  var ODDS_BOX = { x: 948, y: 990, w: 250, h: 80 };      // scr_GiveItemBM:169（spr_RarityOddsBox 250×80/6 帧）
  var REROLL_BTN = { x: 1144, y: 571, w: 99, h: 64 };    // :170
  var DONE_BTN = { x: 1195, y: 674, w: 99, h: 64 };      // :171
  var FADE_STEP = 0.1;                                   // obj_ItemMGMT_Step_0.gml:5-23
  var FADE_IN_ALARM = 15;                                // scr_GiveItemBM:14-17 alarm_set(0,15)
  var FADE_MIN = -0.1, FADE_MAX = 1.1;                   // Step_0:7/11 clamp(-0.1,1.1)
  var PRICE_COMN = 5, PRICE_RARE = 10;                   // obj_ItemMGMT_Create_0.gml:129-130
  var ITEMBACKER_FRAME = 0;                              // spr_IB_Corrupted 3 帧 / speed 0 ⇒ 恒第 0 帧
  var CLOSE_BM_FRAMES = 16;                              // 买成功：alarm(1,1) → Alarm_1 → alarm(0,15)
  var CLOSE_DONE_FRAMES = 16;                            // Done：alarm_set(0,15)（Step_0:48-51）+ 1 帧收尾
  var SKIP_DOOR_ALARM = 20;                              // SkipBMBtn_Step_0.gml:22
  var HOV_PAD = 60;                                      // position_meeting(bbox 119/2≈59.5) 近似
  var RARE_ODDS_FRAMES = 6, RARE_ODDS_SPEED = 15;        // objects-table.md:56（6 帧 / speed=15）
  var RARE_BORD_FRAMES = 6, RARE_BORD_SPEED = 15;        // objects-table.md:207（6 帧 / speed=15）
  var BM_BG_FRAMES = 8;                                  // spr_BMBacker 8 帧（播放帧率未证实 → 15fps 推定）
  var BM_BG_SPEED = 15;                                  // 未证实（spr 默认 speed 推定）
  var AURA_STATE = [
    { alpha: 0.35, spd: 0.25 },                          // BMAura_Step_0.gml:18-20
    { alpha: 0.75, spd: 2 },                             // :22-24
    { alpha: 1, spd: 6 },                                // :26-28
    { alpha: null, spd: 10 }                             // :30-34（alpha -=0.05 / scale -=0.05）
  ];

  /* ------------------------------------------------------------------------------------------
   * 2. 状态
   * ---------------------------------------------------------------------------------------- */
  function blank() {
    return {
      active: false,
      phase: "none",              // none | door | doorskip | shop | closing
      t: 0,
      door: null,
      btn: { use: 0, skip: 0 },
      offers: [],                 // [{id,tier}] | null
      offerIds: [-1, -1, -1],
      revealT: 0,                 // 建卡后的逻辑帧
      revealed: [false, false, false],
      fade: { v: 0, n: 0, run: false, mode: 0 },
      closing: 0,
      clearAt: -1,
      allowChoose: true,
      aura: { rot: 0, alpha: 0, scale: 1, state: 0 },
      hoverCard: -1,
      hoverUse: false, hoverSkip: false, hoverReroll: false, hoverDone: false,
      skipT: 0,
      stats: { opened: 0, buys: 0, skips: 0, dones: 0, rerolls: 0, revealed: 0 }
    };
  }
  var C = blank();
  var _api = null;              // draw() 传入的绘制 API（tick 内播音频/粒子用）

  function hostState() { return (NNF.host && NNF.host.state) || null; }
  function dataItems() { return (NNF.data && NNF.data.ITEMS) || []; }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function rngNext() {
    var h = NNF.host;
    if (h && h.rng && h.rng.next) { try { return h.rng.next(); } catch (e) {} }
    return Math.random();       // 仅在 host 未就绪时兜底（宿主均走 seeded rnd）
  }
  function sfxPlay(name, vol) {
    if (_api && _api.sfx) { try { _api.sfx(name, vol); } catch (e) {} }
  }
  function part(kind, x, y, count, col) {
    if (_api && _api.part) { try { _api.part(kind, x, y, count, col); } catch (e) {} }
  }
  // ds_list_shuffle 等价（Fisher-Yates；seeded rnd）
  function shuffle(arr) {
    for (var i = arr.length - 1; i > 0; i--) {
      var j = Math.floor(rngNext() * (i + 1));
      var t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    return arr;
  }
  function chooseAB(a, b) { return rngNext() < 0.5 ? a : b; }

  /* ------------------------------------------------------------------------------------------
   * 3. 入口：黑市门（obj_LvlMGMT_Alarm_8.gml:1-19）
   * ---------------------------------------------------------------------------------------- */
  function hasKey(S) { return !!(S && S.unqKeys && (S.unqKeys.suspicious | 0) > 0); }

  // 返回 true = 已进入「黑市门」场景（调用方不再开普通商店）
  function openDoor() {
    var S = hostState();
    if (!S) return false;
    if (C.active) return true;                       // 原版 PauseGame 守卫：重复调用不重建
    if (!hasKey(S)) return false;                    // 原版 instance_exists(obj_Unq_SuspiciousKey)
    C = blank();
    C.active = true;
    C.phase = "door";
    C.door = {
      x: DOOR.x, y: DOOR.y,
      alpha: 0,                                      // Create_0.gml:1
      initAnim: true,                                // :3
      startDel: 0, timer: 0,                         // :4/:8
      spd: LIA_SPD0, dir: 1,                         // :6/:10
      state: 0,                                      // :11
      usedKey: false,                                // :12
      armDelay: DOOR_ARM_ALARM,                      // :16
      key: null,                                     // 钥匙飞入段（Step_0:36-80）
      openFrame: 0, unlockSfx: false, openAlarm: -1, // Step_0:82-99
      holdT: 0, done: false                          // Step_0:101-106
    };
    C.btn = { use: 0, skip: 0 };
    S.scene = "bmdoor";
    C.stats.opened += 1;
    return true;                                     // 原版门出现无独立音效（抖动期才播 au_BMLockShake）
  }

  function tickDoor(S) {
    var d = C.door;
    if (!d || d.done) return;

    // ---- 抖动初始化段（Step_0.gml:1-28）----
    if (d.initAnim) {
      d.alpha = clamp(d.alpha + 0.1, 0, 1);                  // :3-4
      d.startDel = clamp(d.startDel + 1, 0, LIA_START_DEL_TIME);   // :5-6
      if (d.startDel >= LIA_START_DEL_TIME) {
        d.timer += 1;
        if (d.timer >= LIA_INTERVAL) {
          part("col", d.x, d.y, chooseAB(3, 4), 16777215);   // :12 scr_Part_SBallCol(choose(3,4),白)
          d.y += d.spd * d.dir;                              // :13
          d.dir *= -1;                                       // :14
          sfxPlay("au_BMLockShake", 0.6);                    // :15-18
          d.spd = Math.max(0, d.spd - LIA_FRIC);             // :19-20
          d.timer = 0;
          if (d.spd <= LIA_STOP) d.initAnim = false;         // :22-25
        }
      }
      return;
    }

    switch (d.state) {
      // ---- case 0：等 UsedBMKey → 钥匙飞入（Step_0.gml:33-80）----
      case 0:
        d.alpha = clamp(d.alpha + 0.1, 0, 1);                // :34-35
        C.btn.use = clamp(C.btn.use + 0.1, 0, 1);            // UseBMKeyBtn_Step_0:19-20
        C.btn.skip = clamp(C.btn.skip + 0.1, 0, 1);          // SkipBMBtn_Step_0:11-12
        if (d.armDelay > 0) d.armDelay -= 1;                 // alarm_get(0)==-1 等价
        if (d.usedKey && d.armDelay <= 0) tickKeyFly();      // :36-80
        break;

      // ---- case 1：开门 6 帧 + 末帧 30 帧（Step_0.gml:82-99）----
      case 1:
        if (d.openFrame < DOOR_OPEN_FRAMES - 1) d.openFrame += 1;   // image_speed=1
        if (d.openFrame === DOOR_OPEN_FRAMES - 1 && !d.unlockSfx) {
          d.unlockSfx = true;
          sfxPlay("au_BMDoor_Unlock", 0.8);                  // :84-89（image_index==5）
        }
        if (d.openFrame === DOOR_OPEN_FRAMES - 1) {
          if (d.openAlarm < 0) d.openAlarm = DOOR_OPEN_ALARM; // :94-98
          d.openAlarm -= 1;
          if (d.openAlarm <= 0) {
            d.state = 2;                                    // BMLock_Alarm_1:1
            S.shopsHit = (S.shopsHit | 0) + 1;              // Alarm_1:2
            if (S.unqKeys && S.unqKeys.suspicious > 0) S.unqKeys.suspicious -= 1;  // Step_0:96 ds_list_delete 末项
            C.btn.use = 0; C.btn.skip = 0;
            openBM(S);                                      // Alarm_1:3 scr_GiveItemBM(-1)
          }
        }
        break;

      // ---- case 2：进店后门再画 20 帧（Step_0.gml:101-106）----
      case 2:
        d.holdT += 1;
        if (d.holdT >= DOOR_CLOSE_ALARM) d.done = true;     // BMLock_Alarm_2:1 instance_destroy
        break;
    }
  }

  // 钥匙飞入（Step_0.gml:36-80）：起点 (649,310)/scale .5 → 目标 (945,676) 速度 15
  function tickKeyFly() {
    var d = C.door;
    if (!d.key) d.key = { x: KEY_START.x, y: KEY_START.y, s: KEY_START.s };
    var k = d.key;
    var dx = KEY_TARGET.x - k.x, dy = KEY_TARGET.y - k.y;
    var dist = Math.sqrt(dx * dx + dy * dy);
    if (dist > 15) {
      k.s = clamp(k.s + KEY_STEP, 0, 1);                    // :53-56
      k.x += (dx / dist) * KEY_SPD;                          // :57 move_towards_point(...,15)
      k.y += (dy / dist) * KEY_SPD;
    } else {
      k.x = KEY_TARGET.x; k.y = KEY_TARGET.y;                // :61-63
      k.s = clamp(k.s - KEY_STEP, 0, 1);                     // :64-67
      if (k.s <= 0) {                                        // :68 image_yscale==0
        part("fw", d.x, d.y, 30, 16777215);                  // :70 scr_Part_ColFireworks(30,白)
        d.key = null;
        d.state = 1;                                         // :72
        d.alpha = 1;
      }
    }
  }

  /* ------------------------------------------------------------------------------------------
   * 4. 抽卡（scr_GiveItemBM:36-140）
   *   池 = InItemPool==2||4；按 ItemTier 分 case 0 / case 1（tier2 丢弃）；档内 shuffle 等概率
   *   Picker = irandom_range(1,1000) <= ComnOdds → common，否则 rare；rare 空回落 common
   *   三层 OfferId 去重；价格 5+offset / 10+offset（黑市不画不扣）
   * ---------------------------------------------------------------------------------------- */
  function comnOdds(S) {
    var o = (S && S.shopOdds) || {};
    var v = (o.comn == null ? 950 : (o.comn | 0));           // 灰盒 shopOdds.comn=950（原版 ComnOdds 初值未展开）
    return clamp(v, 0, 1000);
  }

  function rollOffers(S) {
    var comn = [], rare = [], items = dataItems();
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (!it) continue;
      if (!(it.inItemPool === 2 || it.inItemPool === 4)) continue;   // :44
      if (it.tier === 0) comn.push(it);                              // :53-57
      else if (it.tier === 1) rare.push(it);                         // :58-61
      // tier 2（或 -1）丢弃（:51 array_get != -1 且 switch 只处理 0/1）
    }
    var ids = [-1, -1, -1];
    var odds = comnOdds(S);
    for (var k = 0; k < 3; k++) {
      var picker = 1 + Math.floor(rngNext() * 1000);                 // :72 irandom_range(1,1000)
      var pool = (picker <= odds) ? comn : rare;                     // :74-81
      if (pool === rare && rare.length === 0) pool = comn;           // :92-98
      var opt = null, guard = 0;
      do {
        shuffle(pool);                                               // :103
        opt = pool[0];                                               // :104
        guard += 1;
        if (guard > 400) break;                                      // 安全阀（正常 14 条池远不到）
      } while (!opt || !(opt.inItemPool === 2 || opt.inItemPool === 4) ||
               opt.id === ids[0] || opt.id === ids[1] || opt.id === ids[2]);  // :106
      if (!opt) break;
      ids[k] = opt.id;                                               // :121-132
    }
    var out = [];
    for (var m = 0; m < 3; m++) {
      var found = null;
      for (var n = 0; n < items.length; n++) { if (items[n] && items[n].id === ids[m]) { found = items[n]; break; } }
      out.push(found ? { id: found.id, tier: found.tier | 0 } : null);
    }
    return out;
  }

  /* ------------------------------------------------------------------------------------------
   * 5. 进店（scr_GiveItemBM:1-179）
   * ---------------------------------------------------------------------------------------- */
  function openBM(S) {
    C.phase = "shop";
    C.door = null;
    C.offers = rollOffers(S);
    C.offerIds = [C.offers[0] ? C.offers[0].id : -1, C.offers[1] ? C.offers[1].id : -1, C.offers[2] ? C.offers[2].id : -1];
    C.revealT = 0;
    C.revealed = [false, false, false];
    C.fade = { v: 0, n: 0, run: true, mode: 0 };          // :14-17 alarm(0,15) 后每帧 +0.1
    C.closing = 0; C.clearAt = -1;
    C.allowChoose = true;                                   // BlackMarketMGMT_Create_0.gml:8
    C.aura = { rot: 0, alpha: 0.35, scale: 1, state: 0 };
    C.hoverCard = -1;
    C.phase = "shop";
    S.scene = "blackmarket";
    sfxPlay("au_ShopOpenBM", 1);                            // :162
  }

  function tickShop(S) {
    C.revealT += 1;
    tickFade();

    // 揭示（ItemOfferCellBM_Alarm_5→0→1）
    for (var i = 0; i < 3; i++) {
      if (C.revealed[i]) continue;
      if (C.revealT >= REVEAL_FRAMES[i]) {
        C.revealed[i] = true;
        C.stats.revealed += 1;
        sfxPlay("au_ItemSpawn", 1);                        // Alarm_1:1
        var o = C.offers[i];
        if (o) {
          if ((o.tier | 0) === 1) part("col", CARD_CX[i], CARD_CY[i], 20, 52479);   // Alarm_1:6 蓝烟花
          // tier 2 在黑市不可达（池内只有 tier 0/1）
        }
      }
    }

    tickAura(S);

    if (C.closing > 0) {
      C.closing -= 1;
      if (C.clearAt >= 0) {
        C.clearAt -= 1;
        if (C.clearAt < 0) clearCards();                   // Alarm_1:3-6 三卡销毁
      }
      if (C.closing <= 0) finish();
    } else {
      C.hoverCard = -1;
      if (S.mouse && S.mouse.inside) {
        for (var h = 0; h < 3; h++) {
          if (!C.offers[h]) continue;
          if (C.revealT < REVEAL_FRAMES[h]) continue;
          if (Math.abs(S.mouse.x - CARD_CX[h]) <= HOV_PAD && Math.abs(S.mouse.y - CARD_CY[h]) <= HOV_PAD) { C.hoverCard = h; break; }
        }
      }
    }
  }

  // BMAura_Step_0.gml:1-46（每帧 state 重置 0）
  function tickAura(S) {
    var a = C.aura;
    var st = 0;
    if (S && S.dnd && S.dnd.kind === "bm") st = 2;         // instance_exists(obj_IOCDnd)
    else if (C.phase === "closing" || !C.active) st = 3;   // CloseBM / 无 MGMT
    else if (C.hoverCard >= 0) st = 1;
    var def = AURA_STATE[st];
    if (st === 3) {
      a.alpha -= 0.05; a.scale -= 0.05;                    // :32-34
      if (a.scale < 0) a.scale = 0;
    } else {
      a.alpha = def.alpha; a.scale = 1;
    }
    a.rot = (a.rot + def.spd) % 360;                       // :37-41
    a.state = st;
  }

  function tickFade() {
    var f = C.fade;
    if (!f.run) return;
    f.n += 1;
    if (f.mode === 0) {
      // obj_ItemMGMT_Step_0.gml:5-7：ShopFadeVal = min(1.1, 0.1*N)；Alarm_0 15 帧到点停
      f.v = Math.min(FADE_MAX, 0.1 * f.n);
      if (f.n >= FADE_IN_ALARM) f.run = false;
    } else {
      // Step_0:14-22：ShopFadeVal = max(0, 1.1 − 0.1*N)，到 0 当帧停（原版写 ==0，此处按步数收口）
      f.v = Math.max(0, 1.1 - 0.1 * f.n);
      if (f.n >= 11) { f.v = 0; f.run = false; }
    }
  }

  function clearCards() {
    C.offers = [null, null, null];
    C.offerIds = [-1, -1, -1];
  }

  // 关店（买成功 / Done）。原版：当帧 ClearScreen + 15~16 帧淡出收尾
  function closeBM(S, reason) {
    if (!C.active || C.phase !== "shop") return false;
    C.phase = "closing";
    C.allowChoose = false;                                 // Alarm_1:13
    C.fade.mode = 1; C.fade.run = true; C.fade.n = 0;      // 淡出从 1.1 起算（Step_0:14-22）
    if (reason === "buy") {
      C.closing = CLOSE_BM_FRAMES; C.clearAt = 1;          // alarm_set(1,1) → 1 帧后清卡
      C.stats.buys += 1;
    } else {
      C.closing = CLOSE_DONE_FRAMES; C.clearAt = 0;        // Done 当帧清卡
      C.stats.dones += 1;
    }
    C.hoverCard = -1;
    if (S) S.scene = "aim";                                // obj_LvlMGMT.ClearedScreen = 1（Step_0:70）
    return true;
  }

  function finish() {
    C.active = false;
    C.phase = "none";
    C.offers = []; C.offerIds = [-1, -1, -1];
    C.fade = { v: 0, n: 0, run: false, mode: 0 };
    C.door = null; C.hoverCard = -1;
    var S = hostState();
    if (S && S.scene === "blackmarket") S.scene = "aim";
  }

  function onBought(idx) { return closeBM(hostState(), "buy"); }

  function done() {
    var S = hostState();
    if (!C.active || C.phase !== "shop" || C.closing > 0) return false;
    if (!C.allowChoose || C.fade.v < 1) return false;      // DoneBtnBM_Step_0:26 四门
    return closeBM(S, "done");
  }

  function reroll(S) {
    if (!C.active || C.phase !== "shop" || C.closing > 0) return false;
    if (!S) S = hostState();
    if (C.fade.v < 1) return false;                        // image_alpha==1
    var lim = (S.shopRerolls == null ? 1 : (S.shopRerolls | 0));
    if (lim <= 0) { sfxPlay("au_Quack", 0.5); return false; }   // RerollBtnBM_Step_0:88-94
    S.shopRerolls = lim - 1;                                // :72 RerollLimit -= 1
    part("col", REROLL_BTN.x, REROLL_BTN.y, 25, 255);      // :44 蓝烟花 25
    sfxPlay("au_ButtonPress", 0.6);                         // :45
    C.offers = rollOffers(S);                               // :67-133 重建池 + 重抽
    C.offerIds = [C.offers[0] ? C.offers[0].id : -1, C.offers[1] ? C.offers[1].id : -1, C.offers[2] ? C.offers[2].id : -1];
    C.revealT = 0;
    C.revealed = [false, false, false];
    C.stats.rerolls += 1;
    return true;
  }

  // Skip（SkipBMBtn_Step_0.gml:16-28）：ShopsHit+1 / scr_GiveItem(-1) / 门 20 帧后销毁
  function skipDoor(S) {
    if (!C.active || C.phase !== "door" || !C.door) return false;
    if (C.door.initAnim || C.door.usedKey) return false;
    C.door.skipped = true;
    C.phase = "doorskip";
    C.skipT = SKIP_DOOR_ALARM;
    C.door.openFrame = 0;
    C.stats.skips += 1;
    sfxPlay("au_ButtonPress", 0.8);                        // :24
    if (NNF.host && NNF.host.ui && NNF.host.ui.openShop) {
      try { NNF.host.ui.openShop(); } catch (e) {}          // :19 scr_GiveItem(-1)
    }
    return true;
  }

  function tickDoorSkip() {
    if (C.skipT > 0) {
      C.skipT -= 1;
      C.btn.use = clamp(C.btn.use - 0.1, 0, 1);            // UseBMKeyBtn_Step_0:38-39
      C.btn.skip = clamp(C.btn.skip - 0.1, 0, 1);          // SkipBMBtn_Step_0:41-42
      if (C.skipT <= 0) { C.active = false; C.phase = "none"; C.door = null; }
    }
  }

  /* ------------------------------------------------------------------------------------------
   * 6. tick 总入口
   * ---------------------------------------------------------------------------------------- */
  function tick() {
    if (!C.active) return;
    var S = hostState();
    if (!S) return;
    C.t += 1;
    updateHover(S);
    if (C.phase === "door") tickDoor(S);
    else if (C.phase === "doorskip") tickDoorSkip();
    else if (C.phase === "shop" || C.phase === "closing") tickShop(S);
  }

  /* ------------------------------------------------------------------------------------------
   * 7. 悬停判定（obj_*_Mouse_10 的 position_meeting 等价：几何命中断言）
   * ---------------------------------------------------------------------------------------- */
  function updateHover(S) {
    C.hoverUse = false; C.hoverSkip = false; C.hoverReroll = false; C.hoverDone = false;
    var m = S && S.mouse;
    if (!m || !m.inside) return;
    if (C.phase === "door") {
      if (C.door && C.door.initAnim) return;               // 抖动期按钮 alpha=0（UseBMKeyBtn_Step_0:16）
      C.hoverUse = Math.abs(m.x - USE_BTN.x) <= USE_BTN.w / 2 && Math.abs(m.y - USE_BTN.y) <= USE_BTN.h / 2;
      C.hoverSkip = Math.abs(m.x - SKIP_BTN.x) <= SKIP_BTN.w / 2 && Math.abs(m.y - SKIP_BTN.y) <= SKIP_BTN.h / 2;
    } else if (C.phase === "shop") {
      C.hoverReroll = Math.abs(m.x - REROLL_BTN.x) <= REROLL_BTN.w / 2 && Math.abs(m.y - REROLL_BTN.y) <= REROLL_BTN.h / 2;
      C.hoverDone = Math.abs(m.x - DONE_BTN.x) <= DONE_BTN.w / 2 && Math.abs(m.y - DONE_BTN.y) <= DONE_BTN.h / 2;
    }
  }

  /* ------------------------------------------------------------------------------------------
   * 8. 绘制（原版对象 Draw 事件逐条对应；alpha 一律显式传，避免污染外层 globalAlpha）
   * ---------------------------------------------------------------------------------------- */
  function frameOf(now, fps, frames) {
    var n = Math.floor((now || 0) / (1000 / fps));
    return ((n % frames) + frames) % frames;
  }
  function fAlpha() { return clamp(C.fade.v, 0, 1); }      // 原版 draw alpha 由 GM clamp 到 1

  // 带 alpha 的文本（drawBmp 无 alpha 参数，走 ctx.globalAlpha）
  function txt(a, font, s, x, y, col, align, alpha) {
    var al = (alpha == null ? 1 : alpha);
    if (al <= 0) return;
    var prev = null;
    if (al !== 1 && a.ctx) { try { prev = a.ctx.globalAlpha; a.ctx.globalAlpha = al; } catch (e) {} }
    try { a.bmp(font, s, x, y, col, align || "center", "middle"); } catch (e) {}
    if (al !== 1 && a.ctx) { try { a.ctx.globalAlpha = (prev == null ? 1 : prev); } catch (e) {} }
  }

  // obj_ItemOfferCellBM_Draw_0：剪影（:49-88）→ HovItem → draw_self
  function drawCard(a, i, now) {
    var o = C.offers[i];
    if (!o) return;
    var cx = CARD_CX[i], cy = CARD_CY[i];
    var S = hostState();
    // obj_FakeBMIOC（scr_GiveItemBM:174-176）：spr_BMIOC 106×106 卡底，Create 即存在、不读 ShopFadeVal
    a.art("bmioc_0.png", cx, cy, CARD_W, CARD_W, 1);
    var k = REVEAL_FRAMES[i] - C.revealT;                   // Alarm_1 剩余帧（=n）
    if (k > 0) {
      // Draw_0:49-88：黑色 tint 剪影，缩放 1−n*0.05、alpha clamp(1−n*0.05,0,0.75)
      var sc = 1 - k * 0.05;
      var al = clamp(1 - k * 0.05, 0, 0.75);
      if (sc > 0 && al > 0 && a.silhouette) { try { a.silhouette(o.id, cx, cy, 96, sc, al); } catch (e) {} }
      return;                                               // 未揭示：只有卡底 + 剪影
    }
    // Alarm_1（:1-31）：tier1 → RareBord@(x−2,y) 141×141；corrupted → ItemBacker 108×96
    if ((o.tier | 0) === 1) {
      a.art("rarebord_" + frameOf(now, RARE_BORD_SPEED, RARE_BORD_FRAMES) + ".png", cx - 2, cy, 141, 141, 1);
    }
    a.art("ib_corrupted_" + ITEMBACKER_FRAME + ".png", cx, cy, 108, 96, 1);
    try { a.item(o.id, cx, cy, 96); } catch (e) {}
    // HovItem 119×119：红/黄交替两次（Draw_0:90-99）；拖拽中不画
    if (C.hoverCard === i && !(S && S.dnd)) {
      a.art((Math.floor(C.t / 8) % 2) ? "hovitem_2.png" : "hovitem_0.png", cx, cy, 119, 119, 1);
    }
  }

  // obj_BMLock_Draw_0.gml:1-9
  function drawDoor(a) {
    var d = C.door;
    if (!d) return;
    var al = d.alpha;
    a.art("bmlockbg_0.png", DOOR_BG.x, DOOR_BG.y, DOOR_BG.w, DOOR_BG.h, al);      // :2
    a.art("guioutline_0.png", DOOR_BG.x, DOOR_BG.y, DOOR_BG.w, DOOR_BG.h, al);    // :3
    txt(a, "fnt_ComicSansMedLarge", "A mysterious door appears...", DOOR_PROMPT.x, DOOR_PROMPT.y, "#FFFFFF", "center", al);  // :6-7（CSV:778）
    // :9 draw_self()：抖动期恒 index 0；开门期按 openFrame
    var f = (d.state === 1) ? Math.min(DOOR_OPEN_FRAMES - 1, d.openFrame) : 0;
    a.art("bmlock_" + f + ".png", d.x, d.y, DOOR.w, DOOR.h, al);
    // 钥匙飞入（Step_0:70-80）：spr_I_SuspiciousKey 96×96，scale 0.5 → 1
    if (d.key) a.art("i_suspiciouskey_0.png", d.key.x, d.key.y, 96 * d.key.s, 96 * d.key.s, 1);
    // UseBMKeyBtn_Draw_0：sprite（Idle/Hov）+ bmdoor_usekey + 右侧钥匙图标（0.5 缩放）
    if (C.btn.use > 0) {
      a.art(C.hoverUse ? "usebmkeybtnhov_0.png" : "usebmkeybtnidle_0.png", USE_BTN.x, USE_BTN.y, USE_BTN.w, USE_BTN.h, C.btn.use);
      txt(a, "fnt_ItemName", "Use key?", USE_BTN.x - 7, USE_BTN.y, "#000000", "center", C.btn.use);
      var tw = (a.measure ? a.measure("fnt_ItemName", "Use key?") : 60);
      a.art("i_suspiciouskey_0.png", USE_BTN.x + tw / 2 + 12, USE_BTN.y, 48, 48, C.btn.use);
    }
    // SkipBMBtn_Draw_0：sprite（Idle/Hov）
    if (C.btn.skip > 0) {
      a.art(C.hoverSkip ? "skipbmbtnhov_0.png" : "skipbmbtnidle_0.png", SKIP_BTN.x, SKIP_BTN.y, SKIP_BTN.w, SKIP_BTN.h, C.btn.skip);
    }
  }

  // 黑市店内：BMBG / BMAura / 3 卡 / BMTxt / pickone / RarityOddsBox / RerollBtnBM / DoneBtnBM
  function drawShopScene(a, now) {
    var fv = fAlpha();
    var S = hostState();

    // obj_BMBG_Step_0：image_alpha = ShopFadeVal（spr_BMBacker 8 帧；帧率未证实）
    a.art("bmbacker_" + frameOf(now, BM_BG_SPEED, BM_BG_FRAMES) + ".png", BM_BACKER.x, BM_BACKER.y, BM_BACKER.w, BM_BACKER.h, fv);
    // obj_BMAura_Step_0：rot += spd、≥360 归零；不读 ShopFadeVal
    var au = C.aura;
    if (au.scale > 0 && au.alpha > 0) {
      a.art("bmaura_0.png", BM_AURA.x, BM_AURA.y, BM_AURA.w * au.scale, BM_AURA.h * au.scale, au.alpha, au.rot * Math.PI / 180);
    }
    for (var i = 0; i < 3; i++) drawCard(a, i, now);
    // obj_BMTxt_Step_0：image_alpha = ShopFadeVal（479×110 / 10 帧）
    a.art("bmtext_" + frameOf(now, 15, BM_TEXT_FRAMES) + ".png", BM_TEXT.x, BM_TEXT.y, BM_TEXT.w, BM_TEXT.h, fv);
    // obj_BlackMarketMGMT_Draw_0：pickone 两行（CSV:908 "Choose an item?{a}(Pick ONE)"）
    txt(a, "fnt_ComicSansMedLarge", "Choose an item?", PICKONE.x, PICKONE.y - 21, "#FFFFFF", "center", fv);
    txt(a, "fnt_ComicSansMedLarge", "(Pick ONE)", PICKONE.x, PICKONE.y + 21, "#FFFFFF", "center", fv);
    // obj_RarityOddsBox_Draw_0（948,990 / 250×80 / 6 帧；文本 rareitemodds CSV:725）
    a.art("raritybox_" + frameOf(now, RARE_ODDS_SPEED, RARE_ODDS_FRAMES) + ".png", ODDS_BOX.x, ODDS_BOX.y, ODDS_BOX.w, ODDS_BOX.h, fv);
    var rareOdds = (S && S.shopOdds && S.shopOdds.rare != null) ? (S.shopOdds.rare | 0) : 50;
    txt(a, "fnt_ComicSansMed", "Rare Item Odds: " + Math.floor((rareOdds / 1000) * 100) + "%", ODDS_BOX.x, ODDS_BOX.y, "#e8eef8", "center", fv);
    // obj_RerollBtnBM：RerollLimit 三态贴图（1→Idle / 2→2x / >2→3x / <=0→Err）+ "Reroll"/"Reroll x{n}"
    var lim = (S && S.shopRerolls != null) ? (S.shopRerolls | 0) : 1;
    var rb = lim <= 0 ? "rerollbtn_err.png"
      : (C.hoverReroll ? "rerollbtn_hov.png"
        : (lim === 1 ? "rerollbtn.png" : (lim === 2 ? "rerollbtn2.png" : "rerollbtn3.png")));
    a.art(rb, REROLL_BTN.x, REROLL_BTN.y, REROLL_BTN.w, REROLL_BTN.h, fv);
    txt(a, lim > 1 ? "fnt_ComicSansMed" : "fnt_ComicSansMedLarge", lim > 1 ? ("Reroll x" + lim) : "Reroll", REROLL_BTN.x, REROLL_BTN.y, "#ffffff", "center", fv);
    // obj_DoneBtnBM：spr_DoneBtnIdle/Hov + btn_done（CSV:505）
    a.art(C.hoverDone ? "donebtn_hov.png" : "donebtn.png", DONE_BTN.x, DONE_BTN.y, DONE_BTN.w, DONE_BTN.h, fv);
    txt(a, "fnt_ComicSansMedLarge", "Done", DONE_BTN.x, DONE_BTN.y, "#ffffff", "center", fv);
  }

  function draw(a) {
    _api = a;
    if (!C.active) return;
    var now = (a && typeof a.now === "number") ? a.now : (typeof performance !== "undefined" ? performance.now() : 0);
    if (C.phase === "door" || C.phase === "doorskip") drawDoor(a);
    else if (C.phase === "shop") drawShopScene(a, now);
  }

  // 跨场景覆盖层：Skip 的门 20 帧淡出（原版 depth 调到商店之上）/ 关店的 15~16 帧淡出
  function drawOverlay(a) {
    _api = a;
    if (!C.active) return;
    var now = (a && typeof a.now === "number") ? a.now : (typeof performance !== "undefined" ? performance.now() : 0);
    if (C.phase === "doorskip") drawDoor(a);
    else if (C.phase === "closing") drawShopScene(a, now);
  }

  /* ------------------------------------------------------------------------------------------
   * 9. 点击 / 拖拽查询（宿主 onMouseDown 与 dnd* 调用）
   * ---------------------------------------------------------------------------------------- */
  function hitBox(p, x, y, w, h) { return Math.abs(p.x - x) <= w / 2 && Math.abs(p.y - y) <= h / 2; }

  // 返回 true = 本次按下已被消费（门按钮 / Done / Reroll / 过渡期吞掉）
  function click(p) {
    if (!C.active || !p) return false;
    if (C.phase === "door") {
      var d = C.door;
      if (!d || d.initAnim) return false;                   // 抖动期按钮不可交互
      if (hitBox(p, SKIP_BTN.x, SKIP_BTN.y, SKIP_BTN.w, SKIP_BTN.h)) return skipDoor(hostState()) || true;
      if (hitBox(p, USE_BTN.x, USE_BTN.y, USE_BTN.w, USE_BTN.h)) {
        if (!d.usedKey) { d.usedKey = true; sfxPlay("au_ButtonPress", 0.8); }   // Step_0:28-33
        return true;
      }
      return false;
    }
    if (C.phase === "doorskip" || C.phase === "closing") return true;   // 过渡期吞掉
    if (C.phase !== "shop") return false;
    if (hitBox(p, DONE_BTN.x, DONE_BTN.y, DONE_BTN.w, DONE_BTN.h)) { done(); return true; }
    if (hitBox(p, REROLL_BTN.x, REROLL_BTN.y, REROLL_BTN.w, REROLL_BTN.h)) { reroll(hostState()); return true; }
    return false;
  }

  // 卡命中（含揭示门）：返回 0/1/2 或 -1
  function cardIndexAt(p) {
    if (!C.active || !p || C.phase !== "shop" || C.closing > 0) return -1;
    for (var i = 0; i < 3; i++) {
      if (!C.offers[i] || C.revealT < REVEAL_FRAMES[i]) continue;
      if (hitBox(p, CARD_CX[i], CARD_CY[i], CARD_W, CARD_W)) return i;
    }
    return -1;
  }

  function canDrag(idx) {
    if (!C.active || C.phase !== "shop" || C.closing > 0) return false;
    if (!C.allowChoose || !C.offers[idx]) return false;
    return C.revealT >= REVEAL_FRAMES[idx];
  }

  // 卡对应的完整道具定义（宿主 installItemAt / dndBegin 需要 def 对象）
  function offer(idx) {
    var o = C.offers[idx];
    if (!o) return null;
    var items = dataItems();
    for (var i = 0; i < items.length; i++) if (items[i] && items[i].id === o.id) return items[i];
    return null;
  }

  function covering() {
    return !!(C.active && (C.phase === "doorskip" || C.phase === "closing"));
  }

  /* ------------------------------------------------------------------------------------------
   * 10. 对外状态 / 常量 / 重置 / 注册
   * ---------------------------------------------------------------------------------------- */
  function state() {
    var S = hostState();
    return {
      active: C.active, phase: C.phase, t: C.t,
      door: C.door ? { x: C.door.x, y: C.door.y, alpha: C.door.alpha, initAnim: C.door.initAnim,
        spd: C.door.spd, state: C.door.state, usedKey: C.door.usedKey, openFrame: C.door.openFrame,
        key: C.door.key ? { x: C.door.key.x, y: C.door.key.y, s: C.door.key.s } : null } : null,
      btn: { use: C.btn.use, skip: C.btn.skip },
      offers: C.offers.map(function (o) { return o ? { id: o.id, tier: o.tier } : null; }),
      offerIds: C.offerIds.slice(),
      revealT: C.revealT, revealed: C.revealed.slice(),
      fade: { v: C.fade.v, n: C.fade.n, mode: C.fade.mode, run: C.fade.run },
      closing: C.closing, allowChoose: C.allowChoose,
      aura: { rot: C.aura.rot, alpha: C.aura.alpha, scale: C.aura.scale },
      hover: { use: C.hoverUse, skip: C.hoverSkip, reroll: C.hoverReroll, done: C.hoverDone, card: C.hoverCard },
      stats: {
        opened: C.stats.opened, buys: C.stats.buys, skips: C.stats.skips,
        dones: C.stats.dones, rerolls: C.stats.rerolls, revealed: C.stats.revealed
      },
      scene: S ? S.scene : null,
      keys: (S && S.unqKeys) ? (S.unqKeys.suspicious | 0) : 0,
      shopsHit: S ? (S.shopsHit | 0) : 0,
      rerollsLeft: (S && S.shopRerolls != null) ? (S.shopRerolls | 0) : 0
    };
  }

  function consts() {
    return {
      DOOR: { x: DOOR.x, y: DOOR.y, w: DOOR.w, h: DOOR.h },
      DOOR_BG: { x: DOOR_BG.x, y: DOOR_BG.y, w: DOOR_BG.w, h: DOOR_BG.h },
      DOOR_PROMPT: { x: DOOR_PROMPT.x, y: DOOR_PROMPT.y },
      USE_BTN: { x: USE_BTN.x, y: USE_BTN.y, w: USE_BTN.w, h: USE_BTN.h },
      SKIP_BTN: { x: SKIP_BTN.x, y: SKIP_BTN.y, w: SKIP_BTN.w, h: SKIP_BTN.h },
      LIA: { START_DEL_TIME: LIA_START_DEL_TIME, SPD0: LIA_SPD0, INTERVAL: LIA_INTERVAL, FRIC: LIA_FRIC, STOP: LIA_STOP, ARM_ALARM: DOOR_ARM_ALARM },
      KEY: { START: { x: KEY_START.x, y: KEY_START.y, s: KEY_START.s }, TARGET: { x: KEY_TARGET.x, y: KEY_TARGET.y }, SPD: KEY_SPD, STEP: KEY_STEP },
      DOOR_OPEN_FRAMES: DOOR_OPEN_FRAMES, DOOR_OPEN_ALARM: DOOR_OPEN_ALARM, DOOR_CLOSE_ALARM: DOOR_CLOSE_ALARM, SKIP_DOOR_ALARM: SKIP_DOOR_ALARM,
      BM_BACKER: { x: BM_BACKER.x, y: BM_BACKER.y, w: BM_BACKER.w, h: BM_BACKER.h },
      CARD_CX: CARD_CX.slice(), CARD_CY: CARD_CY.slice(), CARD_W: CARD_W,
      REVEAL_FRAMES: REVEAL_FRAMES.slice(),
      BM_TEXT: { x: BM_TEXT.x, y: BM_TEXT.y, w: BM_TEXT.w, h: BM_TEXT.h, frames: BM_TEXT_FRAMES },
      BM_AURA: { x: BM_AURA.x, y: BM_AURA.y, w: BM_AURA.w, h: BM_AURA.h },
      PICKONE: { x: PICKONE.x, y: PICKONE.y },
      ODDS_BOX: { x: ODDS_BOX.x, y: ODDS_BOX.y, w: ODDS_BOX.w, h: ODDS_BOX.h },
      REROLL_BTN: { x: REROLL_BTN.x, y: REROLL_BTN.y, w: REROLL_BTN.w, h: REROLL_BTN.h },
      DONE_BTN: { x: DONE_BTN.x, y: DONE_BTN.y, w: DONE_BTN.w, h: DONE_BTN.h },
      FADE: { STEP: FADE_STEP, IN_ALARM: FADE_IN_ALARM, MIN: FADE_MIN, MAX: FADE_MAX },
      PRICE: { COMN: PRICE_COMN, RARE: PRICE_RARE },
      CLOSE: { BM: CLOSE_BM_FRAMES, DONE: CLOSE_DONE_FRAMES },
      HOV_PAD: HOV_PAD
    };
  }

  function reset() {
    C = blank();
    return true;
  }

  var api = {
    MOD: MOD, VERSION: VERSION,
    // 入口 / 流程
    openDoor: openDoor,
    skipDoor: skipDoor,
    done: done,
    reroll: reroll,
    onBought: onBought,
    tick: tick,
    draw: draw,
    drawOverlay: drawOverlay,
    // 拖拽 / 命中
    click: click,
    cardIndexAt: cardIndexAt,
    canDrag: canDrag,
    offer: offer,
    covering: covering,
    active: function () { return C.active; },
    inDoor: function () { return C.active && (C.phase === "door" || C.phase === "doorskip"); },
    inShop: function () { return C.active && C.phase === "shop"; },
    hasKey: function () { return hasKey(hostState()); },
    // 状态 / 常量 / 重置
    state: state,
    consts: consts,
    reset: reset,
    // 审计钩子（只读，供 test_blackmarket 断言「抽卡规则与原版一致」，不参与流程）
    _rollOffers: function () { return rollOffers(hostState()); },
    _comnOdds: function () { return comnOdds(hostState()); },
    _pool: function () {
      var out = { comn: [], rare: [], tiers: {} };
      var items = dataItems();
      for (var i = 0; i < items.length; i++) {
        var it = items[i];
        if (!it || !(it.inItemPool === 2 || it.inItemPool === 4)) continue;
        out.tiers[it.id] = it.tier | 0;
        if (it.tier === 0) out.comn.push(it.id);
        else if (it.tier === 1) out.rare.push(it.id);
      }
      return out;
    },
    // NNF.define 生命周期
    setup: function (h) { if (h) NNF.host = h; return true; },
    teardown: function () { return reset(); }
  };

  NNF.blackmarket = api;

  var spec = {
    name: MOD,
    version: VERSION,
    requires: "core>=1.0.0 <2.0.0",
    setup: function (h) { if (h) NNF.host = h; return true; },
    teardown: function () { return reset(); },
    api: api
  };
  if (typeof NNF.define === "function") NNF.define(MOD, spec);
  else {
    NNF.modules = NNF.modules || {};
    NNF.modules[MOD] = spec;
    if (NNF.host) api.setup(NNF.host);
  }
})(window.NNF);
