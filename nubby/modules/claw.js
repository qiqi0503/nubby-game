/* ============================================================================================
 * claw.js — 爪机轮（Claw Machine · TIMELINE type 6 = 第 15 / 55 轮）1:1 复刻
 *
 * 原版事实来源（反编译 /tmp/nnf_dump/CodeEntries/，逐行读过；行号为对应脚本文件内行号）：
 *   - gml_GlobalScript_scr_GiveClawMachine.gml:1-35   入口：8 个对象坐标 / depth / 淡入 / PauseGame
 *   - gml_Object_obj_ClawMachineMGMT_Create_0.gml:1-127  胶囊池 / 三套布局 / 钥匙位 / 概率
 *   - gml_Object_obj_ClawMachineMGMT_Step_0.gml:1-74    CMAlp 淡入淡出 + 每帧透传给子对象
 *   - gml_Object_obj_ClawMachineMGMT_Alarm_0/4/Destroy/Draw (±)  淡出切换 / 退出销毁序列 / 背景
 *   - gml_Object_obj_CMClaw_Step_0.gml:1-190            6 状态抓取机 + 判定
 *   - gml_Object_obj_CMClaw_Draw_0.gml:1-18             选中轮廓 + 链条 + 爪
 *   - gml_Object_obj_CMPlayBtn_*.gml                    6 金币投币按钮（3 态 + alarm 5）
 *   - gml_Object_obj_CMExitBtn_*.gml                    退出按钮（alarm 30 输入门）
 *   - gml_Object_obj_CMGlass/CMDropBox/CMOpenMachine/CMArrowIndic_*.gml
 *   - gml_Object_obj_InteractCapsule_*.gml              开胶囊 + 奖品池（Destroy_0 按 ChosenCapID）
 *   - gml_Object_obj_CapRewardPrev_*.gml / obj_SkipRewardBtn_*.gml / obj_CapInfoBox_*.gml
 *   - gml_Object_obj_Unq_SuspiciousKey_Create_0/Alarm_0  钥匙唯一获取路径
 *   - gml_Object_obj_LvlMGMT_Alarm_8.gml:20-23          case 6: scr_GiveClawMachine(); ShopsHit += 1
 *
 * 职责边界：
 *   - 本模块只接管 TIMELINE type 6（一局 2 次：第 15 / 55 轮）。其余轮次不碰。
 *   - ShopsHit 的 +1 写在宿主 enterRound()（原版同一处 case 6），本模块不重复加。
 *   - 黑市（obj_BMLock / UseBMKeyBtn）P1 未落地：本模块只产出钥匙并记在 S.unqKeys，
 *     「下一商店轮用钥匙开黑市」留给黑市模块（见报告「未证/偏差」）。
 *
 * 宿主接线（index.html 5 行，全部带【爪机】注释）：
 *   <script src="modules/claw.js"></script>
 *   enterRound() 里 type===6 → S.shopsHit += 1; NNF.claw.start(S)
 *   stepFrame()  里 → NNF.claw.tick()
 *   draw()       里 → NNF.claw.draw({ctx,art,bmp,sheet,sfx,item,perk,measure})
 *   startGame()  里 → NNF.claw.reset()
 * ============================================================================================ */
