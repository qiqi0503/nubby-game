/* ============================================================================
 * 弹珠吸灵 · 微信小游戏「开放数据域」入口（子域）
 * 文件：webgray/nubby_p2/openDataContext/index.js
 *
 * 官方约定（微信小游戏）：game.json 里 "openDataContext": "openDataContext"，
 *   子域入口文件名固定为 index.js（同目录 game.js 只是兜底转发，正常不会被加载）。
 *
 * 职责：
 *   1) wx.onMessage 接收主域的 { type:"p2_rank", meStars, meName, ... }
 *   2) wx.getFriendCloudStorage({ keyList:["p2_best"] }) 拉好友的累计星星
 *   3) 在 sharedCanvas 上画「自己一行 + 好友行 / 空态 / 加载态 / 失败态」
 * 主域拿到 sharedCanvas 后 ctx.drawImage 贴到排行榜区
 *   （主域实现见 webgray/nubby_p2/index.html 的 5.5 节 p2DrawRank）。
 *
 * 硬限制（官方，别踩）：
 *   - 子域拿不到主域的 ctx / DOM，也不能 toDataURL；只能画 sharedCanvas
 *   - 子域不能主动给主域发消息 —— 好友行数据只存在子域，主域只知道画布尺寸
 *   - sharedCanvas 宽高只能由主域设置；重设会清空画布 ⇒ 主域改尺寸后会重新 postMessage
 *   - 绘制坐标：主域把画布设为「榜单设计尺寸(1000×1220) × dpr」；本文件按
 *     canvas.width / 1000 自适应缩放，内部一律用设计单位（与主域 1080×2400 同一坐标系，
 *     行高 108 / 自己行 108 / 间隙 32 完全对齐）
 *
 * 配色与行几何对齐主域 P2_UI（index.html:5670-5681）与 P2_RANK_LIST（index.html:10226 附近）。
 * 子域不能 require 主域代码，故常量在此重复一份；改主域配色时记得同步这里。
 * ========================================================================== */
"use strict";

/* ---- 与主域对齐的常量 ---- */
var KEY = "p2_best";           // 云存储 key（主域 P2_RANK_KEY）
var DESIGN_W = 1000;           // 榜单区设计宽（主域 P2_RANK_LIST.w）
var DESIGN_H = 1220;           // 榜单区设计高（主域 P2_RANK_LIST.h）
var OWN_H = 108;               // 自己行高（主域 P2_RANK_L.ownH）
var ROW_H = 108;               // 好友行高（主域 P2_RANK_L.rowH）
var GAP = 32;                  // 自己行 → 好友首行间隙（主域 fakeY - ownY - ownH = 140-108）
var MAX_FRIENDS = 10;          // 好友行上限（与旧 10 行布局一致）
var C = {
  paper: "#F6EFE0",            // P2_UI.paper
  ink: "#1B1712",              // P2_UI.ink
  ink2: "#3A2E22",             // P2_UI.ink2
  muted: "#6B6157",            // P2_UI.muted
  gold: "#C08A3E",             // P2_UI.gold
  goldD: "#7A4E1E"             // P2_UI.goldD
};
var FONT = "'PingFang SC','Microsoft YaHei',system-ui,-apple-system,sans-serif";

/* ---- 运行态 ---- */
var canvas = null;
var g = null;
var st = {
  meStars: 0, meName: "丹师（我）",
  status: "idle",            // idle | loading | ready | empty | error
  friends: [],               // 展示用（≤ MAX_FRIENDS）
  allFriends: [],            // 完整好友列表（算名次用，避免截断后名次偏小）
  msgs: 0, gets: 0, fails: 0, seg: 0, err: "",
  lastReason: "", lastAt: 0
};

