// ==UserScript==
// @name         HarmonyOS Sans SC
// @namespace    https://loongphy.com
// @author       Loongphy
// @version      2.5.3
// @description  白名单站点字体替换为 HarmonyOS Sans SC（webfont + 本地回退），菜单可一键添加当前站点（精确域或 *.主域 通配）
// @license      PolyForm-Noncommercial-1.0.0; https://polyformproject.org/licenses/noncommercial/1.0.0/
// @match        *://*/*
// @run-at       document-start
// @grant        GM_addStyle
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// ==/UserScript==

(function () {
  'use strict';

  const host = location.hostname;

  // 默认一些规则示例
  const defaultPatterns = [
    'x.com/*',
    'linux.do/*',
    'grok.com/*',
    'chatgpt.com/*',
    'gemini.google.com/*',
    'aistudio.google.com/*',
  ];

  // 读取规则列表（字符串数组），并合并默认规则
  // 这样新版本新增的默认站点对老用户也会生效
  const allowPatterns = (function () {
    try {
      const v = GM_getValue('allowPatterns', []);
      const list = Array.isArray(v) ? v : [];
      return Array.from(new Set([...defaultPatterns, ...list]));
    } catch (e) {
      return defaultPatterns.slice();
    }
  })();

  // 简单获取主域（最后两段），比如 www.google.com -> google.com
  function getMainDomain(hostname) {
    const parts = hostname.split('.');
    if (parts.length <= 2) return hostname;
    return parts.slice(-2).join('.');
  }
  const mainDomain = getMainDomain(host);

  // 规则匹配：支持
  // - foo.bar.com/*          -> 只匹配 foo.bar.com
  // - *.example.com/*        -> example.com 以及所有子域
  function matchHostWithPattern(hostname, pattern) {
    // 去掉尾部的 /*
    if (pattern.endsWith('/*')) {
      pattern = pattern.slice(0, -2);
    }

    // 通配子域
    if (pattern.startsWith('*.')) {
      const base = pattern.slice(2); // 例如 google.com
      // 同时匹配 base 本身 和 所有子域
      return hostname === base || hostname.endsWith('.' + base);
    }

    // 非 * 开头的规则，只匹配精确 host
    return hostname === pattern;
  }

  // 当前 host 是否已启用
  function isEnabledOnThisHost() {
    return allowPatterns.some(p => matchHostWithPattern(host, p));
  }

  // 当前 host 匹配到了哪些规则
  function getMatchedPatterns() {
    return allowPatterns.filter(p => matchHostWithPattern(host, p));
  }

  // 将新规则写入存储（无 alert）
  // 只存用户手动添加的规则，默认值每次启动合并，不混入存储
  function addPattern(pattern) {
    let list;
    try {
      list = GM_getValue('allowPatterns', []);
      if (!Array.isArray(list)) list = [];
    } catch (e) {
      list = [];
    }

    if (list.includes(pattern)) {
      // 已存在就什么都不做，静默返回
      return;
    }

    list.push(pattern);
    GM_setValue('allowPatterns', list);
  }

  // ========== 菜单：域名规则直接展示 ==========

  if (window === window.top) {
    const matched = getMatchedPatterns();
    GM_registerMenuCommand(
      matched.length
        ? '已匹配规则：' + matched.join(', ')
        : '未匹配规则',
      () => { /* 只是展示状态，点击不做事 */ }
    );

    // 两种规则的实际字符串
    const exactPattern    = host + '/*';              // 如 www.google.com/*
    const wildcardPattern = '*.' + mainDomain + '/*'; // 如 *.google.com/*

    GM_registerMenuCommand('添加：' + exactPattern, () => {
      addPattern(exactPattern);
    });

    GM_registerMenuCommand('添加：' + wildcardPattern, () => {
      addPattern(wildcardPattern);
    });
  }

  // ========== 只有匹配规则时才真正执行脚本 ==========
  if (!isEnabledOnThisHost()) {
    return;
  }

  // ======= 字体替换逻辑（简化版） =======

  // 非 HTML（比如 PDF）就直接跳过
  if (document.contentType && !/html|xhtml/i.test(document.contentType)) {
    return;
  }

const CSS = `
@import url('https://s1.hdslb.com/bfs/static/jinkela/long/font/medium.css');
@import url('https://s1.hdslb.com/bfs/static/jinkela/long/font/regular.css');

/* 正文/表单统一用 HarmonyOS */
html, body, h1, h2, h3, h4, h5, h6,
p, a, div,
/*
 * Gemini / AI Studio 的正文用 span 承载，所以也要替换 span；但图标同样是 span。
 * 新版 Gemini 的图标是 <span aria-hidden="true" style="font-variation-settings: 'FILL' ...">info</span>，
 * 类名是构建时哈希（如 .x1djzii9），无法按类名排除，因此按图标的稳定特征排除：
 * - 类名含 symbols（Material / Google / Luminous Symbols）或 material-icons
 * - aria-hidden="true"（图标对读屏隐藏）
 * - 内联 FILL / GRAD 轴（Material Symbols 连字图标的特征）
 * 否则图标会退化成 "info"、"arrow_forward_ios" 等文字。
 */
span:not([class*='symbols']):not([class*='material-icons']):not([aria-hidden='true']):not([style*='FILL']):not([style*='GRAD']),
table, tr, td, th,
ul, ol, li,
input, button, select, textarea {
  font-family: HarmonyOS Sans SC, HarmonyOS_Regular, HarmonyOS_Medium, MiSans, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif !important;
}
`;

  // 简单粗暴，直接加样式（GM_addStyle 自己会处理 head 不存在的情况）
  GM_addStyle(CSS);

})();
