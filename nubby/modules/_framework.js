/* =============================================================================
 * NNF 模块框架（P1 模块层）· webgray/nubby/modules/_framework.js
 * 版本：1.0.0 · 作者：framework-engineer · 日期：2026-11-23
 * 依赖：data.js（window.NNF_DATA）之后、内容模块之前加载；宿主 index.html 内联脚本
 *       末尾会调用 NNF.boot(NNF_HOST)，框架拦截这次 boot 并统一 setup 已定义模块。
 * 硬约束：本文件只做「注册 / 生命周期 / 钩子装配 / 失败隔离」，不含任何游戏逻辑，
 *        不读写 S、不绘制、不启动 RAF、不改 index.html / data.js。
 *
 * -----------------------------------------------------------------------------
 * 1) 模块定义（内容模块只调用这一个入口）
 *
 *   NNF.define(name, {
 *     version: "1.0.0",                       // 模块自身版本（信息用）
 *     requires: "core>=1.0.0 <2.0.0",         // 可选：宿主/框架版本约束（字符串）
 *               // 或 ["items","perks"]        // 可选：模块名依赖（数组；正常情况不用，
 *               //                             //       四模块互不引用，加载顺序无关）
 *     data: 1,                                // 可选：DATA_VERSION，信息用
 *     hooks: {                                // 可选：声明式钩子（setup 前自动安装）
 *       items:    { 7: function (slot, inst) {} },        // 数字 defId 或 "i7"
 *       perks:    { 12: function (slot, inst) {} },
 *       enchants: { Spikey: { onPop: function (peg, source, S) {} } },
 *       foods:    { 38: function () {} }
 *     },
 *     setup: function (host, env) {},         // 可选：模块初始化（只注册，不做游戏逻辑）
 *     teardown: function () {}                // 可选：卸载清理（清 timer/handler 缓存）
 *   });
 *
 *   - define() 只登记，不执行 setup；加载顺序（模块之间、模块与宿主之间）无关。
 *   - 若 define() 发生在 NNF.boot 之后（script 后置加载），立即 setup。
 *   - setup 抛错 → 该模块标 failed 并回滚它装过的钩子；其它模块与主循环不受影响。
 *   - 重复 define 同名 → 覆盖并 warn（旧的先 teardown + 回滚）。
 *
 * -----------------------------------------------------------------------------
 * 2) 宿主钩子表 host.hooks.*（宿主 index.html 的 NNF_HOST.hooks）
 *
 *   host.hooks.items["i" + defId](slot, inst)      宿主 fireItem 的 legacy 优先表
 *                                                  （ITEM_IMPL；有 legacy 实现时不覆盖）
 *   host.hooks.perks[defId](slot, inst)            宿主 firePerk 的 PERK_IMPL
 *   host.hooks.enchants[name] = { onPop(peg, source, S) }   宿主 enchantOnPop 的 ENCH_IMPL
 *   host.hooks.foods[foodId]                       预留（宿主 P1.0 暂无调用点）
 *
 *   装配规则：NNF.hook 同时写 NNF.modules.<type>[id]（宿主 fallback 路径）与
 *   host.hooks.<type>[key]（仅在该键为空时；被 legacy 占用则只写 modules 并 warn，
 *   保证「legacy 优先、模块补缺」，不改变 P1.0 既有行为）。
 *
 * -----------------------------------------------------------------------------
 * 3) 注册表 NNF.modules.*
 *
 *   NNF.modules.items[defId] = fn         // 宿主 fireItem fallback（数字键）
 *   NNF.modules.perks[defId] = fn         // 宿主 firePerk fallback
 *   NNF.modules.enchants[name] = { ... }  // 附魔实现镜像
 *   NNF.modules.foods[foodId] = fn
 *   NNF.modules.defs[name] = { name, spec, state, error, hookCount }
 *   NNF.modules.state[name] = "defined" | "setup" | "ready" | "failed"
 *                           | "incompatible" | "unloaded"
 *
 * -----------------------------------------------------------------------------
 * 4) 加载 / 就绪 / 钩子 API
 *
 *   NNF.load(name) -> boolean             手动 setup 一个已定义模块（含依赖）
 *   NNF.loadAll() -> { ready, failed, pending }
 *   NNF.unload(name) -> boolean            teardown + 回滚该模块全部钩子（可重新 load）
 *   NNF.define(name, spec) -> boolean
 *   NNF.hook(type, id, fn, opts?) -> unhookFn
 *       type ∈ "items" | "perks" | "enchants" | "foods"
 *       opts.module 覆盖 owner（默认当前 setup 的模块名）
 *   NNF.unhook(type, id) -> boolean
 *   NNF.whenReady(fn)                     boot 后立即回调（已 boot 则同步执行）
 *   NNF.isReady() -> boolean              宿主 boot 是否已完成
 *   NNF.ready                             boolean（宿主 boot 时写 true；供宿主/模块判断）
 *   NNF.boot(host)                        **由宿主最后一行调用**，框架拦截（不要自己调）
 *   NNF.status() -> 自省快照；NNF.diag.summary() -> 错误摘要
 *
 * -----------------------------------------------------------------------------
 * 5) 事件/异常隔离
 *
 *   - 每个宿主钩子函数包一层 try/catch；异常计数，同一 handler 连续 3 次失败后
 *     自动摘除（items/perks/foods）或原地降级为 no-op（enchants 单方法）。
 *   - 失败只记 NNF.diag.errors，绝不把异常抛回宿主主循环。
 * ========================================================================== */