/* ---- 基础绘制（不依赖主域任何代码） ---- */
function text(s, x, y, size, color, align, weight) {
  if (!g) return;
  g.font = (weight || 400) + " " + size + "px " + FONT;
  g.textAlign = align || "left";
  g.textBaseline = "middle";
  g.fillStyle = color;
  g.fillText(String(s == null ? "" : s), x, y);
}
function roundRect(x, y, w, h, r) {
  var rr = Math.min(r, w / 2, h / 2);
  g.beginPath();
  g.moveTo(x + rr, y);
  g.arcTo(x + w, y, x + w, y + h, rr);
  g.arcTo(x + w, y + h, x, y + h, rr);
  g.arcTo(x, y + h, x, y, rr);
  g.arcTo(x, y, x + w, y, rr);
  g.closePath();
}
/* 按可用宽截断昵称（末字保留「…」），避免长名压到星数 */
function fitName(name, maxW, size, weight) {
  var s = String(name == null ? "" : name);
  if (!g) return s;
  g.font = (weight || 500) + " " + size + "px " + FONT;
  if (g.measureText(s).width <= maxW) return s;
  var lo = 0, hi = s.length;
  while (lo < hi) {
    var mid = (lo + hi + 1) >> 1;
    if (g.measureText(s.slice(0, mid) + "…").width <= maxW) lo = mid;
    else hi = mid - 1;
  }
  return s.slice(0, lo) + "…";
}
/* 名次 = 1 + 比我星高的好友数（同分并列；好友列表不含自己） */
function myRank() {
  var n = 1;
  for (var i = 0; i < st.allFriends.length; i++) if (st.allFriends[i].stars > st.meStars) n++;
  return n;
}

/* ---- 数据 ---- */
function initCanvas() {
  if (canvas) return true;
  try {
    canvas = wx.getSharedCanvas();
    g = canvas && canvas.getContext ? canvas.getContext("2d") : null;
  } catch (e) {
    canvas = null; g = null; st.err = "getSharedCanvas:" + String((e && e.message) || e);
  }
  return !!g;
}
/* KVDataList 里取 p2_best；没有该 key 的好友不计入榜单 */
function scoreOf(entry) {
  var list = entry && entry.KVDataList;
  if (!list || !list.length) return -1;
  for (var i = 0; i < list.length; i++) {
    var kv = list[i];
    if (!kv || kv.key !== KEY) continue;
    var v = parseInt(kv.value, 10);
    if (!isFinite(v) || v < 0) return -1;
    return v;
  }
  return -1;
}
function refresh(reason) {
  if (!initCanvas()) { draw(); return; }
  st.lastReason = reason || st.lastReason;
  st.gets++;
  st.status = "loading";
  draw();
  try {
    wx.getFriendCloudStorage({
      keyList: [KEY],
      success: function (res) {
        var data = (res && res.data) || [];
        var rows = [];
        for (var i = 0; i < data.length; i++) {
          var sc = scoreOf(data[i]);
          if (sc < 0) continue;                       // 没上报过 / 值非法：不上榜
          rows.push({
            name: (data[i] && data[i].nickname) || "微信好友",
            stars: sc,
            avatar: (data[i] && data[i].avatarUrl) || ""
          });
        }
        rows.sort(function (a, b) { return b.stars - a.stars || (a.name < b.name ? -1 : 1); });
        st.allFriends = rows;
        st.friends = rows.slice(0, MAX_FRIENDS);
        st.status = st.friends.length ? "ready" : "empty";
        st.lastAt = Date.now();
        st.err = "";
        draw();
      },
      fail: function (err) {
        st.fails++;
        st.status = "error";
        st.err = String((err && err.errMsg) || "getFriendCloudStorage:fail");
        st.lastAt = Date.now();
        draw();
      }
    });
  } catch (e2) {
    st.fails++;
    st.status = "error";
    st.err = "getFriendCloudStorage:" + String((e2 && e2.message) || e2);
    st.lastAt = Date.now();
    draw();
  }
}