(function (NNF) {
  "use strict";
  if (!NNF) return;

  var MOD = "claw";
  var VERSION = "1.0.0";

  /* ------------------------------------------------------------------------------------------
   * 1. 原版常量（每条标出处）
   * ---------------------------------------------------------------------------------------- */
  var PRICE = 6;                       // obj_CMPlayBtn_Create_0.gml:3  CMPrice = 6
  var FADE_STEP = 0.1;                 // MGMT_Step_0.gml:6/10      CMAlp ±= 0.1
  var ALP_MIN = -0.1;                  // MGMT_Step_0.gml:7/11      clamp(-0.1, 1.1)
  var ALP_MAX = 1.1;
  var FADE_IN_FRAMES = 15;             // scr_GiveClawMachine.gml:22 alarm_set(0, 15)
  var PLAY_ALARM = 5;                  // obj_CMPlayBtn_Step_0.gml:31 alarm_set(0, 5)
  var EXIT_INPUT_ALARM = 30;           // obj_CMExitBtn_Create_0.gml:4 alarm_set(0, 30)
  var DROP_SPD = 6;                    // obj_CMClaw_Create_0.gml:4  ClawDropSpd = 6
  var RETURN_SPD = 4;                  // obj_CMClaw_Create_0.gml:5  ClawReturnSpd = 4
  var CLAW_X_MIN = 769, CLAW_X_MAX = 1137;   // obj_CMClaw_Step_0.gml:8/118
  var CLAW_Y_MIN = 583, CLAW_Y_MAX = 773;    // obj_CMClaw_Step_0.gml:58/89
  var GRAB_ALARM = 100;                // obj_CMClaw_Step_0.gml:33  alarm_set(1, 100)
  var DROP_ALARM = 25;                 // obj_CMClaw_Step_0.gml:127 alarm_set(0, 25)
  var CAPSULE_DROP_Y = 795;            // obj_CMClaw_Step_0.gml:155 y <= 795
  var CAP_TELL_TOP = 20;               // obj_CMClaw_Step_0.gml:13  bbox_top + 20
  var CAP_TELL_PAD = 10;               // obj_CMClaw_Step_0.gml:15  bbox_left + 10 / right - 10
  var SCAN_DEPTH = 250;                // obj_CMClaw_Step_0.gml:18  for i < 250
  var GOLDEN_CAP_COIN_MAX = 10;        // MGMT_Create_0.gml:5  GoldenCapCoinMax = 10
  var SKIP_HOLD = 12;                  // obj_SkipRewardBtn_Step_0.gml:24 clamp(0, 12)
  var SKIP_HOLD_STEP = 0.5;            // obj_SkipRewardBtn_Step_0.gml:23 SkipSafetyTimer += 0.5
  var INFO_X = 685, INFO_Y = 334;      // obj_CMOpenMachine_Step_0.gml:20
  var PRIZE_BG_X = 947, PRIZE_BG_Y = 675;    // obj_CMOpenMachine_Step_0.gml:19
  var INTERACT_X = 1129, INTERACT_Y = 894;   // obj_CMOpenMachine_Step_0.gml:16
  var INTERACT_TAR_X = 936, INTERACT_TAR_Y = 760;  // obj_InteractCapsule_Create_0.gml:3-4
  var SKIP_BTN_X = 736, SKIP_BTN_Y = 931;    // obj_InteractCapsule_Destroy_0.gml:17
  var OPEN_X = 1150, OPEN_Y = 891;     // obj_CMClaw_Step_0.gml:167
  var ARROW_X = 1041, ARROW_Y = 885;   // obj_CMClaw_Step_0.gml:164
  var MGMT_BG_X = 947, MGMT_BG_Y = 675;      // MGMT_Draw_0.gml:2

  /* 8 个场景对象坐标（scr_GiveClawMachine.gml:24-31，depth 已并入 drawOrder） */
  var POS = {
    exit:      [1139, 464],
    machine:   [936, 733],
    glass:     [935, 668],
    claw:      [1137, 605],
    playSign:  [1120, 352],
    playBtn:   [938, 897],
    grabTxt:   [841, 387],
    dropBox:   [1120, 778]
  };

  /* 贴图尺寸（data.win sprite 表实测；origin = w/2, h/2） */
  var DIM = {
    bg: [682, 808], machine: [535, 461], glass: [512, 328], claw: [74, 56],
    clawBase: [14, 8], clawChain: [4, 4], playBtn: [159, 104], exitBtn: [129, 65],
    dropBox: [142, 107], openMachine: [125, 98], arrow: [86, 49],
    grabATron: [381, 143], playSign: [176, 120], capsule: [100, 100],
    capsuleLrg: [255, 245], selOutline: [100, 100], capOpenFx: [255, 245],
    infoBox: [24, 24], prizeBG: [682, 808], skipBtn: [153, 65],
    rewardS1: [99, 99], rewardS2: [127, 144], rewardS3: [147, 89], rewardS4: [83, 124],
    goldCoinLrg: [56, 60], unqKey: [96, 96], takeArrow: [27, 46],
    // 稀有边框：UTMT spr_RareBordCap/UltraRareBordCap 131×132，Perk 版 161×182
    rarebordcap: [131, 132], ultrararebordcap: [131, 132],
    perkrarebordcap: [161, 182], perkultrararebordcap: [161, 182]
  };
  /* obj_CMGlass bbox（data.win: origin 256,164 / margins L52 T12 R511 B327）
     ⇒ bbox_left = x-256+52, bbox_right = x-256+511, bbox_top = y-164+12 */
  var GLASS_BBOX = { left: 52 - 256, right: 511 - 256, top: 12 - 164, bottom: 327 - 164 };
  /* obj_CMClaw bbox（origin 37,28 / margins L19 T1 R54 B55） */
  var CLAW_BBOX = { left: 19 - 37, right: 54 - 37, top: 1 - 28, bottom: 55 - 28 };
  /* obj_ParCapsule 子对象 bbox（origin 50,50 / margins L1 T2 R98 B99） */
  var CAP_BBOX = { left: 1 - 50, right: 98 - 50, top: 2 - 50, bottom: 99 - 50 };

  /* 三套布局（obj_ClawMachineMGMT_Create_0.gml:63-113，CapLayoutX/Y[0..6]） */
  var LAYOUTS = [
    [[748, 786], [807, 801], [928, 801], [1018, 808], [770, 736], [869, 758], [960, 751]],
    [[766, 793], [848, 801], [937, 801], [1025, 801], [777, 731], [872, 759], [968, 734]],
    [[789, 793], [866, 801], [945, 795], [1025, 793], [836, 725], [903, 743], [998, 720]]
  ];

  /* 胶囊定义（obj_ClawMachineMGMT_Create_0.gml:17-36 + 本地化 CSV） */
  var CAPSULES = [
    { id: 0, key: "KeyEvil",  obj: "obj_Capsule_KeyEvil",  name: "The Key-Capsule (Evil):",
      theme: 153,     lrg: "capsule_keyevil_lrg_0.png",  spr: "capsule_keyevil_0.png",
      desc: "Receive a suspicious key...\nSuspicious key: On the next shop turn, you will gain access to the black market." },
    { id: 1, key: "KeyCheap", obj: "obj_Capsule_KeyCheap", name: "The Key-Capsule (Cheap):",
      theme: 2062879, lrg: "capsule_keycheap_lrg_0.png", spr: "capsule_keycheap_0.png",
      desc: "Receive a plastic key...\nPlastic key: On the next shop turn, you will gain access to the bargain bin." },
    { id: 2, key: "Mystery",  obj: "obj_Capsule_Mystery",  name: "The Mystery Capsule:",
      theme: 6684876, lrg: "capsule_mystery_lrg_0.png",  spr: "capsule_mystery_0.png",
      desc: "" },
    { id: 3, key: "Golden",   obj: "obj_Capsule_Golden",   name: "The Golden Capsule:",
      theme: 23782,   lrg: "capsule_golden_lrg_0.png",   spr: "capsule_golden_0.png",
      desc: "Gives 1 to 10 coins." }
  ];
  /* 默认概率（MGMT_Create_0.gml:6-9）；有 obj_CH8Manager 时 95/0/5/0（:10-16）。
     灰盒无章节管理器 ⇒ 恒用默认。 */
  var MYSTERY_ODDS = [85, 8, 5, 2];

  /* 文案（本地化 CSV 原串） */
  var TXT = {
    playEnabled:  "Play " + PRICE,
    playDisabled: "Play " + PRICE,
    exit: "Exit",
    play2win: "PLAY\nTo Win!",
    openDir: "Click on the capsule to open it!",
    itemDir: "Click on the prize to drag and drop it into your inventory!",
    otherDir: "Click on the prize to take it!",
    rewardPart: "Whoa! You got:",
    cap0: "+1 Suspicious Key!",
    cap1: "+1 Plastic Key!",
    cap2Item: "+1 common item: (",
    cap2Perk: "+1 common perk: (",
    cap3Item: "+1 rare item: (",
    cap3Perk: "+1 rare perk: (",
    cap5Item: "+1 ULTRA RARE item: (",
    cap6Perk: "+1 ULTRA RARE perk: (",
    cap3Coins: "+{a} coins!"
  };

  /* ------------------------------------------------------------------------------------------
   * 2. 宿主状态 / RNG / 工具
   * ---------------------------------------------------------------------------------------- */
  function hostState() {
    var h = NNF.host;
    return (h && h.state) ? h.state : null;
  }
  function rnd() {
    var h = NNF.host;
    if (h && h.rng && typeof h.rng.next === "function") {
      var v = h.rng.next();
      if (typeof v === "number" && isFinite(v)) return v;
    }
    return Math.random();
  }
  function irandom(n) { return Math.floor(rnd() * (n + 1)); }                       // GM irandom(n): 0..n
  function irandomRange(a, b) { return a + Math.floor(rnd() * (b - a + 1)); }       // GM irandom_range
  function choose() { return arguments[Math.floor(rnd() * arguments.length)]; }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function deep(o) { return JSON.parse(JSON.stringify(o)); }

  function rectHit(box, x, y) {
    return x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
  }
  function overlap(a, b) {
    return a.left <= b.right && a.right >= b.left && a.top <= b.bottom && a.bottom >= b.top;
  }
  function capBox(x, y) {
    return { left: x + CAP_BBOX.left, right: x + CAP_BBOX.right, top: y + CAP_BBOX.top, bottom: y + CAP_BBOX.bottom };
  }
  function clawBox(x, y) {
    return { left: x + CLAW_BBOX.left, right: x + CLAW_BBOX.right, top: y + CLAW_BBOX.top, bottom: y + CLAW_BBOX.bottom };
  }
  function boxOf(cx, cy, w, h) {
    return { left: cx - w / 2, right: cx + w / 2, top: cy - h / 2, bottom: cy + h / 2 };
  }

  /* 鼠标（灰盒：S.mouse + S.mouseDown == global.Cursor / B_Press） */
  function cursor() {
    var S = hostState();
    if (S && S.mouse) return { x: S.mouse.x, y: S.mouse.y };
    return { x: -9999, y: -9999 };
  }
  function held() {
    var S = hostState();
    return !!(S && S.mouseDown);
  }

  /* ------------------------------------------------------------------------------------------
   * 3. 状态容器（每个 GM 实例一个子对象；GM alarm 用倒计时字段表示，-1 = 未挂）
   * ---------------------------------------------------------------------------------------- */
  var C = null;

  function blank() {
    return {
      active: false,
      frames: 0,
      // obj_ClawMachineMGMT
      mgmt: { alp: 0, fadeMode: 0, alarm: -1, inSeq: true, dead: false },
      layoutMode: 1, keySlot: 0,
      caps: [],
      chosen: -1,
      // obj_CMClaw
      //   【G25】原版两个独立 alarm：alarm0 = 松爪掉落延迟（25 步，case 4 设、case 5 用），
      //     alarm1 = 下探抓取超时（100 步，case 1 设、case 2 用）。
      //     旧实现把两者挤进同一个 alarm 字段 ⇒ 快速抓到时残留的抓取计时会让胶囊在投递口上方
      //     悬停上百帧（G25「胶囊不跟手」的实测根因）。这里按原版拆成 alarm(0) / grabAlarm(1)。
      claw: { state: 0, x: POS.claw[0], y: POS.claw[1], sel: -1, alarm: -1, grabAlarm: -1,
              tell: false, tarTell: -1, tellAlp: 0, playedFunny: false, dead: false, gone: false },
      // obj_CMPlayBtn
      play: { state: 0, alarm: -1, vis: true, frame: 1 },
      // obj_CMExitBtn
      exitBtn: { tick: false, allowed: false, alarm: EXIT_INPUT_ALARM, vis: true, frame: 0 },
      // obj_CMGlass
      glass: { frame: 1 },
      // obj_CMDropBox
      drop: { depthOff: 0 },
      // obj_CMOpenMachine / obj_CMArrowIndic
      open: null,
      arrow: null,
      // obj_InteractCapsule / obj_PrizeBG / obj_CapInfoBox
      interact: null,
      prize: null,
      info: null,
      // obj_CapRewardPrev / obj_SkipRewardBtn
      reward: null,
      skip: null,
      // 粒子（scr_Part_* 的极简等价物：只影响观感，不影响逻辑）
      parts: [],
      // 钥匙存量（原版 obj_UnqItemMGMT.UnqItem）
      unq: { suspicious: 0, plastic: 0 },
      grants: [],
      unplaced: 0,
      // 输入边沿（B_PressDown 等价物）
      prevDown: false,
      spend: 0
    };
  }
  C = blank();

  /* ------------------------------------------------------------------------------------------
   * 4. 场景进入 / 退出（scr_GiveClawMachine.gml + MGMT_Alarm_4）
   * ---------------------------------------------------------------------------------------- */
  function start(S) {
    if (!S) S = hostState();
    if (!S) return false;
    if (C.active) return true;                 // 已在爪机场景（重复调用不重建；原版 PauseGame 守卫）
    C = blank();
    C.active = true;
    C.mgmt.alarm = FADE_IN_FRAMES;             // scr_GiveClawMachine.gml:22
    // 胶囊池（MGMT_Create_0.gml:37-46 / 114-126）
    C.layoutMode = choose(1, 2, 3);
    C.keySlot = choose(0, 1, 2, 3);
    var normalList = [2, 3];                   // NormalCapList = [2] + (无 SV9Manager) 3
    var lay = LAYOUTS[C.layoutMode - 1];
    for (var i = 0; i < 6; i++) {
      var id = (i === C.keySlot) ? 0 : normalList[irandom(normalList.length - 1)];
      C.caps.push({ id: id, x: lay[i][0], y: lay[i][1], sx: 1, sy: 1, drop: false, taken: false,
                    depthOff: 0 });
    }
    if (!S.unqKeys) S.unqKeys = { suspicious: 0, plastic: 0 };   // 钥匙存量（跨轮持久，startGame 由 reset 清）
    C.unq = S.unqKeys;
    S.scene = "claw";
    sfxPlay("au_ClawMachineInit");
    return true;
  }

  /* 退出（obj_CMExitBtn_Step_0.gml:24-32 → alarm 15 → MGMT_Alarm_4 销毁序列） */
  function exitToAim(S) {
    if (!S) S = hostState();
    C.mgmt.inSeq = false;
    if (S) { S.scene = "aim"; }
    C.active = false;
    C.mgmt.dead = true;
  }

  /* ------------------------------------------------------------------------------------------
   * 5. 每帧（顺序按 GM depth 从后到前 = MGMT → PlayBtn → ExitBtn → Claw → OpenMachine →
   *          Arrow → Interact → PrizeBG → CapInfoBox → Reward → Skip）
   * ---------------------------------------------------------------------------------------- */
  function tick() {
    if (!C.active) return;
    var S = hostState();
    if (!S) return;
    if (S.scene !== "claw") { C.active = false; return; }   // 宿主离开了场景（如读档）
    C.frames += 1;
    var cur = cursor();
    var down = held();
    var downEdge = down && !C.prevDown;

    tickMgmtFade();
    if (C.mgmt.dead) { C.prevDown = down; return; }
    tickPlayBtn(S, cur, down);
    tickExitBtn(S, cur, down);
    tickClaw(S, cur, down);
    tickOpenMachine(S, cur, down, downEdge);
    tickArrow();
    tickInteract(S, cur, down);
    tickPrizeBG();
    tickInfoBox();
    tickReward(S, cur, down);
    tickSkip(S, cur, down, downEdge);
    stepParts();
    C.prevDown = down;
  }

  /* --- obj_ClawMachineMGMT Step_0.gml:1-18 --- */
  function tickMgmtFade() {
    var m = C.mgmt;
    if (m.alarm > 0) {
      if (m.fadeMode === 0) {
        m.alp = clamp(m.alp + FADE_STEP, ALP_MIN, ALP_MAX);
      } else {
        m.alp = clamp(m.alp - FADE_STEP, ALP_MIN, ALP_MAX);
        if (m.alp <= 0) { m.alp = 0; m.alarm4 = 1; }          // Step_0.gml:12-15 alarm_set(4, 1)（浮点累减用 <=0）
      }
      m.alarm -= 1;
      if (m.alarm === 0) {
        m.alarm = -1;
        m.fadeMode = (m.fadeMode === 0) ? 1 : 0;             // Alarm_0.gml:1-9
      }
    } else if (m.alarm4) {
      m.alarm4 -= 1;
      if (m.alarm4 <= 0) {                                  // MGMT_Alarm_4.gml:16-42 销毁序列
        m.alarm4 = 0;
        C.mgmt.alp = 0;
        exitToAim(hostState());
      }
    }
    // CMAlp 透传给 8 个子对象（Step_0.gml:19-74）：绘制时统一乘 alp，无需逐个写字段
  }

  /* --- obj_CMPlayBtn --- */
  function tickPlayBtn(S, cur, down) {
    var p = C.play;
    if (!p.vis) {                                            // sprite_index = -1（Alarm_0:15）
      if (p.alarm > 0) {
        p.alarm -= 1;
        if (p.alarm === 0) {
          p.alarm = -1;
          p.frame = 3;
          p.state = 2;
          C.glass.frame = 0;                                 // Alarm_0:5  玻璃关闭
          if (!C.claw.dead && !C.claw.gone) C.claw.state = 1; // Alarm_0:9  爪机进入瞄准态
          C.exitBtn.vis = false;                             // Alarm_0:11-14 退出键同帧隐藏
        }
      }
      return;
    }
    // Step_0.gml:1-4 —— 胶囊全抓完 ⇒ State=2（不可再投币）
    if (!capsAlive()) p.state = 2;
    if (p.state !== 2) {
      if (p.alarm === -1) {
        if ((S.money | 0) >= PRICE) { p.state = 1; p.frame = 0; }
        else {
          if (hoverPlay(cur) && down) sfxPlay("au_Quack");
          p.state = 0; p.frame = 1;
        }
        if (p.state === 1 && down && hoverPlay(cur)) {       // Step_0.gml:25-33
          S.money = Math.max(0, (S.money | 0) - PRICE);
          C.spend += PRICE;
          p.alarm = PLAY_ALARM;
          p.vis = false;                                     // Alarm_0 末尾 sprite_index = -1
          C.play.alarmPending = true;
          sfxPlay("au_MoneySound");
        }
      } else {
        p.frame = 2;
        p.alarm -= 1;
        if (p.alarm === 0) {
          p.alarm = -1;
          p.frame = 3;
          p.state = 2;
          C.glass.frame = 0;
          if (!C.claw.dead && !C.claw.gone) C.claw.state = 1;
          C.exitBtn.vis = false;                             // playBtn 隐藏时退出键同帧隐藏（Alarm_0:11-14）
        }
      }
    } else {
      p.frame = 3;
    }
  }
  function hoverPlay(cur) {
    if (!C.play.vis) return false;
    return rectHit(boxOf(POS.playBtn[0], POS.playBtn[1], DIM.playBtn[0], DIM.playBtn[1]), cur.x, cur.y);
  }

  /* --- obj_CMExitBtn --- */
  function tickExitBtn(S, cur, down) {
    var e = C.exitBtn;
    if (e.alarm > 0) { e.alarm -= 1; if (e.alarm === 0) { e.alarm = -1; e.allowed = true; } }
    // Step_0.gml:1-8 —— 爪机不在待机态 / 有奖品界面 ⇒ 禁用
    var disabled = false;
    if (!C.claw.dead && !C.claw.gone && C.claw.state !== 0) disabled = true;
    if (C.prize) disabled = true;
    if (disabled) { e.frame = 0; return; }
    if (!e.tick) {
      e.frame = 0;
      if (e.vis && hoverExit(cur)) {
        e.frame = 1;
        if (down && e.allowed) {
          e.tick = true;
          // Step_0.gml:22-33 —— 淡出（CMFadeMode=1 ⇒ CMAlp 递减到 0 后 Alarm_4 销毁）
          if (C.mgmt.alarm === -1) { C.mgmt.fadeMode = 1; C.mgmt.alarm = FADE_IN_FRAMES; }
          C.mgmt.inSeq = false;
        }
      }
    } else {
      e.frame = 1;
    }
  }
  function hoverExit(cur) {
    if (!C.exitBtn.vis) return false;
    return rectHit(boxOf(POS.exit[0], POS.exit[1], DIM.exitBtn[0], DIM.exitBtn[1]), cur.x, cur.y);
  }

  /* --- obj_CMClaw Step_0.gml:1-190 --- */
  function tickClaw(S, cur, down) {
    var w = C.claw;
    w.tarTell = -1;
    w.tell = false;
    if (w.dead || w.gone) return;
    switch (w.state) {
      case 1: {                                              // 瞄准
        w.x = Math.round(w.x + (cur.x - w.x) / 5);
        w.x = clamp(w.x, CLAW_X_MIN, CLAW_X_MAX);
        w.tellAlp = clamp(w.tellAlp - 0.1, 0, 1);
        var gx = POS.glass[0], gy = POS.glass[1];
        var gLeft = gx + GLASS_BBOX.left, gRight = gx + GLASS_BBOX.right, gTop = gy + GLASS_BBOX.top;
        if (cur.y >= gTop + CAP_TELL_TOP && cur.x > gLeft + CAP_TELL_PAD && cur.x < gRight - CAP_TELL_PAD) {
          w.tell = true;
          var cb = clawBox(w.x, w.y);
          for (var i = 0; i < SCAN_DEPTH; i++) {
            var hit = capAtRect(cb.left, cb.right, w.y + i + CLAW_BBOX.top, w.y + i + CLAW_BBOX.bottom);
            if (hit) { w.tarTell = hit.id; break; }
          }
          w.tellAlp = clamp(w.tellAlp + 0.2, 0, 1);
          if (down) {                                        // Step_0.gml:28-35
            w.state = 2;
            w.alarm = -1;                                     // alarm0 是掉落计时：每次新抓取复位（原版两者的独立性）
            if (w.grabAlarm === -1) w.grabAlarm = GRAB_ALARM;   // alarm_set(1, 100)（原版 alarm1）
          }
        }
        break;
      }
      case 2: {                                              // 下探
        if (w.grabAlarm > 0) {
          w.grabAlarm -= 1;
          var nb = clawBox(w.x, w.y + DROP_SPD);
          if (!capAtRect(nb.left, nb.right, nb.top, nb.bottom)) {
            w.y = clamp(w.y + DROP_SPD, CLAW_Y_MIN, CLAW_Y_MAX);
            if (w.y === CLAW_Y_MAX && !w.playedFunny) {      // Step_0.gml:59-67 什么都没抓到
              w.playedFunny = true;
              tonyEmote("IdleWeird", 10);
              sfxPlay("au_Fart");
            }
          } else {
            var got = capAtRect(nb.left, nb.right, nb.top, nb.bottom);   // Step_0.gml:71-73
            w.sel = got.idx;
            C.chosen = got.cap.id;
            w.state = 3;
          }
          if (w.grabAlarm === 0) {                           // 100 帧没碰到 ⇒ 空手（Step_0.gml:76-82）
            w.grabAlarm = -1;
            w.playedFunny = false;
            w.sel = -1;
            C.chosen = -1;
            w.state = 3;
          }
        }
        break;
      }
      case 3: {                                              // 上升
        w.playedFunny = false;
        var cap = selCap();
        w.y = clamp(w.y - DROP_SPD, CLAW_Y_MIN, CLAW_Y_MAX);
        if (cap) {
          cap.x = w.x;
          cap.y = w.y + DIM.claw[1] / 2;                     // Step_0.gml:91
        }
        if (w.y === CLAW_Y_MIN) {
          if (cap && C.drop.depthOff === 0) C.drop.depthOff = -1;   // Step_0.gml:95-98 depth -= 1
          w.state = 4;
        }
        break;
      }
      case 4: {                                              // 横移回 (1137, 605)
        var cap4 = selCap();
        w.x = clamp(w.x + RETURN_SPD, CLAW_X_MIN, CLAW_X_MAX);
        if (cap4) { cap4.x = w.x; cap4.y = w.y + DIM.claw[1] / 2; cap4.depthOff = 1; }
        if (w.x === CLAW_X_MAX) {
          w.alarm = DROP_ALARM;                               // Step_0.gml:124-129 alarm_set(0, 25)（恒为 -1 ⇒ 必设）
          w.state = 5;
        }
        break;
      }
      case 5: {                                              // 松爪 / 掉落到投递口
        if (w.alarm > 0) { w.alarm -= 1; if (w.alarm === 0) w.alarm = -1; }
        if (w.alarm !== -1) break;
        var cap5 = selCap();
        if (cap5) {
          if (cap5.y <= CAPSULE_DROP_Y) {                     // Step_0.gml:155-160
            cap5.y += DROP_SPD;
            cap5.sx = Math.max(0.3, cap5.sx - 0.02);
            cap5.sy = Math.max(0.3, cap5.sy - 0.02);
          } else {                                           // Step_0.gml:162-174 进投递口
            w.sel = -1;
            C.arrow = { x: ARROW_X, y: ARROW_Y, t: 0, originX: ARROW_X, alpha: 0 };
            w.state = 6;
            C.open = { x: OPEN_X, y: OPEN_Y, alarm: 5, sparkle: choose(5, 8, 15), frame: 0, alpha: 1 };
            w.dead = true;                                   // instance_destroy()（爪机自毁）
            C.drop.depthOff = 0;
            C.glass.frame = 1;
            cap5.taken = true;
          }
        } else {                                             // Step_0.gml:178-184 空手归还
          w.sel = -1;
          w.alarm = -1;                                      // 掉落计时清零，避免污染下一次抓取
          C.play.state = 0;
          C.play.frame = 1;
          C.play.vis = true;
          C.play.alarm = -1;
          C.glass.frame = 1;
          C.exitBtn.vis = true;
          C.exitBtn.frame = 0;
          w.state = 0;
        }
        break;
      }
      case 6: break;
      default: break;
    }
  }
  function selCap() {
    if (C.claw.sel == null || C.claw.sel < 0) return null;
    var c = C.caps[C.claw.sel];
    return (c && !c.taken) ? c : null;
  }
  function capsAlive() {
    for (var i = 0; i < C.caps.length; i++) if (!C.caps[i].taken) return true;
    return false;
  }
  /* instance_place 等价：返回第一个与给定 bbox 相交的胶囊 */
  function capAtRect(left, right, top, bottom) {
    var probe = { left: left, right: right, top: top, bottom: bottom };
    for (var i = 0; i < C.caps.length; i++) {
      var c = C.caps[i];
      if (c.taken) continue;
      if (overlap(probe, capBox(c.x, c.y))) return { idx: i, cap: c };
    }
    return null;
  }

  /* --- obj_CMOpenMachine --- */
  function tickOpenMachine(S, cur, down, downEdge) {
    var o = C.open;
    if (!o) return;
    if (o.alarm > 0) { o.alarm -= 1; if (o.alarm === 0) o.alarm = -1; }
    o.sparkle -= (o.sparkle > 0) ? 1 : 0;
    if (o.sparkle === 0) { o.sparkle = choose(3, 8, 12); }    // Alarm_1:1-3
    if (C.claw.state !== 6) return;                           // Step_0.gml:4-6
    o.frame = 1;
    if (o.alarm !== -1) return;
    if (rectHit(boxOf(o.x, o.y, DIM.openMachine[0], DIM.openMachine[1]), cur.x, cur.y) && down) {
      // Step_0.gml:9-23 —— 建 obj_InteractCapsule / obj_PrizeBG / obj_CapInfoBox
      sfxPlay("au_ButtonPress");
      C.arrow = null;
      C.claw.state = 0;
      C.claw.gone = true;
      var id = C.chosen;
      var capDef = CAPSULES[(id >= 0) ? id : 2];
      C.interact = {
        x: INTERACT_X, y: INTERACT_Y, sx: 0.25, sy: 0.25,
        tarX: INTERACT_TAR_X, tarY: INTERACT_TAR_Y, alarm: 25,
        drawFx: false, fxAlp: 0, reveal: false, alarm1: -1, alarm2: -1, dead: false
      };
      C.prize = { alpha: 0, alarm: 10 };
      C.info = { alpha: 0, alarm: 10, switchIn: 0, switchOut: 1, text: "",
                 lines: infoLines(capDef), name: capDef.name, desc: capDef.desc, dirText: TXT.openDir };   // Draw_0.gml:2-10
      C.open = null;
      C.play.vis = false;
      C.play.state = 2;
      C.play.frame = 3;
      if (id < 0) { /* 空手点不出奖品：原版没有这条路径，容错处理 */ C.interact = null; C.prize = null; C.info = null; }
    }
  }

  /* --- obj_CMArrowIndic --- */
  function tickArrow() {
    var a = C.arrow;
    if (!a) return;
    a.t += 1;
    if (C.mgmt.alp >= 1) {
      a.alpha = clamp((1 + Math.sin((2 * Math.PI) * (a.t / 100)) + 0.25) * 0.5, 0, 1);
      a.x = a.originX + clamp((1 + Math.sin(Math.PI * (a.t / 10))) * 0.5, 0, 1);
    }
  }

  /* --- obj_InteractCapsule --- */
  function tickInteract(S, cur, down) {
    var t = C.interact;
    if (!t || t.dead) return;
    if (C.info) t.tarY = infoBottom() + 190;                  // Step_0.gml:1
    if (t.alarm > 0) {
      t.alarm -= 1;
      if (t.x !== t.tarX) { t.x = Math.round(t.x + (t.tarX - t.x) / 10); }
      if (t.y !== t.tarY) { t.y = Math.round(t.y + (t.tarY - t.y) / 10); }
      t.sx = clamp(t.sx + 0.03, 0, 1);
      t.sy = clamp(t.sy + 0.03, 0, 1);
      if (t.alarm === 0) t.alarm = -1;
      return;
    }
    // Step_0.gml:19-31 —— 点胶囊开箱
    if (rectHit(boxOf(t.x, t.y, DIM.capsuleLrg[0] * t.sx, DIM.capsuleLrg[1] * t.sy), cur.x, cur.y) && down) {
      if (t.alarm1 === -1 && !t.drawFx) {
        sfxPlay("au_PegDelete");
        partBurst(t.x, t.y, 26, "#FFD24D");
        t.alarm1 = 10;
        t.drawFx = true;
      }
    }
    if (t.alarm1 > 0) {
      t.alarm1 -= 1;
      if (t.drawFx) t.fxAlp = clamp(t.fxAlp + 0.1, 0, 1);
      if (t.alarm1 === 0) { t.alarm1 = -1; t.alarm2 = 40; }   // Alarm_1 → alarm_set(2, 40)
    } else if (t.alarm2 > 0) {
      t.alarm2 -= 1;
      if (t.alarm2 === 0) {                                   // Alarm_2:1-3 烟花 + RevealPrize
        t.alarm2 = -1;
        t.reveal = true;
        partBurst(t.x, t.y, 40, capColor(t));
        t.fxAlp = 1;
      }
    }
    if (t.reveal) {
      t.fxAlp = clamp(t.fxAlp - 0.2, 0, 1);
      if (t.fxAlp === 0) {
        t.dead = true;
        onCapsuleOpened(S);                                   // Destroy_0：建奖品卡
      }
    }
  }
  function capColor(t) {
    var c = C.chosen >= 0 ? CAPSULES[C.chosen] : null;
    return c ? "#" + ("000000" + c.theme.toString(16)).slice(-6) : "#FFFFFF";
  }
  function infoBottom() {
    if (!C.info) return INFO_Y;
    return INFO_Y + DIM.infoBox[1] * C.info.lines;
  }

  /* --- obj_PrizeBG --- */
  function tickPrizeBG() {
    var p = C.prize;
    if (!p) return;
    if (p.alarm > 0) { p.alarm -= 1; if (p.alarm === 0) { p.alarm = -1; p.alpha = 1; } }
  }
  /* --- obj_CapInfoBox --- */
  function tickInfoBox() {
    var b = C.info;
    if (!b) return;
    if (b.alarm > 0) {
      b.alarm -= 1;
      if (b.alarm === 0) { b.alarm = -1; b.alpha = 1; }
      return;
    }
    // SwitchOutTextAlp → SwitchInTextAlp 交叉淡化（有奖品卡时切到「Whoa! You got:」）
    if (C.reward) {
      b.switchOut = clamp(b.switchOut - 0.1, 0, 1);
      b.switchIn = clamp(b.switchIn + 0.1, 0, 1);
    }
  }

  /* ------------------------------------------------------------------------------------------
   * 6. 开箱结算 / 奖品池（obj_InteractCapsule_Destroy_0.gml:1-260）
   * ---------------------------------------------------------------------------------------- */
  function onCapsuleOpened(S) {
    var id = C.chosen;
    var cap = CAPSULES[id] || CAPSULES[2];
    C.info.lines = infoLines(cap);
    C.info.name = cap.name;
    C.info.desc = cap.desc;
    var root = { type: 0, giveType: -1, itemId: -1, perkId: -1, coins: 0, tier: 0, text: "" };
    if (id === 0) {                                            // case 0 → 可疑钥匙
      root.type = 4; root.giveType = 0; root.text = TXT.cap0;
      root.backer = "caprewardprev_s4_";
    } else if (id === 1) {                                     // case 1 → 塑料钥匙
      root.type = 4; root.giveType = 1; root.text = TXT.cap1;
      root.backer = "caprewardprev_s4_";
    } else if (id === 2) {                                     // case 2 → 神秘胶囊
      var roll = irandomRange(1, 100);
      var o1 = MYSTERY_ODDS[0], o2 = MYSTERY_ODDS[1], o3 = MYSTERY_ODDS[2], o4 = MYSTERY_ODDS[3];
      var res = "none";
      if (roll <= o1) res = "CommonItem";
      if (roll > o1 && roll <= o1 + o2) res = "CommonPerk";
      if (roll > o1 + o2 && roll <= o1 + o2 + o3) res = "RareItem";
      if (roll > o1 + o2 + o3 && roll <= o1 + o2 + o3 + o4) res = "RarePerk";
      if (res === "CommonItem" || res === "RareItem") {
        var ultra = (res === "RareItem") ? (irandom(10) === 1) : false;   // :143-147 irandom(10)==1
        var tierWanted = (res === "CommonItem") ? 0 : (ultra ? 2 : 1);
        var pick = pickItem(tierWanted);
        root.type = 1; root.giveType = -1; root.tier = tierWanted;
        root.itemId = pick ? pick.id : -1;
        root.backer = "caprewardprev_s1_";
        root.text = (res === "CommonItem") ? (TXT.cap2Item + (pick ? pick.name : "?") + ")")
          : (ultra ? (TXT.cap5Item + (pick ? pick.name : "?") + ")") : (TXT.cap3Item + (pick ? pick.name : "?") + ")"));
      } else if (res === "CommonPerk" || res === "RarePerk") {
        var pUltra = (res === "RarePerk") ? (irandom(10) === 1) : false;
        var ptWanted = (res === "CommonPerk") ? 0 : (pUltra ? 2 : 1);
        var ppick = pickPerk(ptWanted);
        root.type = 2; root.giveType = 2; root.tier = ptWanted;
        root.perkId = ppick ? ppick.id : -1;
        root.backer = "caprewardprev_s2_";
        root.text = (res === "CommonPerk") ? (TXT.cap2Perk + (ppick ? ppick.name : "?") + ")")
          : (pUltra ? (TXT.cap6Perk + (ppick ? ppick.name : "?") + ")") : (TXT.cap3Perk + (ppick ? ppick.name : "?") + ")"));
      } else {
        root.type = 5; root.text = "";                          // 概率边界（理论不可达）
      }
    } else {                                                   // case 3 → 金币
      var amt = irandomRange(1, GOLDEN_CAP_COIN_MAX);           // Destroy_0.gml:252
      root.type = 3; root.giveType = 3; root.coins = amt;
      root.backer = "caprewardprev_s3_";
      root.text = "+" + amt + " coins!";
    }
    // 卡片落点：钥匙 -15；普通/稀有道具 -40；Perk 0；金币 -40（InteractCapsule_Destroy_0.gml:12/20/76/111/141/199/253）
    var _dy = (root.type === 4) ? -15 : ((root.type === 3) ? -40 : ((root.type === 1) ? -40 : 0));
    C.reward = {
      x: C.interact ? C.interact.x : INTERACT_TAR_X,
      y: (C.interact ? C.interact.y : INTERACT_TAR_Y) + _dy,
      originX: C.interact ? C.interact.x : INTERACT_TAR_X,
      alpha: 0, alarm: 1, accepted: false, accepted0: false, backer: root.backer,
      type: root.type, giveType: root.giveType, itemId: root.itemId, perkId: root.perkId,
      coins: root.coins, tier: root.tier, text: root.text, rare: -1, rareDim: null, hover: false
    };
    C.skip = { alpha: 0, alarm: 10, hold: 0, skipped: false, down: false, frame: 0 };
    if (C.info) C.info.text = root.text;
    if (root.tier === 1) { C.reward.rare = (root.type === 2) ? "perkrarebordcap_0.png" : "rarebordcap_0.png"; C.reward.rareDim = (root.type === 2) ? DIM.perkrarebordcap : DIM.rarebordcap; }
    if (root.tier === 2) { C.reward.rare = (root.type === 2) ? "perkultrararebordcap_0.png" : "ultrararebordcap_0.png"; C.reward.rareDim = (root.type === 2) ? DIM.perkultrararebordcap : DIM.ultrararebordcap; }
    sfxPlay(root.type === 4 ? "au_FireworkExplode" : "au_FireworkExplode");
  }

  function itemPool() {
    var h = NNF.host;
    var list = (h && h.data && h.data.ITEMS) ? h.data.ITEMS : [];
    return list;
  }
  function pickItem(tier) {
    var pool = itemPool();
    var cand = [];
    for (var i = 0; i < pool.length; i++) {
      var it = pool[i];
      if (!it) continue;
      if ((it.tier | 0) !== tier) continue;
      if (it.inItemPool === 1 || it.inItemPool === 4) cand.push(it);   // Destroy_0.gml:84
    }
    if (!cand.length) return null;
    return cand[irandom(cand.length - 1)];
  }
  function perkDefs() {
    var ext = NNF.perks && NNF.perks.ext;
    var m = ext && ext.defs;
    if (m) return Object.keys(m).map(function (k) { return m[k]; }).filter(function (d) { return d && d.inPool; });
    var h = NNF.host;
    var list = (h && h.data && h.data.PERKS) ? h.data.PERKS : [];
    return list.filter(function (p) { return p && (p.id | 0) > 0; });
  }
  function pickPerk(tier) {
    var pool = perkDefs();
    var cand = pool.filter(function (d) { return (d.tier | 0) === tier; });
    if (!cand.length) cand = pool;
    if (!cand.length) return null;
    return cand[irandom(cand.length - 1)];
  }

  /* --- obj_CapRewardPrev Step_0.gml --- */
  function tickReward(S, cur, down) {
    var r = C.reward;
    if (!r) return;
    if (r.alarm > 0) { r.alarm -= 1; if (r.alarm === 0) { r.alarm = -1; r.alpha = 1; } return; }
    if (r.accepted) {                                          // AltAcceptReward 分支（Step_0.gml:223-328）
      r.accepted0 = true;
      grantReward(S, r);
      if (C.info) { C.info.alpha = Math.max(0, C.info.alpha - 0.1); }
      if (C.prize) C.prize.alpha = Math.max(0, C.prize.alpha - 0.1);
      if (C.skip) C.skip.alpha = Math.max(0, C.skip.alpha - 0.1);
      r.alpha = Math.max(0, r.alpha - 0.1);
      if (r.alpha <= 0) {
        r.alpha = 0;
        C.reward = null; C.skip = null; C.info = null; C.prize = null;
        C.play.state = 0; C.play.frame = 1;
        C.play.vis = capsAlive();
        C.exitBtn.vis = true;
        C.exitBtn.frame = 0;
      }
      return;
    }
    if (r.alpha !== 1) return;
    var over = rectHit(boxOf(r.x, r.y, rewardDim(r)[0], rewardDim(r)[1]), cur.x, cur.y);
    r.hover = over;                                            // Step_0.gml:7-10 PrevBackerImgInd = 悬停 ? 1 : 0
    if (over && down) { r.accepted = true; }                   // Step_0.gml:210-221
  }

  function grantReward(S, r) {
    if (!r || r.grantedOnce) return;
    r.grantedOnce = true;
    var rec = { type: r.type, giveType: r.giveType, itemId: r.itemId, perkId: r.perkId,
                coins: r.coins, ok: false, round: S.round };
    if (r.type === 4) {                                        // 钥匙（PrevRewGiveType 0/1）
      if (r.giveType === 0) { C.unq.suspicious += 1; }
      else { C.unq.plastic += 1; }
      rec.ok = true;
      partBurst(r.x, r.y + 20, 20, "#FFFFFF");
      sfxPlay("au_FireworkExplode");
    } else if (r.type === 1) {                                 // 道具（拖入背包的等价：直接装入）
      var h = NNF.host;
      var def = findItem(r.itemId);
      var inst = (h && h.items && h.items.install && def) ? h.items.install(def) : null;
      if (inst) rec.ok = true; else { C.unplaced += 1; rec.ok = false; }
    } else if (r.type === 2) {                                 // Perk
      var h2 = NNF.host;
      var pdef = findPerk(r.perkId);
      var pinst = (h2 && h2.perks && h2.perks.add && pdef) ? h2.perks.add(pdef) : null;
      if (pinst) rec.ok = true;
    } else if (r.type === 3) {                                 // 金币（obj_GhostCoin × n）
      var maxM = 99;
      S.money = Math.min(maxM, (S.money | 0) + r.coins);
      rec.ok = true;
    }
    C.grants.push(rec);
  }
  function findItem(id) {
    var h = NNF.host;
    var list = (h && h.data && h.data.ITEMS) ? h.data.ITEMS : [];
    for (var i = 0; i < list.length; i++) if (list[i] && (list[i].id | 0) === (id | 0)) return list[i];
    return null;
  }
  function findPerk(id) {
    var pool = perkDefs();
    for (var i = 0; i < pool.length; i++) if ((pool[i].id | 0) === (id | 0)) return pool[i];
    return null;
  }

  /* --- obj_SkipRewardBtn Step_0.gml:1-74 --- */
  function tickSkip(S, cur, down, downEdge) {
    var k = C.skip;
    if (!k) return;
    if (C.reward && C.reward.accepted) return;
    if (k.alarm > 0) {
      k.alarm -= 1;
      k.alpha = clamp(k.alpha + 0.1, 0, 1);
      if (k.alarm === 0) k.alarm = -1;
      return;
    }
    if (k.skipped) {                                           // 跳过 = 不发奖（Step_0.gml:40-70）
      if (C.info) C.info.alpha = Math.max(0, C.info.alpha - 0.1);
      if (C.prize) C.prize.alpha = Math.max(0, C.prize.alpha - 0.1);
      k.alpha = Math.max(0, k.alpha - 0.1);
      if (C.reward) C.reward.alpha = Math.max(0, C.reward.alpha - 0.1);
      if (k.alpha <= 0) {
        k.alpha = 0;
        C.skip = null; C.reward = null; C.info = null; C.prize = null;
        C.play.state = 0; C.play.frame = 1;
        C.play.vis = capsAlive();
        C.exitBtn.vis = true;
        C.exitBtn.frame = 0;
      }
      return;
    }
    var over = rectHit(boxOf(SKIP_BTN_X, SKIP_BTN_Y, DIM.skipBtn[0], DIM.skipBtn[1]), cur.x, cur.y);
    if (over && down) {
      k.hold = clamp(k.hold + SKIP_HOLD_STEP, 0, SKIP_HOLD);
      k.frame = Math.min(11, Math.floor(k.hold));
      if (k.hold >= SKIP_HOLD) { k.skipped = true; sfxPlay("au_ButtonPress"); }
    } else {
      k.hold = 0;
      k.frame = 0;
    }
  }

  /* ------------------------------------------------------------------------------------------
   * 7. 粒子（scr_Part_Amt / scr_Part_ColFireworks 的极简等价物）
   * ---------------------------------------------------------------------------------------- */
  function partBurst(x, y, n, col) {
    var p = 1;
    var h = NNF.host;
    if (h && h.state && typeof h.state.particleLvl === "number") p = h.state.particleLvl;
    var cnt = Math.max(0, Math.round(n * p));
    for (var i = 0; i < cnt; i++) {
      var ang = rnd() * Math.PI * 2, spd = 2 + rnd() * 6;
      C.parts.push({ x: x, y: y, vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd - 2,
                     life: 26 + Math.floor(rnd() * 14), age: 0, col: col, size: 3 + rnd() * 4 });
    }
  }
  function stepParts() {
    for (var i = C.parts.length - 1; i >= 0; i--) {
      var q = C.parts[i];
      q.x += q.vx; q.y += q.vy; q.vy += 0.22; q.vx *= 0.99; q.age += 1;
      if (q.age >= q.life) C.parts.splice(i, 1);
    }
  }

  /* --- 宿主能力薄封装（缺失时静默） --- */
  function sfxPlay(name) {
    var api = C._api;
    if (api && typeof api.sfx === "function") { try { api.sfx(name, 1); } catch (e) { } }
  }
  function tonyEmote(name, frames) {
    var h = NNF.host;
    var b = NNF.bosses;
    if (b && typeof b.tonyEmote === "function") { try { b.tonyEmote(name, frames); } catch (e) { } }
  }

  /* ------------------------------------------------------------------------------------------
   * 8. 绘制（原版 depth 从后到前；alp 统一乘在 mgmt.alp 上 = image_alpha 透传）
   * ---------------------------------------------------------------------------------------- */
  var _api = null;
  function draw(api) {
    if (!C.active) return false;
    if (!api || !api.ctx) return false;
    C._api = api;
    var art = api.art, bmp = api.bmp, ctx = api.ctx;
    if (typeof art !== "function") return false;
    var alp = C.mgmt.alp;
    if (alp <= 0) return false;
    var a = function (name, x, y, w, h, alpha) {
      if (alpha == null) alpha = alp;
      if (alpha <= 0) return false;
      return art(name, x, y, w, h, alpha);
    };

    /* depth 400 —— obj_ClawMachineMGMT_Draw_0.gml:1-3 底板 */
    a("clawmachinebg_0.png", MGMT_BG_X, MGMT_BG_Y, DIM.bg[0], DIM.bg[1]);

    /* depth 399 —— obj_CMDropBox（create 399；抓取中 depth-=1 提前，归还 +1 复原） */
    a("cmdropbox_0.png", POS.dropBox[0], POS.dropBox[1], DIM.dropBox[0], DIM.dropBox[1]);

    /* depth 398 —— 6 个胶囊（obj_Capsule_*，draw_self） */
    for (var i = 0; i < C.caps.length; i++) {
      var c = C.caps[i];
      if (c.taken) continue;
      var spr = CAPSULES[c.id] ? CAPSULES[c.id].spr : CAPSULES[2].spr;
      a(spr, c.x, c.y, DIM.capsule[0] * c.sx, DIM.capsule[1] * c.sy);
    }

    /* depth 395 —— obj_ClawMachine 机身 + obj_GrabATronTxt（spr_GrabATron 7 帧循环） */
    a("clawmachine_0.png", POS.machine[0], POS.machine[1], DIM.machine[0], DIM.machine[1]);
    var gf = frameOf(7, 30);
    a("grabatron_" + gf + ".png", POS.grabTxt[0], POS.grabTxt[1], DIM.grabATron[0], DIM.grabATron[1]);

    /* depth 392 —— obj_PrizeBG（682×808，盖住机身；爪/玻璃/牌子在上层继续可见）
       依据：obj_CMOpenMachine_Step_0.gml:19 depth-2；MGMT 子对象 depth 见 scr_GiveClawMachine.gml:24-31 */
    if (C.prize) a("capprizebg_0.png", PRIZE_BG_X, PRIZE_BG_Y, DIM.prizeBG[0], DIM.prizeBG[1], C.prize.alpha * alp);

    /* depth 394 —— obj_CMOpenMachine / obj_CMArrowIndic / obj_CMClaw(链+基座+爪) / obj_CMExitBtn / obj_CMPlay2WinSign */
    if (C.open) {
      a("cmopenmachine_" + C.open.frame + ".png", C.open.x, C.open.y, DIM.openMachine[0], DIM.openMachine[1]);
    }
    if (C.arrow) {
      a("cmarrowindic_0.png", C.arrow.x, C.arrow.y, DIM.arrow[0], DIM.arrow[1], C.arrow.alpha * alp);
    }
    // 选中胶囊轮廓（obj_CMClaw_Draw_0.gml:1-14）
    if (C.claw.tellAlp > 0 && C.claw.tarTell >= 0) {
      var tc = C.caps[C.claw.tarTell];
      if (tc && !tc.taken) {
        a("selcapsuleoutline_" + (frameOf(2, 10)) + ".png", tc.x, tc.y, DIM.selOutline[0], DIM.selOutline[1], C.claw.tellAlp * alp);
      }
    }
    if (!C.claw.gone) {
      var top = C.claw.y + CLAW_BBOX.top;
      var chainH = Math.max(4, Math.floor((top - 530) / 4) * 4);
      a("clawchain_0.png", C.claw.x, 533 + chainH / 2, 4, chainH);
      a("clawbase_0.png", C.claw.x, 530, DIM.clawBase[0], DIM.clawBase[1]);
      var cf = (C.claw.state === 0 || C.claw.state === 1) ? 0 : 1;
      a("claw_" + cf + ".png", C.claw.x, C.claw.y, DIM.claw[0], DIM.claw[1]);
    }
    if (C.exitBtn.vis) {
      a("cmexitbtn_" + C.exitBtn.frame + ".png", POS.exit[0], POS.exit[1], DIM.exitBtn[0], DIM.exitBtn[1]);
      if (typeof bmp === "function") {
        bmp("fnt_ComicSansMedLarge", TXT.exit, POS.exit[0], POS.exit[1],
            C.exitBtn.frame === 1 ? "#FFFFFF" : "#000000", "center", "middle");
      }
    }
    // obj_CMPlay2WinSign_Draw_0.gml:1-11
    a("play2winsign_" + frameOf(3, 30) + ".png", POS.playSign[0], POS.playSign[1], DIM.playSign[0], DIM.playSign[1]);
    if (typeof bmp === "function") {
      var lines = TXT.play2win.split("\n");
      for (var li = 0; li < lines.length; li++) {
        bmp("fnt_ComicSansMedLarge", lines[li], POS.playSign[0] - 3, POS.playSign[1] - 34 + li * 26, "#FF0000", "center", "top");
        bmp("fnt_ComicSansMedLarge", lines[li], POS.playSign[0] - 4, POS.playSign[1] - 33 + li * 26, "#000000", "center", "top");
      }
    }

    /* depth 393 —— obj_CMGlass（有 Draw 事件 = draw_self；frame 0 关 / 1 开） */
    a("clawmachineglass_" + C.glass.frame + ".png", POS.glass[0], POS.glass[1], DIM.glass[0], DIM.glass[1]);

    /* depth 392 —— obj_CMPlayBtn（Draw_0：自身 + 文案） */
    if (C.play.vis) {
      a("cmplaybtn_" + C.play.frame + ".png", POS.playBtn[0], POS.playBtn[1], DIM.playBtn[0], DIM.playBtn[1]);
      if (typeof bmp === "function") {
        var col = (C.play.frame === 1) ? "#990000" : "#000000";
        var label = (C.play.state === 0) ? TXT.playEnabled : TXT.playEnabled;
        if (C.play.state === 2) label = TXT.playDisabled;
        var ox = (C.play.state === 2) ? -5 : 0, oy = (C.play.state === 2) ? 5 : 0;
        bmp("fnt_ComicSansLarge", label, POS.playBtn[0] + ox, POS.playBtn[1] + oy, col, "center", "middle");
        a("goldcoinsm.png", POS.playBtn[0] + 62 + ox, POS.playBtn[1] + oy, 24, 24);
      }
    }

    /* depth 391/390/387 —— 开箱后的胶囊 / 信息框 / 奖品卡 / 跳过键 */
    if (C.interact && !C.interact.dead) drawInteract(a, api, alp);
    if (C.info) drawInfoBox(a, api, alp);
    if (C.reward) drawReward(a, api, alp);
    if (C.skip) drawSkip(a, api, alp);

    drawParts(api, alp);
    return true;
  }

  function drawInteract(a, api, alp) {
    var t = C.interact;
    var cap = CAPSULES[C.chosen] || CAPSULES[2];
    var w = DIM.capsuleLrg[0] * t.sx, h = DIM.capsuleLrg[1] * t.sy;
    a(cap.lrg, t.x, t.y, w, h, (1 - t.fxAlp) * alp);
    if (t.drawFx && t.fxAlp > 0) {
      a("capopenfx_0.png", t.x, t.y, w, h, t.fxAlp * alp);
    }
  }

  function infoLines(cap) {
    // obj_CapInfoBox_Draw_0.gml:7  _Lines = 10 + ((string_height_ext(desc,26,513) - 56) div 26)
    var api = C._api;
    var desc = cap.desc || "";
    var measure = api && api.measure;
    var wid = 528 - 60;
    var lines = 0;
    var parts = String(desc).split("\n");
    for (var i = 0; i < parts.length; i++) {
      if (typeof measure !== "function") { lines += Math.max(1, Math.ceil(parts[i].length / 40)); continue; }
      var words = parts[i].split(" "), cur = "";
      var n = 1;
      for (var w = 0; w < words.length; w++) {
        var test = cur ? (cur + " " + words[w]) : words[w];
        if (measure("fnt_ComicSansMed", test) > wid && cur) { n += 1; cur = words[w]; }
        else cur = test;
      }
      lines += Math.max(1, n);
    }
    var hgt = lines * 26;
    return Math.max(10, 10 + Math.floor((hgt - 56) / 26));
  }

  function drawInfoBox(a, api, alp) {
    var b = C.info;
    var lines = b.lines || 10;
    var col = C.chosen >= 0 ? CAPSULES[C.chosen].theme : 0xFFFFFF;
    var hex = "#" + ("000000" + col.toString(16)).slice(-6);
    var sw = DIM.infoBox[0], w = sw * 22, h = DIM.infoBox[1] * lines;
    // 原版 spr_CapInfoBox：UTMT 24×24 / origin (0,0) / Smooth=False ⇒ 24×24 拉成 528×24*_Lines 必须 NEAREST
    // 原版 spr_CapInfoBox Smooth=False（UTMT），同 index.html:5322 descbox 的处理：临时开 NEAREST
    // 注意：headless ctx stub 的该属性初值是函数而非 boolean，所以只能用"是否 === false"取旧值，不能 typeof 守卫
    var ctx = api.ctx, prevSmooth = (ctx && ctx.imageSmoothingEnabled === false);
    if (ctx) ctx.imageSmoothingEnabled = false;
    // draw_sprite_ext(spr_CapInfoBoxShade,1,x-18,y+18,22,_Lines) / (spr_CapInfoBox,1,x,y,22,_Lines) —— Draw_0.gml:8-9
    a("capinfoboxshade_0.png", INFO_X - 18 + w / 2, INFO_Y + 18 + h / 2, w, h, b.alpha * alp);
    a("capinfobox_0.png", INFO_X + w / 2, INFO_Y + h / 2, w, h, b.alpha * alp);
    if (ctx) ctx.imageSmoothingEnabled = !prevSmooth;
    // CIBBottom = y + 24*_Lines（Draw_0.gml:10）
    var bmp = api.bmp;
    if (typeof bmp !== "function") return;
    // 标题：draw_text(x + round(40/3)=13, y + 30)，CapThemeCol，valign middle（Draw_0.gml:12-16）
    bmp("fnt_ComicSansLarge", b.name || "", INFO_X + 13, INFO_Y + 30, hex, "left", "middle");  // Draw_0.gml:12-16 fnt_ComicSansLarge
    // 文案左缘 = (x - sprite_get_width/2) + 40 = x + 28，宽度 528 - 60（Draw_0.gml:43/45/53）
    var tx = INFO_X - sw / 2 + 40, tw = 528 - 60;
    if (b.switchOut > 0 && b.desc) {
      drawWrapped(api, "fnt_ComicSansSmall", b.desc, tx, INFO_Y + 60, tw, "#FFFFFF", b.switchOut * b.alpha * alp);
    }
    if (b.switchIn > 0 && b.text) {
      drawWrapped(api, "fnt_ComicSansMed", TXT.rewardPart + "\n" + b.text, tx, INFO_Y + 60, tw, "#FFFFFF", b.switchIn * b.alpha * alp);
    }
    // 「Click on the capsule to open it!」：居中 (x + 528/2, CIBBottom + 40)，c_blue（Draw_0.gml:17-29）
    if (C.interact && !C.interact.dead && !C.interact.drawFx) {
      bmp("fnt_ComicSansMed", TXT.openDir, INFO_X + w / 2, INFO_Y + h + 40, "#0000FF", "center", "middle");
    }
    drawTakeHint(a, api, alp);
  }

  function drawWrapped(api, font, text, x, y, maxW, color, alpha) {
    var bmp = api.bmp, measure = api.measure;
    var lines = String(text).split("\n");
    var yy = y;
    var lh = 26;
    for (var i = 0; i < lines.length; i++) {
      var words = lines[i].split(" "), cur = "";
      var out = [];
      for (var w = 0; w < words.length; w++) {
        var test = cur ? (cur + " " + words[w]) : words[w];
        var tooWide = (typeof measure === "function") ? (measure(font, test) > maxW) : (test.length * 10 > maxW);
        if (tooWide && cur) { out.push(cur); cur = words[w]; }
        else cur = test;
      }
      if (cur) out.push(cur);
      for (var j = 0; j < out.length; j++) {
        bmp(font, out[j], x, yy, color, "left", "top");
        yy += lh;
      }
    }
  }

  // 卡片底图尺寸（按 backer 名选，见 obj_InteractCapsule_Destroy_0.gml:14/22/93/128/174/232/255）
  function rewardDim(r) {
    if (r.backer === "caprewardprev_s1_") return DIM.rewardS1;
    if (r.backer === "caprewardprev_s2_") return DIM.rewardS2;
    if (r.backer === "caprewardprev_s3_") return DIM.rewardS3;
    return DIM.rewardS4;
  }

  /* 等价 obj_CapRewardPrev_Draw_0.gml:1-36
   *   默认分支（钥匙/金币/Perk）：backer(RewardPrevBackerSpr, PrevBackerImgInd) → draw_self()
   *   金币（spr_CapRewardPrev_S3）：数字右对齐画在 (x,y)、金币画在 x + w/4（:23-29）
   *   道具（RewardPrevType==1）：backer → MyCapIOCBacker(食物底) → draw_self()（:4-18）
   *   draw_self() 画的是 sprite_index：钥匙 spr_I_SuspiciousKey / 道具大图 / Perk 图 / 金币
   * 提示文字与 spr_TakeRewardArrow 属于 obj_CapInfoBox 的 Draw_0.gml:55-83（画在面板之后） */
  function drawReward(a, api, alp) {
    var r = C.reward;
    if (!r) return;
    var dim = rewardDim(r), al = r.alpha * alp;
    // obj_RareBord 与卡片同 depth 且先建 ⇒ 在卡片之下（Alarm_1.gml:8/16/28/34）
    if (r.rare) { var rd = r.rareDim || DIM.rarebordcap; a(r.rare, r.x, r.y, rd[0], rd[1], al); }
    a(r.backer + (r.hover ? 1 : 0) + ".png", r.x, r.y, dim[0], dim[1], al);
    if (r.type === 3) {                                          // 金币胶囊：数字 + 金币（Draw_0.gml:21-30）
      if (typeof api.bmp === "function") {
        api.bmp("fnt_ComicSansLarge", String(r.coins), r.x, r.y, "#000000", "right", "middle");
      }
      a("goldcoinlrg_" + frameOf(12, 30) + ".png", r.x + dim[0] / 4, r.y, DIM.goldCoinLrg[0], DIM.goldCoinLrg[1], al);
    } else if (r.type === 4) {                                   // 钥匙：draw_self() = 钥匙大图标
      var keySpr = (r.giveType === 0) ? "i_suspiciouskey_" : "i_plastickey_";
      a(keySpr + frameOf(24, 30) + ".png", r.x, r.y, DIM.unqKey[0], DIM.unqKey[1], al);
    } else if (r.type === 1) {                                   // 道具：MyCapIOCBacker（食物底）→ 道具大图
      if (r.itemId >= 0 && typeof api.item === "function") {
        try { api.item(r.itemId, r.x, r.y, 96, null, 96); } catch (e) { }
      }
    } else if (r.type === 2) {                                   // Perk：draw_self() = Perk 图
      if (r.perkId != null && typeof api.perk === "function") {
        try {
          var im = api.perk(r.perkId);
          if (im && im.complete && im.naturalWidth && api.ctx) api.ctx.drawImage(im, r.x - 48, r.y - 48, 96, 96);
        } catch (e) { }
      }
    }
  }

  /* 等价 obj_CapInfoBox_Draw_0.gml:55-83：卡片存在时的「拿走吧」提示 + 箭头（画在面板之后） */
  function drawTakeHint(a, api, alp) {
    var r = C.reward;
    if (!r || typeof api.bmp !== "function") return;
    var isItem = (r.type === 1);
    api.bmp("fnt_ComicSansMed", isItem ? TXT.itemDir : TXT.otherDir, r.originX,
      infoBottom() + (isItem ? 20 : 25), "#000099", "center", "top");
    a("take_reward_arrow_0.png", r.originX, infoBottom() + (isItem ? 74 : 80), DIM.takeArrow[0], DIM.takeArrow[1], alp);
  }

  function drawSkip(a, api, alp) {
    var k = C.skip;
    var spr = k.frame > 0 ? ("rewardinputbtn_" + Math.min(11, k.frame) + ".png") : "rewardinputbtn_0.png";
    if (k.skipped) spr = "rewardinputbtndown_0.png";
    a(spr, SKIP_BTN_X, SKIP_BTN_Y, DIM.skipBtn[0], DIM.skipBtn[1], k.alpha * alp);
  }

  function drawParts(api, alp) {
    var ctx = api.ctx;
    for (var i = 0; i < C.parts.length; i++) {
      var q = C.parts[i];
      var t = q.age / q.life;
      var alpha = (t < 0.5) ? 1 : (1 - (t - 0.5) / 0.5);
      ctx.save();
      ctx.globalAlpha = clamp(alpha, 0, 1) * alp;
      ctx.fillStyle = q.col;
      ctx.fillRect(q.x - q.size / 2, q.y - q.size / 2, q.size, q.size);
      ctx.restore();
    }
  }

  /* GM 帧序列（sprite speed 30 ⇒ 30fps 循环；灰盒用 performance.now 驱动） */
  function frameOf(frames, fps) {
    var now = (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now();
    return Math.floor((now / 1000) * fps) % frames;
  }

  /* ------------------------------------------------------------------------------------------
   * 9. 生命周期 / 对外 API
   * ---------------------------------------------------------------------------------------- */
  function reset() {
    C = blank();
    var S = hostState();
    if (S) {
      if (!S.unqKeys) S.unqKeys = { suspicious: 0, plastic: 0 };
      else { S.unqKeys.suspicious = 0; S.unqKeys.plastic = 0; }
    }
    return true;
  }

  function state() {
    return deep({
      active: C.active, frames: C.frames,
      alp: C.mgmt.alp, fadeMode: C.mgmt.fadeMode, inSeq: C.mgmt.inSeq, dead: C.mgmt.dead,
      layoutMode: C.layoutMode, keySlot: C.keySlot,
      caps: C.caps.map(function (c) { return { id: c.id, x: c.x, y: c.y, sx: c.sx, sy: c.sy, taken: !!c.taken, depthOff: c.depthOff || 0 }; }),
      chosen: C.chosen,
      claw: { state: C.claw.state, x: C.claw.x, y: C.claw.y, sel: C.claw.sel, dead: C.claw.dead, gone: C.claw.gone, tellAlp: C.claw.tellAlp, tarTell: C.claw.tarTell,
              alarm: C.claw.alarm, grabAlarm: C.claw.grabAlarm },   // alarm0 掉落 / alarm1 抓取（G25 拆分探针）
      play: { state: C.play.state, frame: C.play.frame, vis: C.play.vis, alarm: C.play.alarm },
      exit: { vis: C.exitBtn.vis, frame: C.exitBtn.frame, allowed: C.exitBtn.allowed, tick: C.exitBtn.tick },
      glass: C.glass.frame,
      open: !!C.open, arrow: !!C.arrow,
      interact: C.interact ? { x: C.interact.x, y: C.interact.y, sx: C.interact.sx, fxAlp: C.interact.fxAlp, reveal: C.interact.reveal, dead: C.interact.dead } : null,
      info: C.info ? { lines: C.info.lines, alpha: C.info.alpha, text: C.info.text, name: C.info.name } : null,
      reward: C.reward ? { x: C.reward.x, y: C.reward.y, originX: C.reward.originX, backer: C.reward.backer, hover: C.reward.hover, rare: C.reward.rare, type: C.reward.type, giveType: C.reward.giveType, itemId: C.reward.itemId, perkId: C.reward.perkId,
                           coins: C.reward.coins, tier: C.reward.tier, text: C.reward.text, alpha: C.reward.alpha,
                           accepted: C.reward.accepted, granted: !!C.reward.grantedOnce } : null,
      skip: C.skip ? { alpha: C.skip.alpha, hold: C.skip.hold, skipped: C.skip.skipped, frame: C.skip.frame } : null,
      unq: { suspicious: C.unq.suspicious, plastic: C.unq.plastic },
      grants: C.grants.slice(), unplaced: C.unplaced, spend: C.spend,
      parts: C.parts.length
    });
  }

  /* 常量快照（断言「与原文一致」用；改常量必挂） */
  function consts() {
    return deep({
      PRICE: PRICE, FADE_IN_FRAMES: FADE_IN_FRAMES, PLAY_ALARM: PLAY_ALARM,
      EXIT_INPUT_ALARM: EXIT_INPUT_ALARM, DROP_SPD: DROP_SPD, RETURN_SPD: RETURN_SPD,
      CLAW_X: [CLAW_X_MIN, CLAW_X_MAX], CLAW_Y: [CLAW_Y_MIN, CLAW_Y_MAX],
      GRAB_ALARM: GRAB_ALARM, DROP_ALARM: DROP_ALARM, CAPSULE_DROP_Y: CAPSULE_DROP_Y,
      GOLDEN_CAP_COIN_MAX: GOLDEN_CAP_COIN_MAX, MYSTERY_ODDS: MYSTERY_ODDS.slice(),
      LAYOUTS: LAYOUTS, CAPSULES: CAPSULES.map(function (c) { return { id: c.id, key: c.key, obj: c.obj, name: c.name, theme: c.theme, lrg: c.lrg, spr: c.spr }; }),
      POS: POS, DIM: DIM, GLASS_BBOX: GLASS_BBOX, CLAW_BBOX: CLAW_BBOX, CAP_BBOX: CAP_BBOX,
      INFO: [INFO_X, INFO_Y], PRIZE_BG: [PRIZE_BG_X, PRIZE_BG_Y],
      INTERACT: [INTERACT_X, INTERACT_Y], INTERACT_TAR: [INTERACT_TAR_X, INTERACT_TAR_Y],
      SKIP_BTN: [SKIP_BTN_X, SKIP_BTN_Y], OPEN: [OPEN_X, OPEN_Y], ARROW: [ARROW_X, ARROW_Y],
      MGMT_BG: [MGMT_BG_X, MGMT_BG_Y], SKIP_HOLD: SKIP_HOLD, TXT: TXT
    });
  }

  var api = {
    MOD: MOD, VERSION: VERSION,
    EVENT: { ROUND: 6, CAPSULE: CAPSULES, LAYOUTS: LAYOUTS },   // TIMELINE type 6 = 本模块
    start: start,
    tick: tick,
    draw: draw,
    reset: reset,
    state: state,
    consts: consts,
    exitToAim: exitToAim,          // 测试/调试：立即退出（不等淡出）
    // 审计钩子（只读：供 test_claw 断言「奖品池抽取规则与原版一致」，不参与游戏流程）
    _pickItem: pickItem,
    _pickPerk: pickPerk,
    _itemPool: function () { return itemPool(); },
    _perkPool: function () { return perkDefs(); },
    // NNF.define 生命周期
    setup: function (h) { if (h) NNF.host = h; return true; },
    teardown: function () { return reset(); }
  };

  NNF.claw = api;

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
