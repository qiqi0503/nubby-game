/*!
 * items_odds.js — Nubby's Number Factory 1:1 复刻 · P1 商店报价权重表
 * ---------------------------------------------------------------------------
 * 范围：只提供原版 OddsWeightEarly / OddsWeightMid / OddsWeightEnd 权重表与
 *       加权展开 / 按池求和纯函数。不注册 hooks、不覆盖宿主实现、不改任何既有导出。
 *
 * 依据（按权威度排序）：
 *   1. scr_GiveItem.gml:34-115 —— 按当前轮次档位取权重，按权重把道具重复入列 N 次，
 *      再从整表随机取一个（每个报价槽各抽一次）。
 *   2. scr_Init_ItemExt —— 三张权重数组的初始化（SVID==9 特例见 nubby-item-odds.md）。
 *   3. docs/reference/nubby-item-odds.json —— 184 条全覆盖（data-miner 从 data.win 挖出）。
 *
 * 档位边界（CurrentRnd）：≤10 Early / 11–50 Mid / >50 End。
 * 权重 0 = 该档永不出现（默认局普通店 Early 档有 3 条：53 All-Seeing Pyramid /
 *   67 E-Block / 149 T-Block；它们在 Mid/End 有权重，不是被永久禁用）。
 *
 * 放置理由：权重属于「原版数据」但不属于 data.js 的生成物区（data.js 头明确
 *   ITEMS 前 91 条由 tools/gen_items_js.py 生成、重跑会丢），且它只服务商店抽样，
 *   故独立成模块；将来 data-miner 更新权重只需改这里一处。
 */