/* ---- 绘制（整块榜单区，设计单位 1000×1220） ---- */
function draw() {
  if (!initCanvas()) return;
  var W = canvas.width | 0, H = canvas.height | 0;
  if (!W || !H) return;                              // 主域还没设尺寸：等下一次消息
  var k = W / DESIGN_W;
  g.save();
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, W, H);
  /* ① 先用不透明纸色铺满：主域在贴图前会垫一行「正在加载好友榜…」，
        这里铺满后自然把它盖住，透明缝隙不会漏字 */
  g.fillStyle = C.paper;
  g.fillRect(0, 0, W, H);
  g.scale(k, k);                                     // 之后一律设计单位（1000×1220）

  /* ② 自己一行（金色面板，与旧主域画法一致） */
  roundRect(0, 0, DESIGN_W, OWN_H, 18);
  g.fillStyle = "rgba(192,138,62,0.12)";
  g.fill();
  g.strokeStyle = C.gold;
  g.lineWidth = 3;
  g.stroke();
  var settled = st.status === "ready" || st.status === "empty";
  var rankText = settled ? "#" + myRank() : "—";
  text(rankText, 36, OWN_H / 2, 34, C.goldD, "left", 800);
  text(fitName(st.meName, DESIGN_W - 300, 34, 700), 140, OWN_H / 2, 34, C.ink, "left", 700);
  text("★ " + st.meStars, DESIGN_W - 40, OWN_H / 2, 30, C.gold, "right", 700);

  /* ③ 好友区（y0=140 → 1220） */
  var y0 = OWN_H + GAP;
  var cy = y0 + (DESIGN_H - y0) / 2;
  if (st.status === "idle" || st.status === "loading") {
    text("正在加载好友榜…", DESIGN_W / 2, cy, 30, C.muted, "center", 400);
  } else if (st.status === "error") {
    text("好友榜加载失败", DESIGN_W / 2, cy - 30, 32, C.ink2, "center", 700);
    text("请检查网络后在微信内重新进入", DESIGN_W / 2, cy + 28, 24, C.muted, "center", 400);
  } else if (!st.friends.length) {
    text("还没有好友上榜", DESIGN_W / 2, cy - 30, 34, C.ink2, "center", 700);
    text("邀请微信好友一起玩，就能比分数", DESIGN_W / 2, cy + 30, 24, C.muted, "center", 400);
  } else {
    for (var i = 0; i < st.friends.length; i++) {
      var r = st.friends[i], y = y0 + i * ROW_H, mid = y + ROW_H / 2;
      text("#" + (i + 1), 36, mid, 28, C.muted, "left", 600);
      text(fitName(r.name, DESIGN_W - 300, 32, 500), 140, mid, 32, C.ink2, "left", 500);
      text("★ " + r.stars, DESIGN_W - 40, mid, 30, C.gold, "right", 700);
      if (i < st.friends.length - 1) {
        g.strokeStyle = "rgba(27,23,18,0.10)";
        g.lineWidth = 1;
        g.beginPath();
        g.moveTo(0, y + ROW_H);
        g.lineTo(DESIGN_W, y + ROW_H);
        g.stroke();
      }
    }
  }
  g.restore();
  st.seg++;
}

/* ---- 主域消息 ---- */
function onMessage(msg) {
  if (!msg || msg.type !== "p2_rank") return;
  if (typeof msg.meStars === "number" && isFinite(msg.meStars)) st.meStars = Math.max(0, msg.meStars | 0);
  if (typeof msg.meName === "string" && msg.meName) st.meName = msg.meName;
  if (typeof msg.maxFriends === "number" && msg.maxFriends > 0) MAX_FRIENDS = Math.min(50, msg.maxFriends | 0);
  st.msgs++;
  st.lastReason = String(msg.reason || "");
  /* 1s 内已拿到结果：只重画（主域进榜会补发一次消息，避免重复拉好友列表） */
  if ((st.status === "ready" || st.status === "empty") && Date.now() - st.lastAt < 5000) { draw(); return; }
  refresh(st.lastReason);
}

try {
  if (typeof wx.onMessage === "function") {
    wx.onMessage(onMessage);
  } else {
    /* 极端情况：拿不到 onMessage 也先把画布铺上，主域至少能看到「还没有好友上榜」而不是空白 */
    initCanvas();
    if (st.status === "idle") { st.status = "error"; st.err = "no-onMessage"; draw(); }
  }
} catch (e) {
  st.err = "onMessage:" + String((e && e.message) || e);
}
