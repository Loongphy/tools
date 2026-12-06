// ==UserScript==
// @name         linux.do 已读标记
// @namespace    https://loongphy.com
// @version      1.1.0
// @description  已读标题标灰，未读行保留 Discourse 原生未读数字并加「✓」一键标记已读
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
// linux.do 是 Discourse，列表行的状态和徽标本来就由服务端数据渲染：
//   - tr.unseen-topic   新帖；标题后自带 .badge-notification.new-topic 圆点
//   - tr.unread-posts   看过但有新回复；标题后自带 .badge-notification.unread-posts 数字
//   - 其余              已读；默认主题没有任何视觉标识
// 未读数字不是脚本算的：它就在 .badge-notification.unread-posts 的文本里，
// 来自列表 JSON 的 unread_posts，脚本不复制、不替换，原样保留。
// 因此脚本只补默认主题缺的两件事：
//   1. 已读行标题用主题的次级文字色标灰；
//   2. 未读行在原生未读数字后加一个「✓」，点击调用 Discourse 自己的
//      PUT /topics/bulk + operation[type]=dismiss_posts（官方批量忽略用的同一接口）
//      标记已读，不是手动改 DOM 伪造状态；成功后在 /new、/unread 里立即收起该行。
// 不改字重、字号，也不隐藏或替换 Discourse 自带的新帖圆点/未读数字
// （只有本页刚标记已读、Ember 还没刷新时，临时隐藏该行残留的旧徽标）。
// 未登录时不加任何东西（匿名访问没有可靠的已读状态）。
// SPA 路由、无限滚动、Ember 重渲染、message-bus 实时插入话题由
// MutationObserver + 1.5s 轮询补扫。
//
// 2026-12 在 linux.do 主题 105 实测：桌面表格行、分类/标签列表和移动端布局都正常；
// dismiss_posts 返回 {topic_ids:[id]}，刷新后 last_read_post_number 推到最高楼层。
//
(function () {
  'use strict';

  if (window.__linuxDoReadMark) return;
  window.__linuxDoReadMark = '1.1.0';
  document.documentElement.setAttribute('data-ldr-version', '1.1.0');

  /* ---------------------------------------------------------------- 常量 */

  var POLL_MS = 1500;        // 低频兜底，补 Ember 原地改 class 的情况
  var SWEEP_DEBOUNCE = 120;
  var MARK_TITLE = '标记为已读';

  var ROW_READ = 'ldr-read';
  var ROW_GONE = 'ldr-gone';
  var MARK = 'ldr-mark';

  // 本页内刚标记过的 topicId：Ember 还没刷新时 DOM 仍是 unread-posts，先按已读显示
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
    // 只挂两条额外规则：已读标题标灰、未读行尾的 ✓ 按钮。颜色全走主题变量。
    style.textContent = [
      // 已读标题降为次级色；字重/字号保持页面原样
      'html.ldr-on tr.ldr-read a.title{color:var(--primary-medium,#919191);}',

      // 刚标记已读、Ember 尚未刷新时，隐藏旧的新帖圆点/未读数字，
      // 避免灰色标题旁还挂着未读状态。只作用于本次会话刚标记过的行，
      // 不碰服务端已经渲染为已读的正常行。
      'html.ldr-on tr.ldr-override .topic-post-badges .badge-notification.new-topic,',
      'html.ldr-on tr.ldr-override .topic-post-badges .badge-notification.unread-posts{display:none!important;}',

      // 未读行尾的「✓」：默认半透明，悬停整行时清晰；不覆盖任何自带样式
      'html.ldr-on .ldr-mark{display:inline-flex;align-items:center;justify-content:center;',
      'width:20px;height:20px;margin-left:4px;padding:0;border:1px solid var(--primary-low,#e9e9e9);',
      'border-radius:50%;background:transparent;color:var(--tertiary,#099dd7);',
      'font-family:inherit;font-size:12px;line-height:1;cursor:pointer;opacity:.45;',
      'vertical-align:1px;transition:opacity .12s,background .12s;}',
      'html.ldr-on tr:hover .ldr-mark,html.ldr-on .ldr-mark:focus-visible{opacity:1;}',
      'html.ldr-on .ldr-mark:hover{background:var(--tertiary-low,#e0f4fb);}',
      'html.ldr-on .ldr-mark:focus-visible{outline:2px solid var(--tertiary,#099dd7);outline-offset:1px;}',
      'html.ldr-on .ldr-mark[disabled]{cursor:default;opacity:.35;}',
      'html.ldr-on .ldr-mark.ldr-mark-failed{color:var(--danger,#e45735);border-color:var(--danger,#e45735);}',

      // 标记成功后，在只看未读的列表里立即收起该行
      'html.ldr-on tr.ldr-gone{display:none!important;}',

      // 移动端没有 hover：按钮常显并放大到可点尺寸
      'html.mobile-view.ldr-on .ldr-mark{width:26px;height:26px;font-size:14px;opacity:1;}',
      '@media (max-width:580px){html.ldr-on .ldr-mark{width:26px;height:26px;font-size:14px;opacity:1;}}'
    ].join('');
    (document.head || document.documentElement).appendChild(style);
    document.documentElement.classList.add('ldr-on');
  }

  /* ---------------------------------------------------------------- 渲染 */

  // 放 ✓ 按钮的容器：优先 Discourse 自己的 .topic-post-badges（未读数字就在这里），
  // 没有就建一个；Horizon 等非经典布局退回标题的父元素。
  function badgeHost(row, titleA) {
    var line = row.querySelector('.link-top-line') || (titleA && titleA.parentElement);
    // 兜底路径如果落在标题 <a> 里，就往上挪一层，避免把按钮嵌进链接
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
    btn.textContent = '✓';
    return btn;
  }

  function paint(row, id, state, titleA, logged) {
    // 未登录时不标灰、不加按钮：匿名访问没有可靠的已读状态
    if (!logged) {
      row.classList.remove(ROW_READ);
      var none = row.querySelector('button.' + MARK);
      if (none) none.remove();
      return;
    }

    row.classList.toggle(ROW_READ, state === 'read');

    // 只有「看过但有未读回复」的行才给 ✓；新帖保留自带圆点，已读行不额外加东西
    var btn = row.querySelector('button.' + MARK);
    if (state !== 'unread') {
      if (btn) btn.remove();
      return;
    }

    var host = badgeHost(row, titleA);
    if (!host) return;
    if (!btn) btn = createMarkButton(id);
    // 放在原生未读数字之后；主题重渲染把按钮挪走时重新挂回
    if (btn.parentElement !== host) host.appendChild(btn);
  }

  function sweep() {
    // SPA 换页后清掉内存里的已读覆盖。页面还没加载出新列表时也没关系，等下一轮。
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
      row.classList.toggle('ldr-override', logged && overrides.has(id));
      row.classList.toggle(ROW_GONE, logged && filtered && hidden.has(id));
    }
  }

  /* ------------------------------------------------------------ 标记已读 */

  function flattenErrors(errors) {
    if (!errors || typeof errors !== 'object') return '';
    var keys = Object.keys(errors);
    return keys.length ? String(errors[keys[0]]) : '';
  }

  // Discourse 官方的批量忽略接口；topic_ids 只含当前这一条。
  // 200 但 topic_ids 为空 = 这条不在可操作状态（比如已读/已选中）。
  function dismissPosts(id, csrf) {
    var body = new URLSearchParams();
    body.append('topic_ids[]', id);
    body.append('operation[type]', 'dismiss_posts');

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
    btn.textContent = '!';
    btn.setAttribute('title', '标记失败：' + message);
    setTimeout(function () {
      if (!btn.isConnected) return;
      btn.classList.remove('ldr-mark-failed');
      btn.textContent = '✓';
      btn.setAttribute('title', MARK_TITLE);
    }, 3000);
  }

  function markRead(id, row, btn) {
    id = String(id);
    if (busy.has(id)) return;
    if (stateOf(row, id) !== 'unread') return;
    var csrf = csrfToken();
    if (!csrf) {
      flashFailure(btn, '未登录或页面已过期');
      return;
    }

    busy.add(id);
    btn.disabled = true;

    dismissPosts(id, csrf).then(function (ids) {
      if (ids.indexOf(Number(id)) === -1) {
        throw new Error('服务端没有改动这条帖子，请刷新后重试');
      }
      overrides.add(id);
      if (isFilteredView()) hidden.add(id);
      sweep();
    }).catch(function (err) {
      if (window.console && console.warn) console.warn('[linux.do 已读标记]', err);
      flashFailure(btn, err && err.message ? err.message : String(err));
    }).then(function () {
      busy.delete(id);
      if (btn.isConnected) btn.disabled = false;
    });
  }

  // 用捕获阶段拦下按钮点击，避免触发 Discourse/主题给标题行挂的跳转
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