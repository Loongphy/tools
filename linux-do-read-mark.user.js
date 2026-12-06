// ==UserScript==
// @name         linux.do 已读标记
// @namespace    https://loongphy.com
// @version      2.0.0
// @description  给未完全读完的话题加「标记已读」按钮；不复制、不隐藏 Discourse 原生未读数字
// @author       loongphy
// @license      MIT
// @icon64       https://www.google.com/s2/favicons?sz=64&domain=linux.do
// @match        https://linux.do/*
// @grant        none
// @noframes
// @run-at       document-start
// @downloadURL  https://github.com/Loongphy/tools/raw/refs/heads/main/linux-do-read-mark.user.js
// ==/UserScript==
//
// linux.do 是 Discourse，未读数字本来就是服务端渲染并显示的：
//   tr.unread-posts + .badge-notification.unread-posts，文本来自列表 JSON 的 unread_posts。
// 旧版脚本反而复制这个数字、再用 CSS 把原生蓝色数字隐藏；本版不再复制/隐藏。
//
// 现在只做默认站点没有的一件事：
//   给未完全读完的行加一个「标记已读」按钮：
//     - 新帖 unseen-topic       → PUT /topics/bulk, operation[type]=dismiss_topics
//     - 看过但有新回复 unread-posts → PUT /topics/bulk, operation[type]=dismiss_posts
//   这是 Discourse 官方批量忽略用的同一接口，不是手动改 DOM 伪造状态。
//   成功后：/new、/unread 列表里收起该行；其它列表中移除按钮，并临时隐藏该行残留的旧徽标。
//
// 完全读完的行不加按钮、不标灰、不加文字；新帖的圆点、未读帖的数字原样保留。
// 不改字重、字号、标题颜色，也不隐藏或替换 Discourse 自带徽标（标记成功后的那一行除外）。
// 未登录时不加按钮。SPA 路由、无限滚动、Ember 重渲染由 MutationObserver + 1.5s 轮询补扫。
//
// 2026-12 在 linux.do 主题 105 实测：桌面表格行、分类/标签列表和移动端布局都正常；
// dismiss_topics / dismiss_posts 都返回 {topic_ids:[id]}，刷新后状态一致。
//
(function () {
  'use strict';

  if (window.__linuxDoReadMark) return;
  window.__linuxDoReadMark = '2.0.0';
  document.documentElement.setAttribute('data-ldr-version', '2.0.0');

  /* ---------------------------------------------------------------- 常量 */

  var POLL_MS = 1500;        // 低频兜底，补 Ember 原地改 class 的情况
  var SWEEP_DEBOUNCE = 120;
  var MARK_TITLE = '标记为已读';

  var MARK = 'ldr-mark';
  var JUST_READ = 'ldr-just-read';
  var ROW_GONE = 'ldr-gone';

  // 本页刚标记过的 topicId：Ember 还没刷新时 DOM 仍是 unseen/unread，先压住
  var overrides = new Set();
  // 在 /new、/unread 里已标记、应从当前列表收起的 topicId
  var hidden = new Set();
  var busy = new Set();
  var lastPath = location.pathname;

  /* ---------------------------------------------------------------- 工具 */

  function loggedIn() {
    return !!document.getElementById('current-user') ||
      !!document.querySelector('.header-dropdown-toggle.current-user');
  }

  function csrfToken() {
    var meta = document.querySelector('meta[name="csrf-token"]');
    return meta && meta.content;
  }

  // Discourse 的「新 / 未读」列表：标记后本页应该立刻把这一行收起来
  function isFilteredView() {
    var path = location.pathname.replace(/\/+$/, '');
    return path === '/new' || path === '/unread' || path === '/unseen' ||
      /\/(new|unread|unseen)$/.test(path);
  }

  function stateOf(row, id) {
    if (overrides.has(id)) return 'read';
    if (row.classList.contains('unseen-topic')) return 'new';
    if (row.classList.contains('unread-posts')) return 'unread';
    return 'read';
  }

  /* ---------------------------------------------------------------- 样式 */

  function injectStyle() {
    if (document.getElementById('ldr-style')) return;
    var style = document.createElement('style');
    style.id = 'ldr-style';
    // 唯一新增的可视元素是「标记已读」按钮。所有颜色走主题变量。
    style.textContent = [
      'html.ldr-on .ldr-mark{display:inline-flex;align-items:center;justify-content:center;',
      'height:18px;margin-left:6px;padding:0 7px;border:1px solid var(--primary-low,#e9e9e9);',
      'border-radius:9px;background:transparent;color:var(--primary-medium,#919191);',
      'font-family:inherit;font-size:.72rem;line-height:1;white-space:nowrap;cursor:pointer;',
      'vertical-align:1px;opacity:.6;transition:opacity .12s,color .12s,border-color .12s,background .12s;}',
      'html.ldr-on tr:hover .ldr-mark,html.ldr-on .ldr-mark:focus-visible{opacity:1;color:var(--tertiary,#099dd7);',
      'border-color:var(--tertiary,#099dd7);}',
      'html.ldr-on .ldr-mark:hover{background:var(--tertiary-low,#e0f4fb);}',
      'html.ldr-on .ldr-mark:focus-visible{outline:2px solid var(--tertiary,#099dd7);outline-offset:1px;}',
      'html.ldr-on .ldr-mark[disabled]{cursor:default;opacity:.35;}',
      'html.ldr-on .ldr-mark.ldr-mark-failed{color:var(--danger,#e45735);border-color:var(--danger,#e45735);}',

      // 只隐藏「本页刚标记成功、Ember 尚未刷新」的那一行旧徽标；
      // 正常已读行本来就没有圆点/未读数字，这里不会影响页面其它状态。
      'html.ldr-on tr.ldr-just-read .topic-post-badges .badge-notification.new-topic,',
      'html.ldr-on tr.ldr-just-read .topic-post-badges .badge-notification.unread-posts{display:none!important;}',

      // 在只看未读的列表里，标记成功后立即收起该行
      'html.ldr-on tr.ldr-gone{display:none!important;}',

      // 移动端：按钮常显并放大到可点尺寸
      'html.mobile-view.ldr-on .ldr-mark{height:24px;padding:0 9px;font-size:.8rem;opacity:1;}',
      '@media (max-width:580px){html.ldr-on .ldr-mark{height:24px;padding:0 9px;font-size:.8rem;opacity:1;}}'
    ].join('');
    (document.head || document.documentElement).appendChild(style);
    document.documentElement.classList.add('ldr-on');
  }

  /* ---------------------------------------------------------------- 渲染 */

  // 放按钮的容器：优先 Discourse 自己的 .topic-post-badges（未读数字/新帖圆点就在这里），
  // 没有就建一个；Horizon 等非经典布局退回标题的父元素。
  function badgeHost(row, titleA) {
    var line = row.querySelector('.link-top-line') || (titleA && titleA.parentElement);
    if (line && line.tagName === 'A') line = line.parentElement;
    if (!line) return null;
    var host = line.querySelector('.topic-post-badges');
    if (!host) {
      host = document.createElement('span');
      host.className = 'topic-post-badges';
      line.appendChild(host);
    }
    return host;
  }

  function createMarkButton(id) {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = MARK;
    btn.setAttribute('data-ldr-topic', id);
    btn.setAttribute('aria-label', MARK_TITLE);
    btn.setAttribute('title', MARK_TITLE);
    btn.textContent = '标记已读';
    return btn;
  }

  function paint(row, id, state, titleA, logged) {
    row.classList.toggle(JUST_READ, logged && overrides.has(id));

    var btn = row.querySelector('button.' + MARK);
    // 未登录，或已经完全读完：不按钮、不加任何文字/颜色
    if (!logged || state === 'read') {
      if (btn) btn.remove();
      return;
    }

    // 新帖、以及看过但有新增回复的帖子：加「标记已读」
    var host = badgeHost(row, titleA);
    if (!host) return;
    if (!btn) btn = createMarkButton(id);
    // 放在原生圆点/未读数字之后；主题重渲染把按钮挪走时重新挂回
    if (btn.parentElement !== host) host.appendChild(btn);
  }

  function sweep() {
    // SPA 换页后清掉本页的临时已读覆盖
    if (location.pathname !== lastPath) {
      lastPath = location.pathname;
      overrides.clear();
      hidden.clear();
    }
    var filtered = isFilteredView();
    var logged = loggedIn();
    var rows = document.querySelectorAll('tr.topic-list-item[data-topic-id]');
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i];
      var id = row.getAttribute('data-topic-id');
      var titleA = row.querySelector('a.title');
      if (!id || !titleA) continue;
      paint(row, id, stateOf(row, id), titleA, logged);
      row.classList.toggle(ROW_GONE, logged && filtered && hidden.has(id));
    }
  }

  /* ------------------------------------------------------------ 标记已读 */

  function flattenErrors(errors) {
    if (!errors || typeof errors !== 'object') return '';
    var keys = Object.keys(errors);
    return keys.length ? String(errors[keys[0]]) : '';
  }

  // 官方批量接口；topic_ids 只含当前这一条。
  function bulkDismiss(type, id, csrf) {
    var body = new URLSearchParams();
    body.append('topic_ids[]', id);
    body.append('operation[type]', type);

    var ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, 12000) : 0;
    return fetch('/topics/bulk', {
      method: 'PUT',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'X-CSRF-Token': csrf,
        'X-Requested-With': 'XMLHttpRequest'
      },
      body: body.toString(),
      signal: ctrl ? ctrl.signal : undefined
    }).then(function (res) {
      clearTimeout(timer);
      if (!res.ok) {
        throw new Error(res.status === 403 ? '登录已失效，请刷新页面' : 'HTTP ' + res.status);
      }
      return res.json().catch(function () { return null; });
    }, function (err) {
      clearTimeout(timer);
      throw new Error(err && err.name === 'AbortError' ? '请求超时' : '网络错误');
    }).then(function (data) {
      var cause = flattenErrors(data && data.errors);
      if (cause) throw new Error(cause);
      return data && Array.isArray(data.topic_ids) ? data.topic_ids.map(Number) : [];
    });
  }

  function flashFailure(btn, message) {
    if (!btn || !btn.isConnected) return;
    btn.classList.add('ldr-mark-failed');
    btn.textContent = '失败';
    btn.setAttribute('title', '标记失败：' + message);
    setTimeout(function () {
      if (!btn.isConnected) return;
      btn.classList.remove('ldr-mark-failed');
      btn.textContent = '标记已读';
      btn.setAttribute('title', MARK_TITLE);
    }, 3000);
  }

  function markRead(id, row, btn) {
    id = String(id);
    if (busy.has(id)) return;
    if (stateOf(row, id) === 'read') return;

    var csrf = csrfToken();
    if (!csrf) {
      flashFailure(btn, '未登录或页面已过期');
      return;
    }

    var isNew = row.classList.contains('unseen-topic');
    busy.add(id);
    btn.disabled = true;

    bulkDismiss(isNew ? 'dismiss_topics' : 'dismiss_posts', id, csrf).then(function (ids) {
      if (ids.indexOf(Number(id)) === -1) {
        throw new Error('服务端没有改动这条帖子，请刷新后重试');
      }
      overrides.add(id);
      if (isFilteredView()) hidden.add(id);
      sweep();
    }).catch(function (err) {
      if (window.console && console.warn) console.warn('[linux.do 标记已读]', err);
      flashFailure(btn, err && err.message ? err.message : String(err));
    }).then(function () {
      busy.delete(id);
      if (btn.isConnected) btn.disabled = false;
    });
  }

  // 捕获阶段拦下按钮点击，避免触发标题行/主题挂的跳转
  document.addEventListener('click', function (e) {
    var t = e.target;
    var btn = t && t.closest ? t.closest('button.' + MARK) : null;
    if (!btn) return;
    e.preventDefault();
    e.stopPropagation();
    var row = btn.closest('tr.topic-list-item[data-topic-id]');
    if (row) markRead(row.getAttribute('data-topic-id'), row, btn);
  }, true);

  /* ---------------------------------------------------------------- 启动 */

  var sweepTimer = 0;
  function scheduleSweep() {
    if (sweepTimer) return;
    sweepTimer = setTimeout(function () {
      sweepTimer = 0;
      sweep();
    }, SWEEP_DEBOUNCE);
  }

  function start() {
    injectStyle();
    sweep();
    // Ember 重渲染、SPA 路由、无限滚动、message-bus 插楼都靠观察补齐；轮询只作兜底
    new MutationObserver(scheduleSweep).observe(document.body, {
      childList: true,
      subtree: true
    });
    setInterval(sweep, POLL_MS);
    addEventListener('popstate', scheduleSweep);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})();