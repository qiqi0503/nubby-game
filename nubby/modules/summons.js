/* =============================================================================
 * NNF 召唤物模块（P1 批次 B1）· webgray/nubby/modules/summons.js
 * 版本：0.1.0-b1 · 负责人：summon-engineer · 日期：2026-11-24
 * 依赖：data.js（window.NNF_DATA）、modules/_framework.js（NNF.define）
 *
 * 批次范围（B1）：框架 + 6 个简单投射物
 *   Quill(1) / Tack(3) / Sword(4) / Straw(9,10) / EggMissile(11) / OstrichEggMissile(12)
 *   （B2 碰撞型 4、B3 命中贴图复核、B4 ClayBall/ClayPrism/Eggsac、B5 宝石链另行追加）
 *
 * 事实来源（逐行对照反编译；docs/reference/datawin/smn/ 为永久副本）：
 *   - gml_GlobalScript_scr_SummonEntity.gml:5-268（19 case 生成规则）
 *   - gml_Object_obj_Smn_Quill_Create_0.gml:1-20 / Step_0.gml:1-17
 *   - gml_Object_obj_Smn_Tack_Create_0.gml:1-23 / Step_0.gml:1-22
 *   - gml_Object_obj_Smn_Sword_Create_0.gml:1-22 / Step_0.gml:1-22
 *   - gml_Object_obj_Smn_TackHit_*.gml（JackPops=10 / alarm(0,3) / alarm(1,90)）
 *   - gml_Object_obj_Smn_SwordHit_*.gml（JackPops=15）
 *   - gml_Object_obj_Smn_Straw_Create_0.gml:1-21 / Step_0.gml:1-18 /
 *     Alarm_0.gml:1 / Collision_obj_ParPeg.gml:1-20
 *   - gml_Object_obj_Smn_EggMissile_*.gml / gml_Object_obj_Smn_OstrichEggMissile_*.gml
 *   - gml_Object_obj_SmExplosion_*.gml（延迟 1 帧 pop + 18 帧寿命）
 *   - gml_Object_obj_GAME_Create_0.gml:249（global.Gravity = 1.75）、:247（DefFric=0.08）
 *   - gml_Object_obj_LvlMGMT_Create_0.gml:360-376（RealGridY 546/656/766/876/986）
 *   - /tmp/nnf_dump/CodeEntries/gml_RoomCC_Roo_Main_0_Create.gml:336-353
 *     （RealGridX/GridX[9..13] = 725/835/945/1055/1165，与灰盒 GRID_X0=725 + CELL_W=110 一致）
 *
 * 已知边界（B1）：
 *   - GM position_meeting(x,y,obj) 语义是「点 vs 目标碰撞盒」，本模块按此实现；
 *     目标 bbox 用 68×68（PEG_R=34）/ 110×110（格子）近似（灰盒无 sprite bbox 表）。
 *   - 粒子用灰盒 S.parts 轻量实现（scr_Part_* 未逐函数移植）。
 *   - 音效无 pitch（灰盒 sfx/宿主 Audio 只支持音量）——标近似。
 *   - 道具触发链未接（data.js 缺 9 个 S_ 升级版，lead 裁定本批次不接，仅留 spawn API）。
 * ========================================================================== */