(function (global) {
  "use strict";
  var NNF = global.NNF;
  var NAME = "items_odds";
  var VERSION = "1.0.0";
  var BANDS = ["early", "mid", "end"];

  // [id, early, mid, end] × 184
  var TABLE = [
    [0,5,5,5],[1,5,5,5],[2,5,5,5],[3,5,5,5],[4,5,5,5],[5,5,5,5],
    [6,5,5,5],[7,5,5,5],[8,5,5,5],[9,5,5,5],[10,2,5,5],[11,5,5,5],
    [12,5,3,3],[13,5,5,5],[14,5,5,5],[15,5,5,5],[16,5,3,3],[17,5,5,5],
    [18,5,5,5],[19,5,5,5],[20,5,5,5],[21,5,3,3],[22,5,5,5],[23,5,3,3],
    [24,5,5,5],[25,5,5,5],[26,5,5,5],[27,5,5,5],[28,5,5,5],[29,5,5,5],
    [30,5,5,5],[31,5,5,5],[32,5,5,5],[33,5,5,5],[34,5,5,5],[35,5,5,5],
    [36,5,5,5],[37,5,2,2],[38,5,5,5],[39,5,5,5],[40,5,5,5],[41,5,2,2],
    [42,5,5,5],[43,3,5,5],[44,2,5,3],[45,5,5,5],[46,5,5,5],[47,5,5,5],
    [48,5,5,5],[49,5,5,5],[50,5,5,5],[51,5,5,5],[52,3,5,5],[53,0,5,5],
    [54,5,5,5],[55,1,3,5],[56,5,5,5],[57,5,5,5],[58,5,5,5],[59,5,5,5],
    [60,5,5,5],[61,5,5,5],[62,5,5,5],[63,5,5,5],[64,5,5,5],[65,2,5,3],
    [66,5,5,5],[67,0,5,5],[68,0,0,0],[69,0,0,0],[70,0,0,0],[71,0,0,0],
    [72,0,0,0],[73,0,0,0],[74,0,0,0],[75,0,0,0],[76,0,0,0],[77,0,0,0],
    [78,0,0,0],[79,0,0,0],[80,0,0,0],[81,0,0,0],[82,0,0,0],[83,0,0,0],
    [84,0,0,0],[85,0,0,0],[86,0,0,0],[87,0,0,0],[88,0,0,0],[89,0,0,0],
    [90,0,0,0],[91,0,0,0],[92,0,0,0],[93,0,0,0],[94,0,0,0],[95,0,0,0],
    [96,0,0,0],[97,0,0,0],[98,0,0,0],[99,0,0,0],[100,0,0,0],[101,0,0,0],
    [102,0,0,0],[103,0,0,0],[104,0,0,0],[105,0,0,0],[106,0,0,0],[107,0,0,0],
    [108,0,0,0],[109,0,0,0],[110,0,0,0],[111,0,0,0],[112,0,0,0],[113,0,0,0],
    [114,0,0,0],[115,0,0,0],[116,0,0,0],[117,0,0,0],[118,0,0,0],[119,0,0,0],
    [120,0,0,0],[121,0,0,0],[122,0,0,0],[123,0,0,0],[124,0,0,0],[125,0,0,0],
    [126,0,0,0],[127,0,0,0],[128,0,0,0],[129,0,0,0],[130,0,0,0],[131,0,0,0],
    [132,0,0,0],[133,0,0,0],[134,0,0,0],[135,0,0,0],[136,0,0,0],[137,0,0,0],
    [138,0,0,0],[139,0,0,0],[140,0,0,0],[141,0,0,0],[142,0,0,0],[143,0,0,0],
    [144,0,0,0],[145,0,0,0],[146,0,0,0],[147,0,0,0],[148,0,0,0],[149,0,5,5],
    [150,0,0,0],[151,5,5,5],[152,0,0,0],[153,5,5,5],[154,5,5,5],[155,5,5,5],
    [156,5,5,5],[157,5,5,5],[158,5,5,5],[159,5,5,5],[160,5,5,5],[161,5,5,5],
    [162,5,5,5],[163,5,5,5],[164,5,5,5],[165,5,5,5],[166,5,5,5],[167,5,5,5],
    [168,5,5,5],[169,5,5,5],[170,5,5,5],[171,5,5,5],[172,0,0,0],[173,0,0,0],
    [174,0,0,0],[175,0,0,0],[176,0,0,0],[177,0,0,0],[178,0,0,0],[179,0,0,0],
    [180,5,5,5],[181,0,0,0],[182,0,0,0],[183,0,0,0]
  ];

  var BY_ID = Object.create(null);
  for (var i = 0; i < TABLE.length; i++) {
    var r = TABLE[i];
    BY_ID[r[0]] = { early: r[1], mid: r[2], end: r[3] };
  }

  // 原版 CurrentRnd 三档：<=10 Early / 11-50 Mid / >50 End
  function bandOf(round) {
    var r = round | 0;
    if (r <= 10) return "early";
    if (r <= 50) return "mid";
    return "end";
  }

  function weightOf(id, band) {
    var w = BY_ID[id | 0];
    if (!w) return 0;
    if (band === "early") return w.early | 0;
    if (band === "mid") return w.mid | 0;
    return w.end | 0;
  }

  // 原版 `for (_i = 0; _i < n; _i++) ds_list_add(候选, i)`：0 权重不入列
  function expand(defs, band) {
    var out = [];
    for (var j = 0; j < defs.length; j++) {
      var w = weightOf(defs[j].id, band);
      for (var k = 0; k < w; k++) out.push(defs[j]);
    }
    return out;
  }

  function sumWeights(defs, band) {
    var s = 0;
    for (var j = 0; j < defs.length; j++) s += weightOf(defs[j].id, band);
    return s;
  }

  function countNonZero(defs, band) {
    var n = 0;
    for (var j = 0; j < defs.length; j++) if (weightOf(defs[j].id, band) > 0) n += 1;
    return n;
  }

  var API = {
    VERSION: VERSION,
    BANDS: BANDS.slice(),
    bandOf: bandOf,
    weightOf: weightOf,
    expand: expand,
    sumWeights: sumWeights,
    countNonZero: countNonZero,
    table: TABLE
  };

  global.NNF_ITEMS_ODDS = API;

  function H() {
    return (global.NNF && global.NNF.host) || null;
  }

  // 纯数据模块：只登记 NNF.modules.items_odds，不写 hooks、不覆盖任何宿主实现
  function install(h) {
    if (global.NNF && global.NNF.modules) global.NNF.modules.items_odds = API;
    return true;
  }

  if (NNF && typeof NNF.define === "function") {
    NNF.define(NAME, {
      version: VERSION,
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
