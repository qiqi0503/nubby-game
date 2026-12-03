/* 开放数据域兼容入口（别名）。
 *
 * 微信小游戏开放数据域的官方入口文件是**同目录下的 index.js**（game.json 只配目录名
 * "openDataContext": "openDataContext"，不配文件名），本文件在正常运行中不会被加载。
 * 保留它只是为了对齐任务书里写的 openDataContext/game.js 路径，并给手动控制台
 * require 的场景留一个别名 —— 真正实现全部在 index.js。
 */
require("./index.js");