(function (NNF) {
  "use strict";
  if (!NNF) {
    console.error("[nnf] core missing");
    return;
  }

  const MOD = "summons";
  const VERSION = "0.4.0-b5";
  const DATA_VERSION = 1;

  let H = null;
  let api = null;

  /* ---------------- 原版常量（出处见文件头） ---------------- */
  const GRAVITY = 1.75;                 // global.Gravity
  const GRID_X0 = 725;                  // obj_LvlMGMT.RealGridX[1] / GridX[9]
  const GRID_Y0 = 546;                  // obj_LvlMGMT.RealGridY[1]
  const CELL_W = 110;
  const CELL_H = 110;
  const ROOM_W = 1920;
  const ROOM_H = 1080;
  const STRAW_EDGE = 200;               // Straw Step:2-17 出界 ±200
  const STRAW_ALARM = 120;              // Straw Create:2 alarm_set(0,120)
  const HIT_ALARM = 90;                 // TackHit/SwordHit Create:3 alarm_set(1,90)
  const HIT_INTERVAL = 3;               // Tack/Sword Step:13 alarm_set(0,3)

  // —— B2 碰撞型（MeatOrb/DiseaseOrb/BeachBall/MegaBeachBall）——
  const DEFRIC = 0.08;                  // global.DefFric（obj_GAME_Create_0.gml:247）
  const MAXSPD = 28;                    // global.MaxSpd
  // obj_ParWall 在灰盒无对应对象：用球场边界近似（宿主球 Step 的左右 30 / 顶部 120，底部 1080）。
  // 推导项，报告标注。
  const PLAY_L = 30;
  const PLAY_R = ROOM_W - 30;
  const PLAY_T = 120;
  const PLAY_B = ROOM_H;
  const CONFETTI_ALARM = 45;            // obj_Confetti Create:7 alarm_set(0,45)
  const CONFETTI_FRIC = DEFRIC * 5;     // obj_Confetti Step:4 friction = global.DefFric*5
  const CONFETTI_BLENDS = ["#FFFF66", "#AAFF80", "#99FFFF", "#B3D9FF", "#B3B3FF", "#FFB3FF", "#FF99C2"];

  /* ---------------- B4：ClayBall / ClayPrism / Eggsac ---------------- */
  const WALL_HIT_TIERS = [1, 2, 3, 5];    // WallHit1/2/3/5 阈值（Collision obj_AnyPeg:10-29）
  const CLAY_BLENDS = ["#99EBFF", "#FFFF66", "#FF99FF"];  // case5 image_blend = choose(3 色)
  const EGGSAC_SCALE_STEP = 0.15;         // gml_Object_obj_Smn_Eggsac_Step_0.gml:1
  const ROLL_SPD = 0.18;                  // global.RollSpd（gml_Object_obj_GAME_Create_0.gml:250）
  const FLY_FONT = "fnt_PegNum";          // scr_FlyingNumber 用灰盒数字字体
  const FLY_COLOR = "#FFCCFF";            // 16764159 = 0xFFCCFF（Collision obj_AnyPeg:30）
  const FLY_LIFE = 30;                    // scr_FlyingNumber type=1 → alarm_set(1,30)

  /* ---------------- B5：宝石钉触发链（Topaz / Peridot） ----------------
   * 原版：scr_TriggerEnchant(type 2) → obj_EnchQueue 入队 → Alarm_0 每 3 帧出队
   * → alarm_set(1,1)（EnchTempInst==0，首次）/ alarm_set(2,1)（有值，再次）
   * → 宝石 Alarm_1 / Alarm_2 内批量 scr_SummonEntity。
   * 灰盒没有 obj_EnchQueue / 宝石 Alarm，本模块内用队列复刻，不改 bosses.js。
   */
  const TOPAZ_SEQ = [1, 1, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 15, 15, 16, 16];
  const PERIDOT_COUNT = 100;              // Alarm_1 :5-6 for i<100；Alarm_2 再 100
  const GEM_TOPAZ = 27;
  const GEM_PERIDOT = 36;
  const ENCH_QUEUE_INTERVAL = 3;          // obj_EnchQueue Alarm_0：alarm_set(0,3)
  const TOPAZ_FIREWORK = "#4D88FF";       // scr_Part_ColFireworks(..., 5081343)
  const PERIDOT_FIREWORK = "#1AFFB3";     // scr_Part_ColFireworks(..., 1769395)

  /* ---------------- 6 个投射物定义（B1） ---------------- */
  // gravity: 原版 Create 里 gravity = global.Gravity（Quill）/ *2（Tack/Sword）
  // speed:   Straw 由 scr_SummonEntity case9/10 设 speed=70
  // vspeed:  EggMissile/OstrichEggMissile Create:1 vspeed=30（无 gravity）
  const DEFS = {
    1: { obj: "Quill", sprite: "smn_quill", w: 23, h: 67, frames: 1, gravity: GRAVITY, depth: 501 },
    3: { obj: "Tack", sprite: "smn_tack", w: 41, h: 106, frames: 4, gravity: GRAVITY * 2, depth: 501, fixedFrame: true, randomFrame: true },
    4: { obj: "Sword", sprite: "smn_sword", w: 48, h: 133, frames: 19, gravity: GRAVITY * 2, depth: 501, randomFrame: true },
    9: { obj: "Straw", sprite: "smn_straw", w: 61, h: 8, frames: 1, depth: 501, speed: 70, alarm0: STRAW_ALARM },
    11: { obj: "EggMissile", sprite: "eggm", w: 41, h: 52, frames: 1, depth: 501, vspeed: 30 },
    12: { obj: "OstrichEggMissile", sprite: "ostrich", w: 60, h: 67, frames: 1, depth: 501, vspeed: 30 },
    // —— B2：碰撞型（case 7/8/15/16）——
    // MeatOrb/DiseaseOrb Create:1-2 speed=12/20、direction=irandom(360)
    // BeachBall/MegaBeachBall Create:1-11 gravity/Bounced/StreamerCount/Intensity/Power/OffsetRad
    // bbox=64×64（sprite 96×96 / margin 16，UTMT 复核），碰撞半径用 bbox 半宽 32
    7: { obj: "MeatOrb", sprite: "smn_meatorb", w: 96, h: 96, frames: 8, depth: 501, speed: 12, bbox: 32 },
    8: { obj: "DiseaseOrb", sprite: "smn_diseaseorb", w: 96, h: 96, frames: 8, depth: 501, speed: 20, bbox: 32 },
    15: { obj: "BeachBall", sprite: "smn_beachball", w: 96, h: 96, frames: 36, depth: 501, gravity: GRAVITY, streamers: 5 },
    16: { obj: "MegaBeachBall", sprite: "smn_beachballmega", w: 128, h: 128, frames: 36, depth: 501, gravity: GRAVITY, streamers: 8 },
    // B4：UTMT objects 表 —— ClayBall 48×45/24 帧/origin 24,22/bbox -23..23,-22..22
    5: { obj: "ClayBall", sprite: "smn_clayball", w: 48, h: 45, frames: 24, depth: 501, gravity: GRAVITY, speed: 8, bbox: 23, ox: 24, oy: 22, hitMax: 2, blended: true },
    // ClayPrism 63×56/24 帧/origin 31,28/bbox -28..27,-27..27；HitMax=5（Create:2）
    6: { obj: "ClayPrism", sprite: "smn_clayprism", w: 63, h: 56, frames: 24, depth: 501, gravity: GRAVITY, speed: 12, bbox: 28, ox: 31, oy: 28, hitMax: 5 },
    // Eggsac 62×61/36 帧/origin 31,30/bbox -29..28,-27..28
    19: { obj: "Eggsac", sprite: "smn_eggsac", w: 62, h: 61, frames: 36, depth: 501, gravity: GRAVITY, bbox: 29, ox: 31, oy: 30 }
  };

  // TackHit/SwordHit：B1 先按 facts §8 用父对象贴图（spr_Smn_Tack / spr_Smn_Sword），
  //   B3 开头用 UTMT objects 表复核 spr_Smn_TackHit(50×99) 是否独立资源后再定稿。
  // 命中体贴图以 UTMT objects 表为准（docs/reference/datawin/smn/utmt-对象属性复核.md）：
  //   obj_Smn_TackHit  → spr_Smn_Tack      41×106 / 4 帧 / origin 20,53
  //   obj_Smn_SwordHit → spr_Smn_SwordHit  47×132 / 1 帧 / origin 33,120
  const HIT_DEFS = {
    3: { obj: "TackHit", sprite: "smn_tack", w: 41, h: 106, ox: 20, oy: 53, maxPops: 10 },
    4: { obj: "SwordHit", sprite: "smn_swordhit", w: 47, h: 132, ox: 33, oy: 120, maxPops: 15 }
  };

  // 爆炸（obj_SmExplosion + obj_ExplosionFX 的轻量实现：C 口径「视觉近似」）
  // obj_SmExplosion：spr_SmallExplosionFX 96×96 / 6 帧 / 20fps（UTMT 复核）
  // 60fps 灰盒里 20fps → 每 3 帧换一帧；寿命 18 帧 = alarm_set(0,18)
  const EXPLOSION_SPRITE = ["smallexplosionfx_0", "smallexplosionfx_1", "smallexplosionfx_2",
                            "smallexplosionfx_3", "smallexplosionfx_4", "smallexplosionfx_5"];
  const EXPLOSION_W = 96;
  const EXPLOSION_H = 96;
  const EXPLOSION_LIFE = 18;            // obj_SmExplosion Create:3 alarm_set(0,18)
  const EXPLOSION_DELAY = 1;            // obj_SmExplosion Create:2 alarm_set(1,1) → 1 帧后 pop
  const EXPLOSION_FRAME_DIV = 3;        // 20fps 播放 → 60/20 = 3 帧一换

  /* ---------------- 状态（懒建在 S.summons） ---------------- */
  function state() { return H.state; }

  function blankState() {
    return {
      seq: 0,
      list: [],          // 召唤物实体
      hits: [],          // TackHit / SwordHit
      explosions: [],    // obj_SmExplosion 轻量实体
      confetti: [],      // obj_Confetti 轻量实体（BeachBall/MegaBeachBall 爆出）
      counters: { s5: 0, s12: 0, s20: 0, total: 0 },   // obj_LvlMGMT.Summon5/12/20/CounterSummons
      floats: [],        // scr_FlyingNumber 飘字（ClayBall/ClayPrism 撞钉，B4）
      wallHits: { total: 0, w1: 0, w2: 0, w3: 0, w5: 0 },   // CounterWallHits / WallHit1/2/3/5
      enchQueue: [],     // B5：宝石钉爆发队列（obj_EnchQueue 等价）
      gemBursts: [],     // B5：已执行的爆发记录（审计用）
      enchTick: 0,       // B5：队列节拍（每 3 帧出队）
      stats: { spawned: {}, hits: 0, pops: 0, explosions: 0, confetti: 0, bursts: 0, clayHits: 0, eggsacPops: 0, gemBursts: 0, gemSpawns: 0, unsupported: {} },
      sfx: [],
      lastRound: -1,
      lastScene: ""
    };
  }

  function st() {
    const s = state();
    if (!s.summons) s.summons = blankState();
    return s.summons;
  }

  /* ---------------- 随机（走宿主 rng，保持种子一致） ---------------- */
  function rnd() { return H && H.rng && H.rng.next ? H.rng.next() : Math.random(); }
  function irandom(n) { return Math.floor(rnd() * (n + 1)); }                    // GM irandom(n) → 0..n
  function irandomRange(a, b) { return a + Math.floor(rnd() * (b - a + 1)); }    // GM irandom_range(a,b)
  function choose(arr) { return arr[Math.floor(rnd() * arr.length)]; }

  /* ---------------- 几何辅助 ---------------- */
  function livePegs() {
    return state().pegs.filter(function (p) { return p && !p.pop && p.base >= 1; });
  }
  function pegR() { return (H.constants && H.constants.PEG_R) || 34; }
  function gridX(col) { return GRID_X0 + (col - 1) * CELL_W; }   // RealGridX[col] / GridX[col+8]
  function gridY(row) { return GRID_Y0 + (row - 1) * CELL_H; }   // RealGridY[row]

  // GM position_meeting(x,y,obj)：点 (x,y) 是否落在目标碰撞盒内。
  // 钉子目标盒按 68×68（PEG_R=34）近似，格子按 110×110（CELL_W×CELL_H）。
  function pegAtPoint(x, y) {
    const r = pegR();
    for (const p of state().pegs) {
      if (!p || p.pop || p.base < 1) continue;
      if (Math.abs(p.x - x) <= r && Math.abs(p.y - y) <= r) return p;
    }
    return null;
  }
  function pointInGrid(x, y, gx, gy) {
    return Math.abs(x - gx) <= CELL_W / 2 && Math.abs(y - gy) <= CELL_H / 2;
  }

  // 线段 vs 圆：Straw speed=70/帧，必须扫掠检测（GM 碰撞事件在移动后按步触发）
  function segCircle(x1, y1, x2, y2, cx, cy, r) {
    const dx = x2 - x1, dy = y2 - y1;
    const fx = x1 - cx, fy = y1 - cy;
    const a = dx * dx + dy * dy;
    if (a === 0) return { hit: Math.hypot(fx, fy) <= r, t: 0 };
    let t = -(fx * dx + fy * dy) / a;
    t = Math.max(0, Math.min(1, t));
    const px = x1 + t * dx - cx, py = y1 + t * dy - cy;
    return { hit: px * px + py * py <= r * r, t: t };
  }

  // 最近的存活钉（原版 place_meeting + instance_nearest(x,y,obj_ParPeg)）
  function nearestPeg(x, y, maxD) {
    let best = null, bd = maxD * maxD;
    for (const p of state().pegs) {
      if (!p || p.pop || p.base < 1) continue;
      const dx = p.x - x, dy = p.y - y, d = dx * dx + dy * dy;
      if (d <= bd) { bd = d; best = p; }
    }
    return best;
  }
  // 只在「朝该钉运动」时才算碰撞：BeachBall/Confetti 是运动体，
  // 原版 place_meeting 只在真实重叠时触发；灰盒用圆形距离近似时，
  // 若不过滤来向，擦过后会被身后未接触的钉吸住并错误反弹（推导修正）。
  function nearestPegApproaching(x, y, vx, vy, maxD) {
    let best = null, bd = maxD * maxD;
    for (const p of state().pegs) {
      if (!p || p.pop || p.base < 1) continue;
      const dx = p.x - x, dy = p.y - y, d = dx * dx + dy * dy;
      if (d > bd) continue;
      if (vx * dx + vy * dy <= 0) continue;      // 已在远离，不算碰撞
      bd = d; best = p;
    }
    return best;
  }
  function dirDeg(vx, vy) { return ((Math.atan2(vy, vx) * 180 / Math.PI) % 360 + 360) % 360; }
  function setDir(e, deg) {
    const r = deg * Math.PI / 180, spd = Math.hypot(e.vx, e.vy);
    e.vx = Math.cos(r) * spd;
    e.vy = Math.sin(r) * spd;
  }
  // 轴对齐墙反弹（move_bounce_solid 的灰盒近似：撞球场边界把对应速度分量取反）
  function bounceWalls(e, r) {
    let hit = false;
    if (e.x - r < PLAY_L) { e.x = PLAY_L + r; e.vx = Math.abs(e.vx); hit = true; }
    else if (e.x + r > PLAY_R) { e.x = PLAY_R - r; e.vx = -Math.abs(e.vx); hit = true; }
    if (e.y - r < PLAY_T) { e.y = PLAY_T + r; e.vy = Math.abs(e.vy); hit = true; }
    else if (e.y + r > PLAY_B) { e.y = PLAY_B - r; e.vy = -Math.abs(e.vy); hit = true; }
    return hit;
  }
  // 球 vs 钉盒的反弹（move_bounce_solid(1) 的灰盒近似）
  // 原版走 GM 的 bbox/solid 反弹：以上一次移动的主轴穿透面确定法线，反弹后仍留在钉阵内。
  // 灰盒无 sprite bbox 表，用「AABB 最小穿透轴」近似（推导），避免斜向圆心反射把球横向弹飞。
  function bounceOffPeg(e, peg) {
    const pr = pegR();
    const dx = e.x - peg.x, dy = e.y - peg.y;
    const ox = (e.w / 2 + pr) - Math.abs(dx);      // x 轴重叠量
    const oy = (e.h / 2 + pr) - Math.abs(dy);      // y 轴重叠量
    if (ox <= 0 || oy <= 0) return;
    if (ox < oy) {                                  // 水平面接触：反弹 x 分量
      const sx = dx < 0 ? -1 : 1;
      e.vx = sx * Math.abs(e.vx);
      e.x += sx * ox;
    } else {                                        // 垂直面接触：反弹 y 分量
      const sy = dy < 0 ? -1 : 1;
      e.vy = sy * Math.abs(e.vy);
      e.y += sy * oy;
    }
  }

  // 该格上的存活钉（原版 instance_position(TarGrid.x, TarGrid.y, obj_ParPeg)）
  function pegAtGrid(gx, gy) {
    for (const p of state().pegs) {
      if (!p || p.pop || p.base < 1) continue;
      if (Math.abs(p.x - gx) < 1 && Math.abs(p.y - gy) < 1) return p;
    }
    return null;
  }

  function rowOfY(y) {
    for (let r = 1; r <= 5; r++) if (Math.abs(y - gridY(r)) < 1) return r;
    return 5;    // 原版 Step default: _TarRow = 5
  }
  function colOfX(x) {
    for (let c = 1; c <= 5; c++) if (Math.abs(x - gridX(c)) < 1) return c;
    return -1;   // 原版 column switch 无 default
  }

  // 灰盒 baseNum 的只读副本（index.html:69-73）：id<=30 → 2^(id-1)，否则 1e9*2^(id-31)
  function baseNum(id) {
    if (id <= 0) return -1;
    if (id <= 30) return Math.pow(2, id - 1);
    return 1e9 * Math.pow(2, id - 31);
  }

  /* ---------------- 音效（模块内近似宿主 sfx；只支持音量，无 pitch） ---------------- */
  function playSfx(name, vol) {
    const s = state();
    if (Array.isArray(s.sfxLog)) s.sfxLog.push(name);   // 与宿主 sfx 的探针一致
    st().sfx.push(name);
    if (st().sfx.length > 200) st().sfx.shift();
    const gain = (typeof s.sfxGain === "number") ? s.sfxGain : (s.sfxOn ? 1 : 0);
    if (gain <= 0) return;
    if (typeof Audio === "undefined" || !window.NNF_SOUNDS || !window.NNF_SOUNDS[name]) return;
    try {
      const el = new Audio("assets/audio/" + window.NNF_SOUNDS[name].file);
      el.volume = Math.min(1, (vol == null ? 0.55 : vol) * gain);
      el.play().catch(function () {});
    } catch (e) { /* 浏览器未授权音频时静默 */ }
  }

  /* ---------------- 粒子（scr_Part_* 轻量实现；scr_PartAmt(n)=floor(n*ParticleLvl)） ---------------- */
  function partAmt(n) {
    const lvl = (typeof state().particleLvl === "number") ? state().particleLvl : 1;
    return Math.floor(n * lvl);
  }
  function emitParts(n, x, y, col, spread, life) {
    const s = state();
    const cnt = partAmt(n);
    for (let i = 0; i < cnt; i++) {
      const a = rnd() * Math.PI * 2;
      const sp = (spread || 2) * (0.4 + rnd());
      s.parts.push({
        x: x, y: y,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 1,
        life: (life || 24) + rnd() * 10,
        col: col || "#ffe070"
      });
    }
  }

  /* ---------------- 计数器（obj_LvlMGMT.Summon5/12/20 + CounterSummons） ---------------- */
  function countSummon() {
    const c = st().counters;
    c.s5 += 1; c.s12 += 1; c.s20 += 1; c.total += 1;
    if (c.s5 === 5) { H.bus.emit("5Summoned"); c.s5 = 0; }
    if (c.s12 === 12) { H.bus.emit("12Summoned"); c.s12 = 0; }
    if (c.s20 === 20) { H.bus.emit("20Summoned"); c.s20 = 0; }
  }

  /* ---------------- 实体工厂 ---------------- */
  function baseEntity(def, x, y) {
    const s = st();
    s.seq += 1;
    return {
      id: s.seq,
      obj: def.obj,
      sprite: def.sprite,
      w: def.w, h: def.h,
      frames: def.frames,
      depth: def.depth,
      fixedFrame: !!def.fixedFrame,
      x: x, y: y,
      vx: 0, vy: 0,
      gravity: def.gravity || 0,
      frame: 0,
      blend: "",
      angle: 0,
      tarGrid: null,
      strawMult: 0,
      alarm0: def.alarm0 || 0,
      age: 0,
      dead: false
    };
  }

  function addSummon(def, x, y) {
    const e = baseEntity(def, x, y);
    st().list.push(e);
    st().stats.spawned[def.obj] = (st().stats.spawned[def.obj] || 0) + 1;
    countSummon();
    return e;
  }

  /* ---------------- scr_SummonEntity 各 case ---------------- */
  // case 1（scr_SummonEntity:5-8）
  function spawnQuill() {
    const col = choose([1, 2, 3, 4, 5]);
    return addSummon(DEFS[1], gridX(col), -39);
  }

  // case 2（scr_SummonEntity:9-31）：两个不同列 + irandom(10)==1 时第 3 列
  function spawnQuillPair() {
    const out = [];
    const c1 = choose([1, 2, 3, 4, 5]);
    let c2 = c1;
    do { c2 = choose([1, 2, 3, 4, 5]); } while (c2 === c1);
    out.push(addSummon(DEFS[1], gridX(c1), -39));
    out.push(addSummon(DEFS[1], gridX(c2), -39));
    const odds = irandom(10);                 // 注意：irandom(10) 返回 0..10，==1 概率 1/11
    if (odds === 1) {
      let c3 = c1;
      do { c3 = choose([1, 2, 3, 4, 5]); } while (c3 === c1 || c3 === c2);
      out.push(addSummon(DEFS[1], gridX(c3), -39));
      emitParts(20, gridX(c3), -39, "#cfe9ff", 3, 40);   // scr_Part_Quills(scr_PartAmt(20))
    }
    return out;
  }

  // case 3 / 4（scr_SummonEntity:32-83）：随机存活钉列、板全空不生成
  function spawnTargeted(arg0) {
    const def = DEFS[arg0];
    if (!def) return null;
    const pegs = livePegs();
    if (!pegs.length) return null;           // 原版 BoardClearUncon==false 且 ValidList 空 → 不生成
    const p = pegs[Math.floor(rnd() * pegs.length)];   // ds_list_shuffle + 取 0 == 均匀随机
    const e = addSummon(def, p.x, -50);
    e.tarGrid = { x: p.x, y: p.y, peg: p };  // TarGrid = instance_position(peg.x, peg.y, obj_GridCell)
    if (def.randomFrame) e.frame = choose([0, 1, 2, 3]);   // image_index = choose(0,1,2,3)
    return e;
  }

  // case 9 / 10（scr_SummonEntity:121-214）
  const STRAW_COORDS = [
    [-86, 77], [-86, 456], [-86, 905],
    [2015, 1160], [2015, 491], [1663, -125], [173, -125]
  ];
  function spawnStraw(blue) {
    const coord = STRAW_COORDS[Math.floor(rnd() * STRAW_COORDS.length)];
    const tarX = irandomRange(732, 1168);
    const tarY = irandomRange(541, 984);
    const e = addSummon(DEFS[9], coord[0], coord[1]);
    const ang = Math.atan2(tarY - coord[1], tarX - coord[0]);
    e.vx = Math.cos(ang) * DEFS[9].speed;
    e.vy = Math.sin(ang) * DEFS[9].speed;
    e.angle = ang;
    e.blend = blue ? "#4DA6FF" : "#FF4D4D";
    // obj_LvlMGMT.CounterJumbles（obj_LvlMGMT_Create_0.gml:63）在灰盒无对应计数器；
    // 用 S.jumbleUsed（P1 每局 1 次 jumble）近似，报告中标注推导。
    const jumbles = (typeof state().jumbleUsed === "number") ? state().jumbleUsed : 0;
    e.strawMult = jumbles * (blue ? 0.1 : 0.05);
    if (state().itemSfx) playSfx("au_StrawSpawn", 0.6);
    return e;
  }

  // case 11 / 12（scr_SummonEntity:215-227）
  function spawnEggMissile(arg0) {
    const def = DEFS[arg0];
    if (!def) return null;
    if (!state().ball) return null;          // 原版 if (instance_exists(obj_ParNubby))
    const col = choose([1, 2, 3, 4, 5]);
    const e = addSummon(def, gridX(col), -20);
    e.vy = 30;                               // Create:1 vspeed = 30
    return e;
  }

  // case 7 / 8（scr_SummonEntity:109-120）
  function spawnOrb(arg0) {
    const def = DEFS[arg0];
    if (!def) return null;
    if (!state().ball) return null;                 // if (instance_exists(obj_ParNubby))
    const x = irandomRange(701, 1100);
    const y = irandomRange(359, 830);
    const e = addSummon(def, x, y);
    const ang = irandom(360) * Math.PI / 180;       // Create:2 direction = irandom(360)
    e.vx = Math.cos(ang) * def.speed;               // Create:1 speed = 12 / 20
    e.vy = Math.sin(ang) * def.speed;
    e.hitCells = [];                                // Create:3-4 MeatOrbList = ds_list_create()
    e.bbox = def.bbox;                              // obj_Smn_MeatOrb/DiseaseOrb bbox 64×64
    if (state().itemSfx) playSfx("au_MeatNoise", 0.5);   // Create:5-8
    return e;
  }

  // case 15 / 16（scr_SummonEntity:233-262）
  function spawnBeachBall(arg0) {
    const def = DEFS[arg0];
    if (!def) return null;
    const e = addSummon(def, 944, 355);             // _OriginX=944 / _OriginY=355，层 "Ent"
    e.bounced = 0;                                  // Create:2 Bounced = 0
    e.streamers = def.streamers;                    // Create:3 StreamerCount = 5 / 8
    e.intensity = 3;                                // Create:4 Intensity = 3
    e.power = 15;                                   // Create:5 Power = 15
    e.offsetRad = 60;                               // Create:6 OffsetRad = 60
    const dir = 270 + choose([7, 15, 20, 25, 30, 40, 50]) * choose([1, -1]);   // motion_add(_Dir, 23)
    const ang = dir * Math.PI / 180;
    e.vx = Math.cos(ang) * 23;                      // motion_add：从 speed 0 加 23
    e.vy = Math.sin(ang) * 23;
    return e;
  }

  // obj_Confetti（BeachBall/MegaBeachBall Alarm_0 爆出；C 口径「视觉近似」）
  function spawnConfetti(x, y, deg, power, intensity, owner) {
    const s = st();
    s.seq += 1;
    const rad = deg * Math.PI / 180;
    const e = {
      kind: "confetti", id: s.seq, obj: "Confetti", sprite: "confetti",
      w: 16, h: 16, depth: 501, frames: 1,
      x: x, y: y,
      vx: Math.cos(rad) * power, vy: Math.sin(rad) * power,
      gravity: GRAVITY, frame: 0, angle: 0,
      blend: choose(CONFETTI_BLENDS),               // Create:8 image_blend = choose(7 色)
      streamIntensity: intensity,                    // StreamIntensity
      summonedBy: owner,                            // SummonedBy
      alarm0: CONFETTI_ALARM,                       // Create:7 alarm_set(0,45)
      age: 0, dead: false
    };
    s.confetti.push(e);
    st().stats.confetti += 1;
    return e;
  }

  /* ---------------- B4：case5 / case6 / case19 生成 ---------------- */
  // scr_SummonEntity case5（:84-96）：i=0,1 → x=836+i*109, y=312, speed=8,
  // direction = point_direction(x,y,960,540) + irandom(10)*choose(1,-1),
  // image_blend = choose(#99EBFF,#FFFF66,#FF99FF)
  function spawnClay(arg0) {
    const out = [];
    for (let i = 0; i < 2; i++) {
      const x = 836 + i * 109;
      const y = 312;
      const base = Math.atan2(540 - y, 960 - x) * 180 / Math.PI;
      const deg = base + irandom(10) * choose([1, -1]);
      const rad = deg * Math.PI / 180;
      const def = DEFS[5];
      const e = addSummon(def, x, y);
      e.vx = Math.cos(rad) * def.speed;
      e.vy = Math.sin(rad) * def.speed;
      e.blend = choose(CLAY_BLENDS);          // case5 image_blend
      e.hits = 0; e.hitMax = def.hitMax;      // Create:2 ClayBallHitMax = 2
      out.push(e);
    }
    return out;
  }
  // case6（:97-108）：同位置、speed=12、无初始 blend
  function spawnClayPrism(arg0) {
    const out = [];
    for (let i = 0; i < 2; i++) {
      const x = 836 + i * 109;
      const y = 312;
      const base = Math.atan2(540 - y, 960 - x) * 180 / Math.PI;
      const deg = base + irandom(10) * choose([1, -1]);
      const rad = deg * Math.PI / 180;
      const def = DEFS[6];
      const e = addSummon(def, x, y);
      e.vx = Math.cos(rad) * def.speed;
      e.vy = Math.sin(rad) * def.speed;
      e.hits = 0; e.hitMax = def.hitMax;      // Create:2 ClayBallHitMax = 5
      out.push(e);
    }
    return out;
  }
  // case19（:263-268）：x = irandom_range(680,1190), y = 346
  function spawnEggsac(arg0) {
    const def = DEFS[19];
    const e = addSummon(def, irandomRange(680, 1190), 346);
    e.scale = 0;                              // Create:2-3 EggsacScale = 0
    e.rollFrame = 0;
    return e;
  }

  function view(e) {
    if (!e) return null;
    return {
      id: e.id, obj: e.obj, x: e.x, y: e.y, vx: e.vx, vy: e.vy,
      frame: e.frame, blend: e.blend, strawMult: e.strawMult,
      tarGrid: e.tarGrid ? { x: e.tarGrid.x, y: e.tarGrid.y } : null,
      bounced: e.bounced == null ? undefined : e.bounced,
      streamers: e.streamers, alarm0: e.alarm0,
      hitMax: e.hitMax, hits: e.hits, scale: e.scale, flip: !!e.flip,
      hitCells: e.hitCells ? e.hitCells.slice() : undefined
    };
  }

  /**
   * scr_SummonEntity(arg0, arg1) 的 1:1 入口。
   * B1 实现 case 1/2/3/4/9/10/11/12（6 个投射物）；B2 追加 case 7/8/15/16（4 个碰撞型）；
   * 其余（5/6/19 与死代码 17/18）记入 audit().unsupported。
   * @returns {{id,obj,x,y,vx,vy,frame,blend,strawMult,tarGrid}|Array|null}
   */
  function spawn(arg0) {
    const a = Number(arg0) | 0;
    const s = st();
    let out = null;
    switch (a) {
      case 1: out = spawnQuill(); break;
      case 2: out = spawnQuillPair(); break;
      case 3:
      case 4: out = spawnTargeted(a); break;
      case 9: out = spawnStraw(false); break;
      case 10: out = spawnStraw(true); break;
      case 11:
      case 12: out = spawnEggMissile(a); break;
      case 7:
      case 8: out = spawnOrb(a); break;
      case 15:
      case 16: out = spawnBeachBall(a); break;
      case 5: out = spawnClay(a); break;
      case 6: out = spawnClayPrism(a); break;
      case 19: out = spawnEggsac(a); break;
      default:
        s.stats.unsupported[a] = (s.stats.unsupported[a] || 0) + 1;
        out = null;
    }
    return Array.isArray(out) ? out.map(view) : (out ? view(out) : null);
  }

  /* ---------------- 命中体（TackHit / SwordHit） ---------------- */
  function spawnHit(parent) {
    const def = (parent.obj === "Tack") ? HIT_DEFS[3] : HIT_DEFS[4];
    if (!def) return null;
    const s = st();
    s.seq += 1;
    const e = {
      kind: "hit",
      id: s.seq,
      obj: def.obj,
      sprite: def.sprite,
      w: def.w, h: def.h,
      ox: def.ox, oy: def.oy,       // sprite origin（GM 把 origin 对齐到实例 x,y）
      depth: 501,
      // Tack/Sword Step:8 instance_create_layer(TarGrid.x-20, TarGrid.y-20, "Prompts", ...)
      x: parent.tarGrid.x - 20,
      y: parent.tarGrid.y - 20,
      frame: parent.frame,
      tarGrid: parent.tarGrid,
      maxPops: def.maxPops,
      jackPops: 0,
      alarm0: HIT_INTERVAL,
      alarm1: HIT_ALARM,
      age: 0,
      dead: false
    };
    s.hits.push(e);
    st().stats.hits += 1;
    return e;
  }

  // TackHit/SwordHit Alarm_0（gml_Object_obj_Smn_TackHit_Alarm_0.gml:1-32 / SwordHit:1-32）
  function stepHit(e) {
    const s = state();
    // Alarm_1：90 帧自毁（Create:3）
    e.alarm1 -= 1;
    if (e.alarm1 <= 0) { e.dead = true; return; }
    // Step：目标不存在 → 自毁（Step_0:1-11）
    const p = pegAtGrid(e.tarGrid.x, e.tarGrid.y);
    if (!p) { e.dead = true; return; }
    // Alarm_0
    if (e.alarm0 > 0) {
      e.alarm0 -= 1;
      if (e.alarm0 === 0) {
        if (e.jackPops < e.maxPops) {
          if (!p.pop && p.base >= 1) {
            e.alarm0 = HIT_INTERVAL;
            if (p.id <= 1) {    // MyPegID <= 1
              // 原版 audio_play_sound(au_SharpShot,2,0,0.75)：两者 volume 都是 0.75；
              // SwordHit 另有 pitch 0.65（宿主 sfx 只支持音量，未实现）
              if (s.itemSfx) playSfx("au_SharpShot", 0.75);
              emitParts(10, p.x, p.y, "#ffd36e", 3, 30);   // scr_Part_SunExplode(ParticleLvl*10) 轻量近似
            }
            H.prim.popPeg(p, "Summon", 0);   // scr_PopPeg(peg, -1, 0)
            st().stats.pops += 1;
            e.jackPops += 1;
          } else {
            e.dead = true;
          }
        } else {
          e.dead = true;
        }
      }
    }
  }

  /* ---------------- 爆炸（obj_SmExplosion 轻量） ---------------- */
  function spawnExplosion(x, y, tx, ty, peg) {
    const s = st();
    s.seq += 1;
    const e = {
      kind: "explosion",
      id: s.seq,
      x: x, y: y, tx: tx, ty: ty,
      target: peg || null,
      delay: EXPLOSION_DELAY,
      age: 0, life: EXPLOSION_LIFE,
      depth: 500,
      dead: false
    };
    s.explosions.push(e);
    st().stats.explosions += 1;
    return e;
  }

  function stepExplosion(e) {
    e.age += 1;
    // obj_SmExplosion Step:1-2
    e.x += (e.tx - e.x) / 2;
    e.y += (e.ty - e.y) / 2;
    // Alarm_1（1 帧后）：目标存活 → pop
    if (e.delay > 0) {
      e.delay -= 1;
      if (e.delay === 0 && e.target && !e.target.pop && e.target.base >= 1) {
        H.prim.popPeg(e.target, "Explosion", 0);   // scr_PopPeg(id, "Explosion", 0)
        st().stats.pops += 1;
      }
    }
    // Alarm_0：18 帧自毁
    if (e.age >= e.life) e.dead = true;
  }

  /* ---------------- 每帧推进 ---------------- */
  function stepSummon(e) {
    e.age += 1;
    // 动画（Tack image_speed=0 固定帧；Sword 默认 image_speed=1）
    if (e.frames > 1 && !e.fixedFrame) e.frame = (e.frame + 1) % e.frames;

    if (e.obj === "Quill") return stepQuill(e);
    if (e.obj === "Tack" || e.obj === "Sword") return stepTackSword(e);
    if (e.obj === "Straw") return stepStraw(e);
    if (e.obj === "EggMissile" || e.obj === "OstrichEggMissile") return stepEgg(e);
    if (e.obj === "MeatOrb" || e.obj === "DiseaseOrb") return stepOrb(e);
    if (e.obj === "BeachBall" || e.obj === "MegaBeachBall") return stepBeachBall(e);
    if (e.obj === "ClayBall" || e.obj === "ClayPrism") return stepClay(e);
    if (e.obj === "Eggsac") return stepEggsac(e);
    e.dead = true;
  }

  // Quill Step（gml_Object_obj_Smn_Quill_Step_0.gml:1-17）
  function stepQuill(e) {
    e.vy += e.gravity;                       // gravity = global.Gravity
    const ny = e.y + e.vy;
    const p = pegAtPoint(e.x, ny);            // position_meeting(x, y+vspeed, obj_ParPeg)
    if (p) {
      H.prim.popPeg(p, "Summon", 0);          // scr_PopPeg(_Tar, -1, 0)
      st().stats.pops += 1;
      e.dead = true;
      return;
    }
    e.y = ny;
    if (e.y > ROOM_H) e.dead = true;          // Step:14-17
  }

  // Tack / Sword Step（gml_Object_obj_Smn_Tack_Step_0.gml:1-22）
  function stepTackSword(e) {
    // Step:1 scr_Part_SBall(scr_PartAmt(2), x, y) —— 每帧身后 2 个粒子
    emitParts(2, e.x, e.y, "#dfe9f5", 2, 60);
    e.vy += e.gravity;
    const g = e.tarGrid;
    if (!g) { e.y += e.vy; if (e.y > ROOM_H) e.dead = true; return; }
    const p = pegAtGrid(g.x, g.y);
    if (p) {
      const ny = e.y + e.vy;
      // Step:6 position_meeting(x, y+vspeed, TarGrid) || (y+vspeed) >= TarGrid.y
      if (pointInGrid(e.x, ny, g.x, g.y) || ny >= g.y) {
        e.dead = true;
        spawnHit(e);
        return;
      }
    }
    e.y += e.vy;
    if (e.y > ROOM_H) e.dead = true;
  }

  // Straw Step + Collision（gml_Object_obj_Smn_Straw_Step_0.gml:1-18 / Collision_obj_ParPeg.gml:1-20）
  function stepStraw(e) {
    e.alarm0 -= 1;
    if (e.alarm0 <= 0) { e.dead = true; return; }   // Alarm_0:1 instance_destroy
    const x1 = e.x, y1 = e.y;
    const x2 = x1 + e.vx, y2 = y1 + e.vy;
    // 扫掠碰撞：取路径上第一个命中的存活钉
    let best = null, bestT = 2;
    const r = pegR();
    for (const p of state().pegs) {
      if (!p || p.pop || p.base < 1) continue;
      const h = segCircle(x1, y1, x2, y2, p.x, p.y, r);
      if (h.hit && h.t < bestT) { best = p; bestT = h.t; }
    }
    if (best) {
      // Collision:7-14（原版只对 obj_Peg 生效；灰盒 PegDead 永久 false，等价 !pop）
      const gained = baseNum(best.id) * e.strawMult;   // scr_AddNumber(PegNum*StrawMult, other, -1)
      if (gained > 0) H.prim.addNumber(gained, best.x, best.y, "Summon");
      if (H.prim.popPeg(best, "Summon", 0)) st().stats.pops += 1;   // scr_PopPeg(other, -1, 0)
      if (state().itemSfx) playSfx("au_StrawHit", 1);
      emitParts(20, best.x, best.y, "#ffb0b0", 3, 30);
      e.dead = true;
      return;
    }
    e.x = x2; e.y = y2;
    e.angle = Math.atan2(e.vy, e.vx);
    // Step:18 scr_Part_SBall(scr_PartAmt(1), x-lengthdir_x(speed,direction), y-lengthdir_y(...))
    emitParts(1, x1, y1, "#dfe9f5", 1, 60);
    // Step:2-17 出界 ±200
    if (e.x > ROOM_W + STRAW_EDGE || e.x < -STRAW_EDGE ||
        e.y > ROOM_H + STRAW_EDGE || e.y < -STRAW_EDGE) e.dead = true;
  }

  // EggMissile / OstrichEggMissile Step
  function stepEgg(e) {
    const vy = e.vy;                                  // 无 gravity，vspeed 恒 30
    const bottom = e.y + e.h / 2;
    const p = pegAtPoint(e.x, bottom + vy);           // position_meeting(x, bbox_bottom+vspeed, obj_AnyPeg)
    if (p) {
      const row = rowOfY(p.y);
      const done = (e.obj === "EggMissile")
        ? explodeRow(e, row)
        : explodeOstrich(e, p, row, colOfX(p.x));     // 原版 bug 原样保留
      if (done) return;
    }
    e.y = e.y + vy;
    if (e.y > ROOM_H) e.dead = true;
  }

  // EggMissile Step:30-61：整行爆炸。返回是否爆了
  function explodeRow(e, row) {
    const rowY = gridY(row);
    const targets = livePegs().filter(function (p) { return Math.abs(p.y - rowY) < 1; });
    if (!targets.length) return false;
    // 原版 with 作用域内 instance_create_layer(x, y) → 爆炸直接生成在钉位置（TarX/TarY=钉坐标）
    for (const p of targets) spawnExplosion(p.x, p.y, p.x, p.y, p);
    emitParts(20, e.x, e.y, "#ffd36e", 4, 40);   // scr_Part_SunExplode(scr_PartAmt(20))
    e.dead = true;                               // scr_FX_Explosion + instance_destroy
    return true;
  }

  // OstrichEggMissile Step:49-111
  // 原版 bug（第 96 行）：第二段「按列」循环里 with(ds_list_find_value(_EggHitList, i))
  // 错用了行列表 _EggHitList。按源码原样实现；越界（列列表比行列表长）时
  // ds_list_find_value 返回 undefined，灰盒安全跳过（运行时 GM 行为未证实，报告标注）。
  function explodeOstrich(e, tar, row, col) {
    let exploded = false;
    const rowY = gridY(row);
    const rowList = livePegs().filter(function (p) { return Math.abs(p.y - rowY) < 1; });
    let colList = [];
    if (col >= 1) {
      const colX = gridX(col);
      colList = livePegs().filter(function (p) {
        return Math.abs(p.x - colX) < 1 && p !== tar;
      });
    }
    // 原版 with 作用域内 x,y = 钉坐标
    for (const p of rowList) { spawnExplosion(p.x, p.y, p.x, p.y, p); exploded = true; }
    for (let i = 0; i < colList.length; i++) {
      const p = rowList[i];                       // ★ 原版 bug：应为 colList[i]
      if (!p) continue;
      spawnExplosion(p.x, p.y, p.x, p.y, p);
      exploded = true;
    }
    if (exploded) {
      emitParts(20, e.x, e.y, "#ffd36e", 4, 40);
      e.dead = true;
    }
    return exploded;
  }

  // MeatOrb / DiseaseOrb Step（gml_Object_obj_Smn_MeatOrb_Step_0.gml:1-39）
  // DiseaseOrb 差异：Step:41 scr_Part_Guts(scr_PartAmt(2), spr_Part_Disease)
  function stepOrb(e) {
    if (!state().ball) { e.dead = true; return; }          // Step:1-4 无球自毁
    const r = e.bbox || e.w / 2;                          // bbox 半宽（MeatOrb 64×64 → 32）
    // Step:5-35：place_meeting(x,y,obj_ParPeg) → instance_nearest → GridVal 去重 → pop
    const peg = nearestPeg(e.x, e.y, r + pegR());
    if (peg) {
      const gv = peg.rIdx * 5 + peg.cIdx;                  // obj_GridCell.GridVal（灰盒格子编号等价）
      if (e.hitCells.indexOf(gv) < 0) {                    // MeatOrbList 去重
        e.hitCells.push(gv);
        H.prim.popPeg(peg, "Summon", 0);                   // scr_PopPeg(_Tar,-1,0)
        st().stats.pops += 1;
      }
    }
    // 运动（GM speed/direction；无 gravity/friction）
    e.x += e.vx;
    e.y += e.vy;
    // Collision obj_ParWall：move_bounce_solid(0) + ds_list_clear(MeatOrbList)
    if (bounceWalls(e, r)) e.hitCells.length = 0;
    if (e.obj === "DiseaseOrb") emitParts(2, e.x, e.y + r * 0.4, "#8fbf6a", 2, 30);   // scr_Part_Guts 轻量
  }

  // BeachBall / MegaBeachBall Step（Step_0:1-8 / Mega 追加 Step:9 SparkleTrail）
  function stepBeachBall(e) {
    // Alarm_0 先于 Step（GM 事件序 Alarm → Step → 内置运动 → Collision）
    if (e.alarm0 > 0) {
      e.alarm0 -= 1;
      if (e.alarm0 === 0) { burstStreamers(e); return; }
    }
    // Step:1-8：friction 判断用运动前 speed
    const spd0 = Math.hypot(e.vx, e.vy);
    const fric = spd0 >= DEFRIC ? DEFRIC : 0;
    // 内置运动：gravity → friction → speed clamp(MaxSpd) → 移动
    e.vy += e.gravity;
    let spd = Math.hypot(e.vx, e.vy);
    spd = Math.max(0, spd - fric);
    spd = Math.min(spd, MAXSPD);
    const dir = Math.atan2(e.vy, e.vx);
    e.vx = Math.cos(dir) * spd;
    e.vy = Math.sin(dir) * spd;
    e.x += e.vx;
    e.y += e.vy;
    if (e.obj === "MegaBeachBall") emitParts(3, e.x, e.y, "#bfe0ff", 2, 26);   // scr_Part_SparkleTrail(3)
    // Collision obj_AnyPeg（MyPegID==0 与默认分支在灰盒等价：仅为存活钉）
    const peg = nearestPegApproaching(e.x, e.y, e.vx, e.vy, e.w / 2 + pegR());
    if (peg) {
      e.bounced += 1;
      if (e.bounced === 2) e.alarm0 = 1;                    // Alarm_0 1 帧后爆彩带
      if (state().itemSfx) playSfx("au_BloodRain", 1);      // 音调 0.8+Bounced*0.5（宿主无 pitch）
      bounceOffPeg(e, peg);
      const deg = dirDeg(e.vx, e.vy);
      if (!(deg > 135 || deg < 45)) setDir(e, deg + choose([-3, -2, 0, 2, 3]));   // 45..135 微调
    }
    // Collision obj_KillZone：instance_destroy()（灰盒用出界近似）
    if (e.x < -200 || e.x > ROOM_W + 200 || e.y < -200 || e.y > ROOM_H + 200) e.dead = true;
  }

  // BeachBall/MegaBeachBall Alarm_0（Alarm_0:1-30）：StreamerCount 个 obj_Confetti
  function burstStreamers(e) {
    if (state().itemSfx) playSfx("au_BeachBallPop", 1);     // 音调 1.2/1.3（无 pitch）
    const spacing = 360 / e.streamers;
    for (let i = 0; i < e.streamers; i++) {
      const deg = i * spacing + irandom(15) * choose([1, -1]);
      const rad = deg * Math.PI / 180;
      let cx = e.x, cy = e.y;
      if (e.offsetRad > 0) {                                // OffsetRad=60 沿 direction 偏移
        cx += Math.cos(rad) * e.offsetRad;
        cy += Math.sin(rad) * e.offsetRad;
      }
      spawnConfetti(cx, cy, deg, e.power, e.intensity, e.id);
    }
    e.dead = true;
    st().stats.bursts += 1;
  }

  // obj_Confetti Step（Step_0:1-15）+ Alarm_0:1 + Collision ParWall:1
  function stepConfetti(e) {
    // Step:1 scr_Part_PartStreamer(x,y,scr_PartAmt(StreamIntensity))
    emitParts(e.streamIntensity, e.x, e.y, e.blend, 2, 22);
    // Step:4-10（移动前）：碰存活钉 → scr_PopPeg(...,"Confetti",0) + 自毁
    const peg = nearestPegApproaching(e.x, e.y, e.vx, e.vy, e.w / 2 + pegR());
    if (peg) {
      H.prim.popPeg(peg, "Confetti", 0);
      st().stats.pops += 1;
      e.dead = true;
      return;
    }
    // Step:4 friction = global.DefFric*5（运动前设置）
    // 内置运动：gravity → friction → 移动
    e.vy += e.gravity;
    let spd = Math.hypot(e.vx, e.vy);
    spd = Math.max(0, spd - CONFETTI_FRIC);
    const dir = Math.atan2(e.vy, e.vx);
    e.vx = Math.cos(dir) * spd;
    e.vy = Math.sin(dir) * spd;
    e.x += e.vx;
    e.y += e.vy;
    // Collision obj_ParWall：move_bounce_solid(1)
    bounceWalls(e, e.w / 2);
    // Step:12-15 出屏自毁 / Alarm_0 45 帧自毁
    if (e.y > ROOM_H) { e.dead = true; return; }
    e.alarm0 -= 1;
    if (e.alarm0 <= 0) e.dead = true;
  }

  /* ---------------- 帧驱动 ---------------- */
  /* ---------------- B4：ClayBall / ClayPrism / Eggsac 物理 ---------------- */
  // scr_RainbowFade(arg0)：make_color_hsv((current_time/arg0)%255,255,255)
  // current_time 是毫秒；灰盒用 Date.now() 近似（推导：相位/周期未逐帧核对）
  function rainbowColor(div) {
    const h = ((Date.now() / div) % 255) / 255 * 6;
    const i = Math.floor(h) % 6, f = h - Math.floor(h);
    const q = 1 - f, t = f;
    let r = 0, g = 0, b = 0;
    if (i === 0) { r = 1; g = t; }
    else if (i === 1) { r = q; g = 1; }
    else if (i === 2) { g = 1; b = t; }
    else if (i === 3) { g = q; b = 1; }
    else if (i === 4) { r = t; b = 1; }
    else { r = 1; b = q; }
    const hex = function (v) { return Math.round(v * 255).toString(16).padStart(2, "0"); };
    return "#" + hex(r) + hex(g) + hex(b);
  }
  // Collision obj_AnyPeg:5-29 的 WallHit1/2/3/5 与 CounterWallHits
  function bumpWallHit(s) {
    s.wallHits.total += 1;                    // CounterWallHits += 1
    for (let i = 0; i < WALL_HIT_TIERS.length; i++) {
      const tier = WALL_HIT_TIERS[i];
      const key = "w" + tier;                 // WallHit1/WallHit2/WallHit3/WallHit5
      s.wallHits[key] += 1;
      if (s.wallHits[key] >= tier) {          // 达 1/2/3/5 次 → scr_GameEv("HitWallN")
        H.bus.emit("HitWall" + tier);
        s.wallHits[key] = 0;                  // 触发后清零
      }
    }
  }
  // ClayBall/ClayPrism 死亡（Destroy 事件）
  function killClay(e) {
    if (e.obj === "ClayBall") {
      playSfx("au_ClayBall2", 0.7);           // Destroy:1-4
    } else {
      playSfx("au_ClayBall3", 0.7);           // ClayPrism Destroy
    }
    emitParts(partAmt(17), e.x, e.y, e.obj === "ClayBall" ? "#c8d8ff" : e.blend, 3, 26);
    // scr_Part_NewLife(scr_PartAmt(17)) —— 灰盒用 S.parts 近似（视觉近似）
  }
  function stepClay(e) {
    const s = st();
    // ClayPrism Step:1 image_blend = scr_RainbowFade(10)（每帧变色）
    if (e.obj === "ClayPrism") e.blend = rainbowColor(10);
    // Step:1 speed = clamp(speed, 0, global.MaxSpd)
    const spd = Math.hypot(e.vx, e.vy);
    if (spd > MAXSPD) { const k = MAXSPD / spd; e.vx *= k; e.vy *= k; }
    // Step:2-5 if (y >= 1130) instance_destroy();
    if (e.y >= 1130) { e.dead = true; killClay(e); return; }
    // 重力（Create:1 gravity = global.Gravity）
    e.vy += (e.gravity == null ? GRAVITY : e.gravity);
    e.x += e.vx; e.y += e.vy;
    // Collision obj_AnyPeg：UTMT 表里 obj_ParPeg/obj_Peg/obj_AnyPeg solid=True，
    // 所以 default 分支（other.solid==true）对所有钉成立 → 一律反弹。
    const p = nearestPeg(e.x, e.y, (e.bbox || e.w / 2) + pegR());
    if (!p) return;
    bounceOffPeg(e, p);                       // scr_BounceAndCol / move_bounce_solid(1) 等价
    bumpWallHit(s);
    // Collision obj_AnyPeg:30 scr_FlyingNumber(x,y,16764159,scr_Text("clayball_hitwall"),2,1)
    // scr_Text("clayball_hitwall") = "Hit!"（NNF_Full_LocalizationEN.csv）；灰盒无本地化表，直接写 EN 文案
    s.floats.push({ x: e.x, y: e.y, t: 0, life: FLY_LIFE, text: "Hit!", color: FLY_COLOR, font: FLY_FONT });
    // :31 ClayBallHits += 1
    e.hits = (e.hits || 0) + 1;
    s.stats.clayHits += 1;
    // :32-35 if (ClayBallHits == ClayBallHitMax) instance_destroy();
    if (e.hits >= (e.hitMax || 2)) { e.dead = true; killClay(e); return; }
    // :36-39 else if (global.ItemSfx) au_ClayBall1（ClayBall）/ au_ClayBall2（ClayPrism :39）
    playSfx(e.obj === "ClayBall" ? "au_ClayBall1" : "au_ClayBall2", 0.7);
    // ClayPrism :31/:74 scr_Part_ClayPrism(scr_PartAmt(12), image_blend)
    if (e.obj === "ClayPrism") emitParts(partAmt(12), e.x, e.y, e.blend, 4, 20);
  }
  function stepEggsac(e) {
    const s = st();
    // Step:1-2 EggsacScale += 0.15; clamp(0,1)
    e.scale = Math.min(1, (e.scale == null ? 0 : e.scale) + EGGSAC_SCALE_STEP);
    // Step:3-12 sign(hspeed) >= 0 → image_xscale = +EggsacScale，否则 -EggsacScale（镜像）
    e.flip = e.vx < 0;
    // Step:14-21 摩擦（abs(speed) >= DefFric → DefFric，否则 0）
    let spd = Math.hypot(e.vx, e.vy);
    const fric = spd >= DEFRIC ? DEFRIC : 0;
    spd = Math.max(0, spd - fric);
    // Step:22 speed = clamp(speed, 0, MaxSpd)
    spd = Math.min(spd, MAXSPD);
    // :13 image_speed = global.RollSpd * speed → 帧推进
    e.frame = (e.frame + ROLL_SPD * spd) % e.frames;
    if (spd > 0) { const k = spd / Math.max(1e-6, Math.hypot(e.vx, e.vy)); e.vx *= k; e.vy *= k; }
    // 重力
    e.vy += (e.gravity == null ? GRAVITY : e.gravity);
    e.x += e.vx; e.y += e.vy;
    // Collision obj_KillZone:1 instance_destroy()：出界先于反弹判定
    if (e.y > ROOM_H + 200 || e.x < -200 || e.x > ROOM_W + 200) { e.dead = true; return; }
    // Collision obj_AnyPeg case 0（墙钉）：au_EggsacBounce + move_bounce_solid(1)
    // + direction 在 45..135 内时 + choose(-3,-2,0,2,3)
    if (bounceWalls(e, e.bbox || e.w / 2)) {
      playSfx("au_EggsacBounce", 1);          // :4-7
      const deg = dirDeg(e.vx, e.vy);
      if (deg <= 135 && deg >= 45) setDir(e, deg + choose([-3, -2, 0, 2, 3]));   // :9-15
    }
    // case 1 / default：scr_PegCol(0/1,"Eggsac") —— 撞钉 pop（钉死，蛋囊继续）
    // 灰盒无 MyPegID 类型区分；所有 ParPeg 在 UTMT 里 solid=True、可 pop → 按 case 1 处理（推导）
    const p = nearestPeg(e.x, e.y, (e.bbox || e.w / 2) + pegR());
    if (p && !p.pop && p.base >= 1) {
      H.prim.popPeg(p, "Eggsac", 0);
      s.stats.eggsacPops += 1;
    }
  }

  function tick() {
    if (!H) return false;
    const s = st();
    // 用快照推进：本帧内新建的实体（命中体/爆炸）从下一帧才开始 Step/Alarm，
    // 与原版 GameMaker「帧开始时确定事件列表」一致（Create 当帧不跑 Step/Alarm）。
    const listSnap = s.list.slice();
    const hitsSnap = s.hits.slice();
    const explSnap = s.explosions.slice();
    const confSnap = s.confetti.slice();
    for (const e of listSnap) if (!e.dead) stepSummon(e);
    for (const e of hitsSnap) if (!e.dead) stepHit(e);
    for (const e of explSnap) if (!e.dead) stepExplosion(e);
    for (const e of confSnap) if (!e.dead) stepConfetti(e);
    // B4：scr_FlyingNumber 飘字推进（type=1 → 30 帧）
    for (const f of s.floats) { f.t += 1; if (f.t >= f.life) f.dead = true; }
    // B5：宝石队列（每 3 帧出队一个；爆发在出队帧同步生成）
    stepEnchQueue();
    // 清理
    if (s.list.some(function (e) { return e.dead; })) s.list = s.list.filter(function (e) { return !e.dead; });
    if (s.hits.some(function (e) { return e.dead; })) s.hits = s.hits.filter(function (e) { return !e.dead; });
    if (s.explosions.some(function (e) { return e.dead; })) s.explosions = s.explosions.filter(function (e) { return !e.dead; });
    if (s.confetti.some(function (e) { return e.dead; })) s.confetti = s.confetti.filter(function (e) { return !e.dead; });
    if (s.floats.some(function (f) { return f.dead; })) s.floats = s.floats.filter(function (f) { return !f.dead; });
    return true;
  }

  /* ---------------- 绘制 ---------------- */
  let _ctx = null;
  function getCtx() {
    if (_ctx) return _ctx;
    try {
      const cv = (typeof document !== "undefined") ? document.getElementById("cv") : null;
      _ctx = cv && cv.getContext ? cv.getContext("2d") : null;
    } catch (e) { _ctx = null; }
    return _ctx;
  }
  function artLog(n, x, y, w, h, flip) {
    const s = state();
    if (Array.isArray(s.artLog)) s.artLog.push({ k: "art", n: n, x: x, y: y, w: w, h: h, flip: flip ? 1 : 0 });
  }
  function drawSprite(name, x, y, w, h, alpha, rot, flipX) {
    artLog(name + ".png", x, y, w, h, flipX);
    const art = window.NNF_ART;
    if (!art || !art.img || !art.img[name + ".png"]) return false;
    const ctx = getCtx();
    if (!ctx) return false;
    ctx.save();
    if (typeof alpha === "number") ctx.globalAlpha = alpha;
    ctx.translate(x, y);
    if (rot) ctx.rotate(rot);
    if (flipX) ctx.scale(-1, 1);           // 原版 image_xscale 取负（obj_Smn_Eggsac_Step_0:3-12）
    ctx.drawImage(art.img[name + ".png"], -w / 2, -h / 2, w, h);
    ctx.restore();
    return true;
  }
  // image_blend 近似：宿主 tintedSprite 未暴露到 window，B1 先退回原色绘制（报告标注）
  /* ---------------- B4：本地着色与位图字（方案 A，index.html 零改动） ----------------
   * index.html 的 tintedSprite(:1545-1561) 与 drawBmp(:1611-1646) 都是文件内函数、
   * 未暴露到 window。这里复制同一算法自建 canvas 缓存：只依赖 window.NNF_ART /
   * window.NNF_FONTS（fonts.js:2 主动挂在 window 上），不碰 index.html。
   */
  const _tintCache = {};
  function tintSprite(name, color) {
    const key = name + "|" + color;
    if (_tintCache[key] !== undefined) return _tintCache[key];
    const art = window.NNF_ART;
    const im = art && art.img ? art.img[name + ".png"] : null;
    if (!im || !im.complete || !im.naturalWidth) return (_tintCache[key] = null);
    try {
      const c = document.createElement("canvas");
      c.width = im.width; c.height = im.height;
      const g = c.getContext("2d");
      g.drawImage(im, 0, 0);
      g.globalCompositeOperation = "multiply";     // 与 tintedSprite 同三步
      g.fillStyle = color;
      g.fillRect(0, 0, c.width, c.height);
      g.globalCompositeOperation = "destination-in";
      g.drawImage(im, 0, 0);
      return (_tintCache[key] = c);
    } catch (e) { return (_tintCache[key] = null); }
  }
  function drawBlended(name, x, y, w, h, blend, rot) {
    if (!blend) return drawSprite(name, x, y, w, h, 1, rot);
    const c = tintSprite(name, blend);
    if (!c) return drawSprite(name, x, y, w, h, 1, rot);   // 贴图未就绪：退原色
    const c2 = getCtx();
    if (!c2) return false;
    if (S.artLog) S.artLog.push({ k: "art", n: name, x: x, y: y, w: w, h: h });
    c2.save();
    if (rot) { c2.translate(x, y); c2.rotate(rot); c2.drawImage(c, -w / 2, -h / 2, w, h); }
    else c2.drawImage(c, x - w / 2, y - h / 2, w, h);
    c2.restore();
    return true;
  }

  /* ---------------- B4：本地位图字（scr_FlyingNumber） ----------------
   * clayball_hitwall 飘字是 0xFFCCFF、30 帧寿命，与 S.fx（固定绿、50 帧）不同，
   * 不能复用宿主 drawFx；这里按 index.html drawBmp 的切片逻辑自绘。
   */
  const _bmpCache = {};
  function bmpWidth(font, text) {
    const F = window.NNF_FONTS;
    const d = F && F.ready && F.data ? F.data[font] : null;
    if (!d) return String(text).length * 16;
    let w = 0;
    for (const ch of String(text)) {
      const g = d.glyphs[ch.codePointAt(0)];
      if (g) w += g[4];
    }
    return w;
  }
  function fontAtlas(font, color) {
    const key = font + "|" + color;
    if (_bmpCache[key] !== undefined) return _bmpCache[key];
    const F = window.NNF_FONTS;
    const src = F && F.img ? F.img[font] : null;
    if (!src || !src.complete || !src.naturalWidth) return (_bmpCache[key] = null);
    try {
      const c = document.createElement("canvas");
      c.width = src.width; c.height = src.height;
      const g = c.getContext("2d");
      g.drawImage(src, 0, 0);
      g.globalCompositeOperation = "source-in";     // 与 drawBmp 同算法
      g.fillStyle = color;
      g.fillRect(0, 0, c.width, c.height);
      return (_bmpCache[key] = c);
    } catch (e) { return (_bmpCache[key] = null); }
  }
  function drawBmpLocal(font, text, x, y, color, align, valign) {
    const c2 = getCtx();
    if (!c2) return false;
    const F = window.NNF_FONTS;
    const d = F && F.ready && F.data ? F.data[font] : null;
    const atlas = fontAtlas(font, color);
    if (!d || !atlas) {                      // atlas 未就绪：退系统字（仅加载瞬间）
      c2.save();
      c2.font = "24px sans-serif";
      c2.fillStyle = color;
      c2.textAlign = align === "left" ? "left" : (align === "right" ? "right" : "center");
      c2.textBaseline = "middle";
      c2.fillText(String(text), x, y);
      c2.restore();
      return true;
    }
    const s = String(text);
    const w = bmpWidth(font, s);
    let px = x;
    if (align === "center") px -= w / 2;
    else if (align === "right") px -= w;
    const lineH = d.lineHeight || d.ascender || 32;
    const top = valign === "top" ? y : y - lineH / 2;
    for (const ch of s) {
      const g = d.glyphs[ch.codePointAt(0)];
      if (!g) continue;
      c2.drawImage(atlas, g[0], g[1], g[2], g[3], px + g[5], top + (lineH - g[3]) / 2, g[2], g[3]);
      px += g[4];
    }
    return true;
  }

  function drawEntity(e) {
    if (e.kind === "explosion") {
      // 原版 image_speed=1、20fps：每 3 帧一帧，播完 6 帧（0.3s）时 alarm(0,18) 销毁，无 alpha 渐隐
      const fi = Math.floor(e.age / EXPLOSION_FRAME_DIV) % EXPLOSION_SPRITE.length;
      drawSprite(EXPLOSION_SPRITE[fi], e.x, e.y, EXPLOSION_W, EXPLOSION_H, 1);
      return;
    }
    // GM 的 x,y 对齐 sprite origin；灰盒 drawArt 以中心锚点绘制 → 换算成中心坐标
    const cx = e.ox == null ? e.x : e.x + (e.w / 2 - e.ox);
    const cy = e.oy == null ? e.y : e.y + (e.h / 2 - e.oy);
    const name = e.sprite + (e.frames > 1 ? ("_" + (Math.floor(e.frame) % e.frames)) : "_0");
    // obj_Smn_Eggsac_Create_0:2-3 image_xscale = image_yscale = EggsacScale（0 → 逐帧长大）；
    //   Step_0:3-12 sign(hspeed) >= 0 → +EggsacScale，否则 -EggsacScale（镜像）；image_yscale 恒正
    const sc = (e.scale == null) ? 1 : e.scale;
    const w = e.w * sc, h = e.h * sc;
    if (e.blend) drawBlended(name, cx, cy, w, h, e.blend, e.angle);
    else drawSprite(name, cx, cy, w, h, 1, e.angle, !!e.flip);
  }

  function draw() {
    if (!H) return false;
    const s = st();
    const ents = [];
    for (const e of s.list) if (!e.dead) ents.push(e);
    for (const e of s.hits) if (!e.dead) ents.push(e);
    for (const e of s.explosions) if (!e.dead) ents.push(e);
    for (const e of s.confetti) if (!e.dead) ents.push(e);
    if (!ents.length) return true;
    ents.sort(function (a, b) { return (a.depth - b.depth) || (a.id - b.id); });
    for (const e of ents) drawEntity(e);
    // B4：飘字画在最上层（scr_FlyingNumber：上升 + 渐隐）
    const c2 = getCtx();
    if (c2 && s.floats.length) {
      for (const f of s.floats) {
        const a = Math.max(0, 1 - f.t / f.life);
        c2.save();
        c2.globalAlpha = a;
        drawBmpLocal(f.font, f.text, f.x, f.y - f.t * 1.2, f.color, "center", "middle");
        c2.restore();
      }
    }
    return true;
  }

  /* ---------------- 重置 / 审计 ---------------- */
  function reset() {
    state().summons = blankState();
    return true;
  }

  function audit() {
    const s = st();
    return {
      version: VERSION,
      installed: !!H,
      list: s.list.map(view),
      hits: s.hits.map(function (e) {
        return { id: e.id, obj: e.obj, x: e.x, y: e.y, jackPops: e.jackPops, maxPops: e.maxPops, alarm0: e.alarm0, alarm1: e.alarm1 };
      }),
      explosions: s.explosions.map(function (e) { return { id: e.id, x: e.x, y: e.y, age: e.age, life: e.life, tx: e.tx, ty: e.ty }; }),
      confetti: s.confetti.map(function (e) {
        return { id: e.id, x: e.x, y: e.y, vx: e.vx, vy: e.vy, alarm0: e.alarm0, blend: e.blend, age: e.age };
      }),
      floats: s.floats.map(function (f) { return { x: f.x, y: f.y, t: f.t, text: f.text, color: f.color }; }),
      wallHits: JSON.parse(JSON.stringify(s.wallHits)),
      enchQueue: s.enchQueue.map(function (j) { return { gemId: j.gemId, phase: j.phase, x: j.x, y: j.y }; }),
      gemBursts: s.gemBursts.slice(),
      counters: JSON.parse(JSON.stringify(s.counters)),
      stats: JSON.parse(JSON.stringify(s.stats)),
      sfx: s.sfx.slice(),
      unsupported: JSON.parse(JSON.stringify(s.stats.unsupported)),
      defs: Object.keys(DEFS).map(Number).sort(function (a, b) { return a - b; })
    };
  }

  /* ---------------- B5：宝石链（链式包装 + 队列 + 爆发） ---------------- */
  // 链式包装：先调 bosses 的 adapter（trigCount++ / DWARF_GEM_STUB 日志 / pushTrace 全部保留），
  // 再入队爆发。幂等：只包一次，重复 setup 不会把 orig 变成自己。
  function wrapGemEnchant(key, gemId) {
    const hooks = H && H.hooks && H.hooks.enchants;
    if (!hooks) return false;
    const orig = hooks[key];
    if (!orig || orig.__summonGemWrap) return false;
    const wrapped = {
      id: orig.id, obj: orig.obj, name: orig.name, stub: orig.stub,
      __summonGemWrap: true, __orig: orig,
      onPop: function (peg, source) {
        const r = (typeof orig.onPop === "function")
          ? orig.onPop(peg, source)
          : (typeof orig === "function" ? orig(peg, source) : undefined);
        try {
          const s = st();
          const n = (peg && peg.enchState && peg.enchState.trigCount) || 1;
          s.enchQueue.push({
            gemId: gemId, peg: peg, phase: n >= 2 ? 2 : 1,
            x: peg ? peg.x : ROOM_W / 2, y: peg ? peg.y : ROOM_H / 2,
            triggerFrame: H.state.frame              // 触发帧号（tony-engineer 判「已击发」外观用）
          });
        } catch (e) { /* 入队失败不影响宿主 pop 流程 */ }
        return r;
      }
    };
    hooks[key] = wrapped;
    return true;
  }
  function unwrapGemEnchants() {
    try {
      const hooks = H && H.hooks && H.hooks.enchants;
      if (!hooks) return 0;
      let n = 0;
      for (const k of ["DwarfTopaz", "DwarfPeridot"]) {
        const cur = hooks[k];
        if (cur && cur.__summonGemWrap && cur.__orig) { hooks[k] = cur.__orig; n += 1; }
      }
      return n;
    } catch (e) { return 0; }
  }
  // Alarm_1 / Alarm_2 的批量召唤（同步 26 / 100 次）
  function runGemBurst(job) {
    const s = st();
    const isTopaz = job.gemId === GEM_TOPAZ;
    let made = 0, calls = 0;
    if (isTopaz) {
      for (const a of TOPAZ_SEQ) { calls += 1; if (spawn(a) != null) made += 1; }
      playSfx("au_TopazPegSfx", 1);                                  // Alarm_1:29 audio_play_sound(au_TopazPegSfx,2,0,1)
      emitParts(partAmt(25), job.x, job.y, TOPAZ_FIREWORK, 4, 26);    // scr_Part_ColFireworks(scr_PartAmt(25),5081343)
      s.stats.topazBursts = (s.stats.topazBursts || 0) + 1;
    } else {
      for (let i = 0; i < PERIDOT_COUNT; i++) { calls += 1; if (spawn(9) != null) made += 1; }
      emitParts(partAmt(25), job.x, job.y, PERIDOT_FIREWORK, 4, 26);  // Alarm_1:7 fireworks(...,1769395)
      s.stats.peridotBursts = (s.stats.peridotBursts || 0) + 1;
    }
    s.stats.gemBursts += 1;
    s.stats.gemSpawns += made;
    // 供 tony-engineer 绘制「已击发」外观的完整记录：gemId / phase / pegId / x / y / 触发帧 / 爆发帧
    const pegIdx = job.peg ? H.state.pegs.indexOf(job.peg) : -1;
    s.gemBursts.push({
      gemId: job.gemId, phase: job.phase,
      pegId: pegIdx, pegIndex: pegIdx,
      x: job.x, y: job.y,
      calls: calls, made: made,
      triggerFrame: job.triggerFrame,
      frame: H.state.frame
    });
    // Alarm_2 末尾 instance_destroy()：解除宝石绑定（detach 由 bosses API 提供，不改其文件）
    if (job.phase >= 2 && job.peg) {
      try { if (NNF.bosses && typeof NNF.bosses.detach === "function") NNF.bosses.detach(job.peg); }
      catch (e) { /* detach 失败不影响已生成的召唤物 */ }
    }
    return made;
  }
  // obj_EnchQueue Alarm_0：alarm_set(0,3) → 每 3 帧处理队首
  function stepEnchQueue() {
    const s = st();
    s.enchTick += 1;
    if (s.enchTick % ENCH_QUEUE_INTERVAL !== 0) return 0;
    if (!s.enchQueue.length) return 0;
    return runGemBurst(s.enchQueue.shift());
  }

  /* ---------------- 安装 ---------------- */
  function install(host, hook) {
    if (H) return true;
    if (!host || !host.state) {
      console.error("[nnf:summons] host 不完整，无法安装");
      return false;
    }
    H = host;
    st();                         // 初始化 S.summons
    api = {
      version: VERSION,
      ids: Object.keys(DEFS).map(Number).sort(function (a, b) { return a - b; }),
      spawn: spawn,
      tick: tick,
      draw: draw,
      reset: reset,
      audit: audit,
      // 道具触发入口（B1 仅登记，未接 items：data.js 缺 9 个 S_ 升级版，lead 裁定本批次不接）
      onItem: function (defId) { return false; },
      state: function () { return st(); },
      defs: function () { return JSON.parse(JSON.stringify(DEFS)); },
      // B5：宝石爆发入口（供测试/调试直接触发，等价于 Alarm_1/Alarm_2）
      topazBurst: function (phase) { return runGemBurst({ gemId: GEM_TOPAZ, phase: phase || 1, x: ROOM_W / 2, y: ROOM_H / 2 }); },
      peridotBurst: function (phase) { return runGemBurst({ gemId: GEM_PERIDOT, phase: phase || 1, x: ROOM_W / 2, y: ROOM_H / 2 }); },
      gemQueue: function () { return st().enchQueue.slice(); },
      gemBursts: function () { return st().gemBursts.slice(); },
      wrapGemEnchant: wrapGemEnchant,
      // 宝石 stub 的「实现归属」分离（任务 5）：GEMMAP（modules/bosses.js DWARF_GEMS）把
      //   Sapphire(23)/Topaz(27)/Peridot(36) 标了 stub（test_dwarf_pegs.js:43 冻结断言 [23,27,36]），
      //   但 Topaz/Peridot 的 Alarm_1/Alarm_2 爆发行为**已由本模块 runGemBurst 实现**。
      //   本函数只陈述事实，不修改 GEMMAP 的 stub 标记（那是 tony-engineer 的文件）。
      auditGems: function () {
        return {
          implementedBursts: [GEM_TOPAZ, GEM_PERIDOT],
          gemMapStub: [23, 27, 36],
          stubButImplemented: [GEM_TOPAZ, GEM_PERIDOT],   // Topaz/Peridot：GEMMAP 标 stub，行为在本模块
          stillStub: [23],                                // Sapphire：灰盒无 obj_NubbyDupe 分身球，真未实现
          emptiesInOriginal: [6, 11],                     // obj_Enchant_Electron / Nucleus：原版只有 Create_0
          sfx: {                                          // obj_Enchant_Dwarf_*_Alarm_1 的 audio_play_sound
            topaz: { name: "au_TopazPegSfx", vol: 1 },     // Topaz_Alarm_1:30 audio_play_sound(...,2,0,1)
            peridot: null                                  // Peridot_* 全文 0 处 audio_play_sound
          }
        };
      }
    };
    NNF.summons = api;
    // B5：宝石钉链式包装（在 bosses 装好 hooks.enchants 之后执行；setup 顺序由 requires 保证）
    try { wrapGemEnchant("DwarfTopaz", GEM_TOPAZ); wrapGemEnchant("DwarfPeridot", GEM_PERIDOT); } catch (e) {}
    return true;
  }

  function teardown() {
    unwrapGemEnchants();
    if (NNF.summons === api) delete NNF.summons;
    H = null;
    api = null;
    _ctx = null;
  }

  /* ---------------- 框架接入 ---------------- */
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
    install(NNF.host, null);
  }

  /* NOTES（B1 未做 / 推导 / 未证实）
   * 1) 道具触发链未接：data.js 缺 70/73/77/85/88/93/110/124/125（lead 裁定另开批次）；
   *    可购买的 9 个召唤物道具仍由 items 模块 approx 实现，本模块不覆盖（会破冻结断言）。
   * 2) 未实现 case：5/6（ClayBall/ClayPrism，B4）、7/8（MeatOrb/DiseaseOrb，B2）、
   *    15/16（BeachBall/MegaBeachBall，B2）、19（Eggsac，B4）、17/18（Insulation 死代码，不做）。
   * 3) BoardClearUncon 在灰盒不存在布尔等价物，用 livePegs().length>0 等价（板空则不生成）。
   * 4) obj_LvlMGMT.CounterJumbles 在灰盒无对应计数器，用 S.jumbleUsed 近似（推导）。
   * 5) bbox 用 68×68 / 110×110 近似（灰盒无 sprite bbox 表）；Straw 用线段扫掠。
   * 6) 音效无 pitch（宿主 Audio 只支持音量）；粒子用 S.parts 轻量实现。
   * 7) TackHit/SwordHit 贴图 B1 用父对象贴图（facts §8 口径），B3 用 UTMT 复核后再定稿。
   * 8) image_blend 未着色（宿主 tintedSprite 未暴露到 window），blend 值仍按原版存入实体。
   * 9) S.summons 每局由 startGame 调 reset()（index.html【召唤物】接线）；round 切换不清空
   *    （原版 obj_LvlMGMT.Summon5/12/20 是 run 级累计）。
   */
})(window.NNF);