(function (root) {
  "use strict";

  var NNF = root.NNF || (root.NNF = {});
  var MODULE_VERSION = "1.0.0";

  /* ------------------------------------------------------------------ 基础 */
  var modules = NNF.modules || (NNF.modules = {});
  modules.items = modules.items || {};
  modules.perks = modules.perks || {};
  modules.enchants = modules.enchants || {};
  modules.foods = modules.foods || {};
  modules.defs = modules.defs || {};
  modules.state = modules.state || {};

  var diag = NNF.diag || (NNF.diag = {});
  diag.errors = diag.errors || [];
  diag.handlers = diag.handlers || {};

  var _host = null;
  var _booted = !!NNF.ready;
  var _hostBoot = null;
  var _hostBootDone = false;
  var _currentSetupModule = null;
  var _loading = false;
  var _readyQueue = [];
  var _hookRecords = [];
  var _deferred = [];
  var _bootProxy = null;
  var _loadStack = [];
  var MAX_LOAD_PASS = 8;

  var HOOK_TYPES = ["items", "perks", "enchants", "foods"];
  var ENCH_GUARDED = ["onPop", "onBeforePop", "onAfterPop", "onAttach", "onBallHit", "onDetach"];

  function warn(msg, err) {
    try {
      if (err === undefined) console.warn("[NNF.fw] " + msg);
      else console.warn("[NNF.fw] " + msg, err);
    } catch (e) { /* ignore */ }
  }
  function info(msg) {
    try { console.info("[NNF.fw] " + msg); } catch (e) { /* ignore */ }
  }
  function errText(e) {
    if (e && e.stack) return String(e.stack);
    return String(e);
  }

  /* ------------------------------------------------------- 版本与依赖校验 */
  function parseVersion(s) {
    var m = String(s == null ? "" : s).match(/(\d+)\.(\d+)\.(\d+)/);
    return m ? [+m[1], +m[2], +m[3]] : null;
  }
  function cmpVersion(a, b) {
    for (var i = 0; i < 3; i++) {
      if (a[i] > b[i]) return 1;
      if (a[i] < b[i]) return -1;
    }
    return 0;
  }
  // 支持 "core>=1.0.0 <2.0.0" / ">=1.0.0" / "" / undefined
  function versionSatisfies(ver, range) {
    if (!range) return true;
    var text = String(range).replace(/^\s*core\s*/i, "");
    var re = /(>=|<=|>|<|=)\s*(\d+\.\d+\.\d+)/g;
    var m, checked = 0;
    while ((m = re.exec(text))) {
      checked += 1;
      var want = parseVersion(m[2]);
      var got = parseVersion(ver) || [0, 0, 0];
      var c = cmpVersion(got, want);
      var pass =
        (m[1] === ">=" && c >= 0) ||
        (m[1] === "<=" && c <= 0) ||
        (m[1] === ">" && c > 0) ||
        (m[1] === "<" && c < 0) ||
        (m[1] === "=" && c === 0);
      if (!pass) return false;
    }
    return checked ? true : true; // 无约束 token 视为通过（宽松，不让模块因写法挂死）
  }
  function moduleDeps(spec) {
    var r = spec && spec.requires;
    return Array.isArray(r) ? r.slice() : [];
  }
  function checkVersion(spec) {
    var req = spec && spec.requires;
    if (!req || Array.isArray(req)) return null;
    var coreVer = NNF.version || "0.0.0";
    if (!versionSatisfies(coreVer, req)) {
      return "requires " + req + "，当前 core " + coreVer;
    }
    return null;
  }

  /* ------------------------------------------------------------ 钩子工具 */
  function normalizeType(type) {
    var t = String(type || "").toLowerCase();
    if (t === "item") t = "items";
    if (t === "perk") t = "perks";
    if (t === "enchant") t = "enchants";
    if (t === "food") t = "foods";
    return HOOK_TYPES.indexOf(t) >= 0 ? t : null;
  }
  // 返回 { key, hostKey } 或 null
  function normalizeId(type, id) {
    if (type === "enchants") {
      if (id == null || id === "") return null;
      var name = String(id);
      return { key: name, hostKey: name };
    }
    var n = id;
    if (typeof n === "string") {
      if (/^i\d+$/i.test(n)) n = n.slice(1);
      n = Number(n);
    }
    if (typeof n !== "number" || !isFinite(n)) return null;
    return { key: n, hostKey: type === "items" ? ("i" + n) : String(n) };
  }
  function hookTableFor(type) {
    if (!_host || !_host.hooks) return null;
    var t = _host.hooks[type];
    return t && typeof t === "object" ? t : null;
  }
  function findRecord(owner, type, id) {
    for (var i = 0; i < _hookRecords.length; i++) {
      var r = _hookRecords[i];
      if (r.owner === owner && r.type === type && r.id === id) return { rec: r, index: i };
    }
    return null;
  }
  function detachHook(rec) {
    if (!rec) return;
    if (modules[rec.type] && modules[rec.type][rec.id] === rec.wrapped) {
      delete modules[rec.type][rec.id];
    }
    if (rec.installedHost && rec.hostTable && rec.hostTable[rec.hostKey] === rec.wrapped) {
      delete rec.hostTable[rec.hostKey];
    }
  }
  function removeRecord(rec) {
    var at = _hookRecords.indexOf(rec);
    if (at >= 0) _hookRecords.splice(at, 1);
  }
  function recordError(owner, type, id, e) {
    diag.errors.push({ at: Date.now(), module: owner, event: type + ":" + id, message: errText(e) });
    if (diag.errors.length > 200) diag.errors.shift();
  }
  function disableGuard(rec, fallback) {
    if (rec.type === "enchants") {
      // 单方法降级：保持附魔对象其余方法可用
      var holder = modules.enchants[rec.id];
      if (holder && typeof rec.method === "string" && holder[rec.method] === rec.wrapped) {
        holder[rec.method] = function () { return fallback ? fallback() : undefined; };
      }
      if (rec.installedHost && rec.hostTable) {
        var hostObj = rec.hostTable[rec.hostKey];
        if (hostObj && typeof rec.method === "string" && hostObj[rec.method] === rec.wrapped) {
          hostObj[rec.method] = function () { return fallback ? fallback() : undefined; };
        }
      }
      return;
    }
    detachHook(rec);
    removeRecord(rec);
  }

  function makeGuard(owner, type, id, fn, fallback) {
    var fails = 0;
    var rec = null; // 装配后回填
    function guarded() {
      try {
        var out = fn.apply(this, arguments);
        fails = 0;
        return out;
      } catch (e) {
        fails += 1;
        recordError(owner, type, id, e);
        if (fails === 3) {
          warn("handler 连续失败 3 次，已隔离: " + owner + "/" + type + ":" + id, e);
          if (rec) disableGuard(rec, fallback);
        }
        return fallback ? fallback() : undefined;
      }
    }
    guarded.__nnfGuard = function (r) { rec = r; };
    return guarded;
  }

  function wrapEnchant(owner, id, def) {
    var src = (typeof def === "function") ? { onPop: def } : def;
    if (!src || typeof src !== "object") {
      warn("enchants 钩子必须是对象或函数: " + id);
      return null;
    }
    var out = {};
    for (var k in src) {
      if (!Object.prototype.hasOwnProperty.call(src, k)) continue;
      if (typeof src[k] === "function" && ENCH_GUARDED.indexOf(k) >= 0) {
        out[k] = makeGuard(owner, "enchants", id + "." + k, src[k], function () { return { mul: 1 }; });
      } else {
        out[k] = src[k];
      }
    }
    return out;
  }

  /**
   * 安装一个钩子。
   * @returns {function|null} 卸载函数；失败返回 null
   */
  function hook(type, id, fn, opts) {
    var t = normalizeType(type);
    if (!t) { warn("未知钩子类型: " + type); return null; }
    var spec = normalizeId(t, id);
    if (!spec) { warn("非法钩子 id: " + type + "/" + id); return null; }
    if (!fn) { warn("空钩子实现: " + type + "/" + id); return null; }
    var owner = (opts && opts.module) || _currentSetupModule || "anonymous";

    var wrapped = (t === "enchants") ? wrapEnchant(owner, spec.key, fn) : null;
    if (t !== "enchants") {
      if (typeof fn !== "function") { warn("钩子实现必须是函数: " + type + "/" + id); return null; }
      wrapped = makeGuard(owner, t, spec.key, fn, null);
    }
    if (!wrapped) return null;

    // 同一 owner 的同名钩子：先摘旧的（覆盖不叠加）
    var prev = findRecord(owner, t, spec.key);
    if (prev) {
      detachHook(prev.rec);
      _hookRecords.splice(prev.index, 1);
    }

    modules[t][spec.key] = wrapped;
    var rec = {
      owner: owner, type: t, id: spec.key, hostKey: spec.hostKey,
      wrapped: wrapped, installedHost: false, hostTable: null,
      method: t === "enchants" ? null : undefined
    };
    if (wrapped.__nnfGuard) wrapped.__nnfGuard(rec);

    var table = hookTableFor(t);
    if (table) {
      var occupied = (spec.hostKey in table) && table[spec.hostKey] != null && table[spec.hostKey] !== wrapped;
      if (!occupied) {
        table[spec.hostKey] = wrapped;
        rec.installedHost = true;
        rec.hostTable = table;
      } else {
        warn("host.hooks." + t + "[" + spec.hostKey + "] 已被宿主占用，模块实现只挂 NNF.modules（legacy 优先）");
      }
    }
    _hookRecords.push(rec);

    return function () {
      detachHook(rec);
      removeRecord(rec);
    };
  }

  function unhook(type, id) {
    var t = normalizeType(type);
    if (!t) return false;
    var spec = normalizeId(t, id);
    if (!spec) return false;
    var hit = -1;
    for (var i = _hookRecords.length - 1; i >= 0; i--) {
      if (_hookRecords[i].type === t && _hookRecords[i].id === spec.key) { hit = i; break; }
    }
    if (hit < 0) {
      if (modules[t] && modules[t][spec.key] !== undefined) { delete modules[t][spec.key]; return true; }
      return false;
    }
    var rec = _hookRecords[hit];
    detachHook(rec);
    _hookRecords.splice(hit, 1);
    return true;
  }

  function installSpecHooks(owner, hooks) {
    if (!hooks || typeof hooks !== "object") return;
    for (var t = 0; t < HOOK_TYPES.length; t++) {
      var type = HOOK_TYPES[t];
      var table = hooks[type];
      if (!table || typeof table !== "object") continue;
      for (var key in table) {
        if (!Object.prototype.hasOwnProperty.call(table, key)) continue;
        hook(type, key, table[key], { module: owner });
      }
    }
  }

  function rollback(owner) {
    for (var i = _hookRecords.length - 1; i >= 0; i--) {
      if (_hookRecords[i].owner !== owner) continue;
      detachHook(_hookRecords[i]);
      _hookRecords.splice(i, 1);
    }
  }

  /* --------------------------------------------------------------- 生命周期 */
  function ensureHostHooks(host) {
    if (!host) return;
    host.hooks = host.hooks || {};
    for (var i = 0; i < HOOK_TYPES.length; i++) {
      var t = HOOK_TYPES[i];
      if (!host.hooks[t] || typeof host.hooks[t] !== "object") host.hooks[t] = {};
    }
  }

  function failModule(name, reason) {
    var rec = modules.defs[name];
    if (!rec) return false;
    rec.state = "incompatible";
    rec.error = reason;
    modules.state[name] = "incompatible";
    warn("模块不可用: " + name + "（" + reason + "）");
    return false;
  }

  function setupModule(name) {
    var rec = modules.defs[name];
    if (!rec) return false;
    if (rec.state === "ready") return true;
    if (!_host) { warn("宿主未就绪，暂不能 setup: " + name); return false; }

    var bad = checkVersion(rec.spec);
    if (bad) return failModule(name, bad);

    rec.state = "setup";
    modules.state[name] = "setup";
    _currentSetupModule = name;
    var hooksBefore = _hookRecords.length;
    try {
      if (rec.spec.hooks) installSpecHooks(name, rec.spec.hooks);
      if (typeof rec.spec.setup === "function") {
        rec.spec.setup(_host, {
          NNF: NNF,
          host: _host,
          name: name,
          hook: function (t, i, f) { return hook(t, i, f, { module: name }); },
          log: function () { try { console.log.apply(console, ["[NNF:" + name + "]"].concat([].slice.call(arguments))); } catch (e) {} },
          diag: diag
        });
      }
      rec.state = "ready";
      rec.error = null;
      modules.state[name] = "ready";
      rec.hookCount = _hookRecords.length - hooksBefore;
      info("module ready: " + name + " (hooks=" + rec.hookCount + ")");
      return true;
    } catch (e) {
      rec.state = "failed";
      rec.error = errText(e);
      modules.state[name] = "failed";
      recordError(name, "module", "setup", e);
      rollback(name);
      warn("模块 setup 失败（已隔离，不影响主循环）: " + name, e);
      return false;
    } finally {
      _currentSetupModule = null;
    }
  }

  function loadAll() {
    var names = Object.keys(modules.defs);
    var pending = [];
    for (var i = 0; i < names.length; i++) {
      if (modules.defs[names[i]].state === "defined") pending.push(names[i]);
    }
    var pass = 0;
    while (pending.length && pass < MAX_LOAD_PASS) {
      var next = [];
      for (var j = 0; j < pending.length; j++) {
        var name = pending[j];
        var rec = modules.defs[name];
        if (!rec || rec.state !== "defined") continue;
        var deps = moduleDeps(rec.spec);
        if (deps.length) {
          var missing = [], blocked = [], waiting = 0;
          for (var d = 0; d < deps.length; d++) {
            var dep = modules.defs[deps[d]];
            if (!dep) missing.push(deps[d]);
            else if (dep.state === "failed" || dep.state === "incompatible") blocked.push(deps[d]);
            else if (dep.state !== "ready") waiting += 1;
          }
          if (missing.length) { failModule(name, "缺少依赖模块: " + missing.join(",")); continue; }
          if (blocked.length) { failModule(name, "依赖模块不可用: " + blocked.join(",")); continue; }
          if (waiting) { next.push(name); continue; }
        }
        setupModule(name);
      }
      pending = next;
      pass += 1;
    }
    for (var k = 0; k < pending.length; k++) failModule(pending[k], "依赖未就绪或存在循环依赖");

    // setup 期间 define 的模块（延后处理）
    while (_deferred.length) {
      var n = _deferred.shift();
      if (modules.defs[n] && modules.defs[n].state === "defined") setupModule(n);
    }
    return status();
  }

  function define(name, spec) {
    if (typeof name !== "string" || !name) {
      warn("define(name, spec): name 必须是非空字符串");
      return false;
    }
    if (!spec || typeof spec !== "object") {
      warn("define(" + name + "): spec 必须是对象");
      return false;
    }
    var prev = modules.defs[name];
    if (prev) {
      warn("重复 define 模块: " + name + "（旧定义将被覆盖）");
      if (prev.state === "ready" || prev.state === "setup") unload(name, true);
      rollback(name);
    }
    var rec = {
      name: name, spec: spec, state: "defined", error: null, hookCount: 0
    };
    modules.defs[name] = rec;
    modules.state[name] = "defined";

    if (_booted) {
      if (_loading || _currentSetupModule) _deferred.push(name);
      else setupModule(name);
    }
    return true;
  }

  function load(name) {
    if (!_booted) { warn("NNF.load(" + name + ") 在 boot 前调用；define 后会在 boot 时自动 setup"); return false; }
    var rec = modules.defs[name];
    if (!rec) { warn("未定义模块: " + name); return false; }
    if (rec.state === "ready") return true;
    if (_loadStack.indexOf(name) >= 0) { failModule(name, "循环依赖: " + _loadStack.concat(name).join(" -> ")); return false; }
    _loadStack.push(name);
    try {
      var deps = moduleDeps(rec.spec);
      for (var i = 0; i < deps.length; i++) {
        if (!modules.defs[deps[i]]) { return failModule(name, "缺少依赖模块: " + deps[i]); }
        if (modules.defs[deps[i]].state !== "ready" && !load(deps[i])) {
          return failModule(name, "依赖模块不可用: " + deps[i]);
        }
      }
      return setupModule(name);
    } finally {
      _loadStack.pop();
    }
  }

  function unload(name, silent) {
    var rec = modules.defs[name];
    if (!rec) return false;
    var wasActive = rec.state === "ready" || rec.state === "setup" || rec.state === "failed";
    if (wasActive && typeof rec.spec.teardown === "function") {
      try { rec.spec.teardown(); }
      catch (e) { recordError(name, "module", "teardown", e); warn("模块 teardown 失败: " + name, e); }
    }
    rollback(name);
    rec.state = "unloaded";
    rec.error = null;
    modules.state[name] = "unloaded";
    if (!silent) info("unloaded: " + name);
    return true;
  }

  /* ------------------------------------------------------------- boot 拦截 */
  function runSetup() {
    if (!_host) return;
    _loading = true;
    try { loadAll(); }
    finally { _loading = false; }
    flushReadyQueue();
    try {
      var s = status();
      info("boot 完成：ready=" + s.modules.ready + " failed=" + s.modules.failed +
        " incompatible=" + s.modules.incompatible + " pending=" + s.modules.pending);
    } catch (e) { /* ignore */ }
  }

  function bootProxy(host) {
    var h = host || NNF.host || null;
    if (!h) { warn("boot(host): host 为空，框架保持未就绪"); return NNF; }
    if (_booted && _host === h) return NNF;
    _host = h;
    NNF.host = h;
    _booted = true;
    ensureHostHooks(h);
    if (!_hostBootDone && typeof _hostBoot === "function") {
      _hostBootDone = true;
      try { _hostBoot(host || h); }
      catch (e) { recordError("host", "boot", "hostBoot", e); warn("宿主 boot 抛错（已隔离）", e); }
    }
    runSetup();
    return NNF;
  }

  function installBootHook() {
    var current = NNF.boot;
    if (typeof current === "function" && current !== _bootProxy) {
      _hostBoot = current;
      _hostBootDone = false;
    }
    var ok = false;
    try {
      Object.defineProperty(NNF, "boot", {
        configurable: true,
        enumerable: true,
        get: function () { return _bootProxy; },
        set: function (fn) {
          if (typeof fn === "function" && fn !== _bootProxy) {
            _hostBoot = fn;
            _hostBootDone = false;
          }
        }
      });
      ok = true;
    } catch (e) {
      warn("无法拦截 NNF.boot（宿主 boot 仍可调用，但模块需手动 load）", e);
    }
    if (!ok) {
      NNF.boot = function (host) {
        var prev = _hostBoot;
        return bootProxy(host) && prev;
      };
    }
  }

  function flushReadyQueue() {
    var q = _readyQueue.splice(0);
    for (var i = 0; i < q.length; i++) {
      try { q[i](NNF); } catch (e) { recordError("ready", "callback", String(i), e); }
    }
  }

  function whenReady(fn) {
    if (typeof fn !== "function") return false;
    if (_booted) {
      try { fn(NNF); } catch (e) { recordError("ready", "callback", "direct", e); }
      return true;
    }
    _readyQueue.push(fn);
    return true;
  }

  function status() {
    var byState = { defined: 0, setup: 0, ready: 0, failed: 0, incompatible: 0, unloaded: 0 };
    var names = Object.keys(modules.defs);
    var modulesOut = {};
    for (var i = 0; i < names.length; i++) {
      var n = names[i];
      var st = modules.defs[n].state;
      byState[st] = (byState[st] || 0) + 1;
      modulesOut[n] = st;
    }
    return {
      framework: MODULE_VERSION,
      core: NNF.version || null,
      booted: _booted,
      host: !!_host,
      modules: modulesOut,
      counts: byState,
      hooks: {
        items: Object.keys(modules.items).length,
        perks: Object.keys(modules.perks).length,
        enchants: Object.keys(modules.enchants).length,
        foods: Object.keys(modules.foods).length
      },
      errors: diag.errors.length
    };
  }

  /* --------------------------------------------------------------- ready 属性 */
  try {
    Object.defineProperty(NNF, "ready", {
      configurable: true,
      enumerable: true,
      get: function () { return _booted; },
      set: function (v) { if (v) _booted = true; }
    });
  } catch (e) {
    warn("无法把 NNF.ready 定义为访问器，退化为普通属性", e);
  }

  /* ------------------------------------------------------------------ 导出 */
  NNF.framework = {
    version: MODULE_VERSION,
    hookTypes: HOOK_TYPES.slice(),
    moduleNames: function () { return Object.keys(modules.defs); },
    hookRecords: function () {
      return _hookRecords.map(function (r) {
        return { owner: r.owner, type: r.type, id: r.id, hostKey: r.hostKey, installedHost: r.installedHost };
      });
    }
  };
  NNF.define = define;
  NNF.load = function (name) { return name == null ? loadAll() : load(name); };
  NNF.loadAll = loadAll;
  NNF.unload = unload;
  NNF.hook = hook;
  NNF.unhook = unhook;
  NNF.whenReady = whenReady;
  NNF.isReady = function () { return _booted; };
  NNF.status = status;
  diag.summary = function () {
    var s = status();
    return "[NNF.fw] framework=" + MODULE_VERSION + " core=" + (s.core || "?") +
      " booted=" + s.booted + " modules=" + JSON.stringify(s.counts) +
      " hooks=" + JSON.stringify(s.hooks) + " errors=" + s.errors;
  };

  /* ------------------------------------------------------------- 启动装配 */
  // 先就位代理，再安装 boot 访问器：宿主先赋值 NNF.boot=fn、随后调用 NNF.boot(host)
  _bootProxy = bootProxy;
  installBootHook();
  // post 顺序（宿主脚本已执行并 boot 过）：立即接管并 setup 已定义模块。
  if (_booted && (NNF.host || root.NNF_HOST)) {
    _host = NNF.host || root.NNF_HOST || null;
    _hostBootDone = true;
    if (_host) {
      ensureHostHooks(_host);
      runSetup();
    }
  }
})(typeof window !== "undefined" ? window : this);
