// ==UserScript==
// @name         X Guest Unlock（x.com 游客解锁）
// @description  解除 x.com 未登录时的“前端”限制：移除底部“查看完整资料 / 继续前往 X”遮罩墙、侧栏登录卡片、登录弹窗；展开被 line-clamp 截断的正文；按需通过游客可用的 GraphQL 接口取回长帖全文；拦截帖子卡片点击，直接跳转游客可访问的详情页。注意：帖子条数上限、/search、/with_replies 等由服务端限制，脚本无法解除。
// @namespace    https://loongphy.com
// @author       Loongphy
// @license      PolyForm-Noncommercial-1.0.0; https://polyformproject.org/licenses/noncommercial/1.0.0/
// @icon         https://www.google.com/s2/favicons?sz=64&domain=x.com
// @version      1.3.2
// @match        https://x.com/*
// @match        https://twitter.com/*
// @run-at       document-start
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @grant        GM_xmlhttpRequest
// @connect      cdn.syndication.twimg.com
// ==/UserScript==

(function () {
    "use strict";

    if (window.__xGuestUnlockInstalled) return;
    window.__xGuestUnlockInstalled = true;

    // ------------------------------------------------------------------
    // 背景（2026-10 实测结论）
    //
    // 前端限制（本脚本可解除）：
    //   1. 底部遮罩墙：main > aside.fixed.bottom-0，内含“查看 X 的完整个人资料”
    //      + <a href="/i/jf/onboarding/web?mode=login">继续前往 X</a>。
    //      它只是 fixed 定位的渐变遮罩，body/html 没有 overflow:hidden，
    //      帖子内容其实都在 DOM 里，删掉即可正常滚动、点击。
    //   2. 侧栏“登录或注册 X”卡片、登录弹窗：同样是前端渲染的 DOM。
    //   3. 长帖截断：正文容器带 Tailwind 的 line-clamp-5，且游客端不给“显示更多”
    //      按钮；完整文本可以用游客可访问的 TweetResultByRestId 拿到。
    //   4. 帖子点击：时间线里点帖子会被前端拦去登录墙，但 /{user}/status/{id}
    //      详情页本身游客可访问——捕获阶段接管点击直接跳 permalink。
    //
    // 后端限制（脚本无能为力，只能提示）：
    //   - 资料页时间线：SSR 只塞 5 条 entry，并下发 TimelineTerminateTimeline，
    //     没有 BottomCursor，客户端也就无从翻页。
    //   - 客户端直接调 UserOriginalsTimeline（rVE8i-Vb3CHvwPTvTKgDJw）→ 404（游客禁止）。
    //   - /search /explore /hashtag /i/lists /<user>/media|with_replies|reposts
    //     → HTTP 307 跳 /i/jf/onboarding/web?mode=login。
    //   - 游客可调：UserByScreenName、TweetResultByRestId。
    //   - TweetDetail：2026-11 实测已对游客关闭（当前 bundle 自带 doc id 也 404），
    //     详情页评论区 = SSR 内嵌的会话串（通常 ~3 条）+ 双向 TerminateTimeline，
    //     评论数量是服务端限制，脚本无法绕。
//   - TweetResultByRestId 的正文位置：长帖在 note_tweet.note_tweet_results.result.text，
//     普通帖在 details.full_text（新版 schema 里 legacy 只剩 entities/lang/possibly_sensitive）。
    // ------------------------------------------------------------------

    // 需要改写页面自身的 history（SPA 路由），因此必须拿到真实 window：
    // 带 @grant 时 Tampermonkey/Violentmonkey 会提供 unsafeWindow。
    const W = typeof unsafeWindow !== "undefined" ? unsafeWindow : window;

    const STORE_KEY = "x-guest-unlock-config";

    const DEFAULTS = {
        removeWall: true, // 移除底部遮罩墙
        hideLoginCard: true, // 移除侧栏“登录或注册”卡片
        hideDialogs: true, // 移除登录类弹窗
        hideHeaderAuth: false, // 连顶部的“登录 / 注册”按钮一起隐藏
        unclamp: true, // 取消正文 line-clamp 折叠
        expandNotes: true, // 用游客接口取回被截断的长帖全文
        autoExpand: true, // 自动展开全文（每帖一次请求）；关掉则改用手动“展开全文”按钮
        blockForcedLogin: true, // 拦截 SPA 强制跳转登录漏斗
        hideAppPromo: true, // 隐藏“扫码获取应用”浮层
        loadExtra: true, // 静默自动用游客接口额外挖出 ~100+ 条帖子
        tweetLinks: true, // 点击帖子卡片直接跳详情页（permalink 游客可访问）
    };

    const CONFIG = loadConfig();

    const ONBOARDING = "/i/jf/onboarding";

    // 游客可调用的 GraphQL：TweetResultByRestId（2026-10 实测 200）
    const TWEET_DOC_ID = "kz76KDSlN6fcOJyezSmqZg";
    const PUBLIC_BEARER =
        "AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs%3D1Zv7ttfk8LF81IUq16cHjhLTvJu4FA33AGWWjCpTnA";
    // Relay 的 providedVariables，游客身份下 viewerisLoggedIn 必须为 false
    const PV = {
        __relay_internal__pv__sportspostcontextenabledrelayprovider: true,
        __relay_internal__pv__xclientsfeaturesappviewerisloggedinrelayprovider: false,
        __relay_internal__pv__xclientsfeaturestranslationgroktranslatedpostenabledrelayprovider: true,
        __relay_internal__pv__xclientsfeaturestranslationnoteautotranslationenabledrelayprovider: true,
        __relay_internal__pv__xclientsfeaturestweetcomponentsgrokanalyzepostrelayprovider: true,
    };

    // ------------------------------------------------------------------
    // GM 存取（缺失时退化为 localStorage）
    // ------------------------------------------------------------------
    function gmGet(key, fallback) {
        try {
            if (typeof GM_getValue === "function") return GM_getValue(key, fallback);
        } catch (e) {}
        try {
            if (typeof GM !== "undefined" && GM.getValue) {
                const v = GM.getValue(key, fallback);
                if (v && typeof v.then === "function") return fallback;
                return v;
            }
        } catch (e) {}
        try {
            const raw = localStorage.getItem(key);
            return raw == null ? fallback : JSON.parse(raw);
        } catch (e) {
            return fallback;
        }
    }

    function gmSet(key, value) {
        try {
            if (typeof GM_setValue === "function") return GM_setValue(key, value);
        } catch (e) {}
        try {
            if (typeof GM !== "undefined" && GM.setValue) return GM.setValue(key, value);
        } catch (e) {}
        try {
            localStorage.setItem(key, JSON.stringify(value));
        } catch (e) {}
    }

    function gmMenu(label, handler) {
        try {
            if (typeof GM_registerMenuCommand === "function")
                return GM_registerMenuCommand(label, handler);
        } catch (e) {}
        try {
            if (typeof GM !== "undefined" && GM.registerMenuCommand)
                return GM.registerMenuCommand(label, handler);
        } catch (e) {}
    }

    // 跨域接口（syndication）普通 fetch 会被 CORS 挡，必须走 GM_xmlhttpRequest
    function gmFetch(url, headers) {
        return new Promise((resolve) => {
            try {
                if (typeof GM_xmlhttpRequest === "function") {
                    GM_xmlhttpRequest({
                        method: "GET",
                        url,
                        headers: headers || {},
                        timeout: 12000,
                        onload: (r) => {
                            try {
                                resolve(r.status === 200 ? JSON.parse(r.responseText) : null);
                            } catch (e) {
                                resolve(null);
                            }
                        },
                        onerror: () => resolve(null),
                        ontimeout: () => resolve(null),
                    });
                } else {
                    resolve(null);
                }
            } catch (e) {
                resolve(null);
            }
        });
    }

    function loadConfig() {
        let saved = {};
        try {
            saved = gmGet(STORE_KEY, {}) || {};
        } catch (e) {
            saved = {};
        }
        const cfg = {};
        for (const k of Object.keys(DEFAULTS)) cfg[k] = k in saved ? !!saved[k] : DEFAULTS[k];
        return cfg;
    }

    function saveConfig() {
        gmSet(STORE_KEY, Object.assign({}, CONFIG));
    }

    function toggle(key, label) {
        gmMenu((CONFIG[key] ? "✓ " : "✗ ") + label, () => {
            CONFIG[key] = !CONFIG[key];
            saveConfig();
            applyStaticCss();
            schedule();
            toast(CONFIG[key] ? "已开启：" + label : "已关闭：" + label);
        });
    }

    // ------------------------------------------------------------------
    // 样式
    // ------------------------------------------------------------------
    const STYLE_ID = "x-guest-unlock-style";

    const EXTRA_CSS = `
.xgu-big { display:block; width:calc(100% - 32px); margin:10px 16px 0; padding:10px 0;
  border:1px solid rgba(113,117,123,.4); border-radius:12px; font-size:14px; font-weight:600;
  color:var(--x-text-link, rgb(0,133,255)); background:transparent; cursor:pointer; }
.xgu-big[disabled] { color:rgb(113,117,123); cursor:default; }
.xgu-loading { padding:16px; color:rgb(113,117,123); font-size:14px; }
`;


    function applyStaticCss() {
        let el = document.getElementById(STYLE_ID);
        if (!el && !(el = document.head && document.head.querySelector("#" + STYLE_ID))) {
            el = document.createElement("style");
            el.id = STYLE_ID;
            (document.head || document.documentElement).appendChild(el);
        }
        const rules = [];
        // 登录页本身不要动，否则会把登录界面一起藏掉
        const guard = ":root:not([data-xgu-onboarding]) ";
        const guestGuard = ":root[data-xgu-guest] ";

        if (CONFIG.removeWall) {
            rules.push(
                guard + "main > aside:has(a[href*='" + ONBOARDING + "'])",
                guard + "main aside.fixed.bottom-0:has(a[href*='" + ONBOARDING + "'])",
            );
        }
        if (CONFIG.hideLoginCard) {
            rules.push(guard + "section:has(a[href*='" + ONBOARDING + "'])");
        }
        if (CONFIG.hideDialogs) {
            rules.push(
                guard + "[role='dialog']:has(a[href*='" + ONBOARDING + "'])",
                guard + "[data-slot='dialog-content']:has(a[href*='" + ONBOARDING + "'])",
                // 游客点开帖子后的“不要错过…/注册”登录墙（按钮指向 /i/flow 登录注册流程）
                guestGuard + "[role='dialog']:has(a[href*='/i/flow/login'])",
                guestGuard + "[role='dialog']:has(a[href*='/i/flow/signup'])",
                guestGuard + "[data-slot='dialog-content']:has(a[href*='/i/flow/login'])",
                guestGuard + "[data-slot='dialog-content']:has(a[href*='/i/flow/signup'])",
            );
        }
        if (CONFIG.hideHeaderAuth) {
            rules.push(
                guard + "header a[href*='" + ONBOARDING + "?mode=login']",
                guard + "header a[href*='" + ONBOARDING + "?mode=signup']",
                guard + "main > div.sticky.top-0:has(a[href*='" + ONBOARDING + "'])",
            );
        }
        let css = rules.length ? rules.join(",\n") + " {\n  display: none !important;\n}\n" : "";

        if (CONFIG.unclamp) {
            // 只放开帖子正文那种多行折叠，line-clamp-1 是用户名/标题的单行省略，别碰
            css +=
                guard +
                "article [class*='line-clamp-']:not([class*='line-clamp-1']) {\n" +
                "  -webkit-line-clamp: unset !important;\n" +
                "  line-clamp: unset !important;\n" +
                "  display: block !important;\n" +
                "  overflow: visible !important;\n" +
                "  max-height: none !important;\n" +
                "}\n";
        }

        css +=
            "\n.xgu-btn { appearance:none; border:0; background:none; padding:0; margin:2px 0 0;" +
            " color:var(--x-text-link, rgb(0,133,255)); font-size:14px; font-weight:600; cursor:pointer; }\n" +
            ".xgu-btn:hover { text-decoration:underline; }\n" +
            ".xgu-toast { position:fixed; top:16px; left:50%; transform:translateX(-50%); z-index:2147483647;" +
            " background:rgba(0,0,0,.88); color:#fff; padding:10px 16px; border-radius:999px; font-size:14px;" +
            " max-width:min(80vw,520px); box-shadow:0 6px 24px rgba(0,0,0,.35); }\n";

        css += EXTRA_CSS;
        el.textContent = css;
    }

    // ------------------------------------------------------------------
    // 工具
    // ------------------------------------------------------------------
    function isOnboardingPage() {
        return location.pathname.indexOf(ONBOARDING) === 0;
    }

    // ct0 只在登录后下发，用它区分游客/已登录
    function isGuest() {
        return !getCookie("ct0");
    }

    function syncOnboardingFlag() {
        const root = document.documentElement;
        if (!root) return;
        if (isOnboardingPage()) root.setAttribute("data-xgu-onboarding", "1");
        else root.removeAttribute("data-xgu-onboarding");
        // 游客标记：登录墙弹窗类规则只对游客生效，避免误伤已登录用户的正常弹窗
        if (isGuest()) root.setAttribute("data-xgu-guest", "1");
        else root.removeAttribute("data-xgu-guest");
    }

    function getCookie(name) {
        const m = document.cookie.match(new RegExp("(?:^|; )" + name + "=([^;]*)"));
        return m ? decodeURIComponent(m[1]) : "";
    }

    function toast(msg, ms) {
        if (!document.body) return;
        const el = document.createElement("div");
        el.className = "xgu-toast";
        el.textContent = msg;
        document.body.appendChild(el);
        setTimeout(() => el.remove(), ms || 4200);
    }

    function hideEl(el) {
        if (!el || el.nodeType !== 1) return;
        if (el.getAttribute("data-xgu-hidden") === "1") return;
        el.setAttribute("data-xgu-hidden", "1");
        el.style.setProperty("display", "none", "important");
    }

    function clampLevel(el) {
        const m = (el.className || "").toString().match(/line-clamp-(\d+)/);
        return m ? parseInt(m[1], 10) : 0;
    }


    // 帖子自身的 permalink（跳过引用推文那种嵌套 article）
    const RX_PERMA = /^\/([A-Za-z0-9_]{1,20})\/status\/(\d+)\/?$/;

    function articlePermalink(article) {
        for (const a of article.querySelectorAll("a[href]")) {
            if (a.closest("article") !== article) continue;
            const href = a.getAttribute("href") || "";
            if (RX_PERMA.test(href)) return href;
        }
        return null;
    }

    function articleTweetId(article) {
        const m = RX_PERMA.exec(articlePermalink(article) || "");
        return m ? m[2] : null;
    }

    // ------------------------------------------------------------------
    // 取全文：TweetResultByRestId（游客可调）→ 失败时退回 cdn.syndication.twimg.com
    // ------------------------------------------------------------------
    const cache = new Map();
    const fullUrlMaps = new Map(); // TweetResultByRestId 补全文时顺带记下 t.co → 展开 URL

    // 返回：string = 拿到的正文（可能不比已渲染的更长）；null = 请求失败
    async function fetchFullText(id) {
        if (cache.has(id)) return cache.get(id);
        const p = (async () => {
            let netOk = false;
            const vars = Object.assign({}, PV, {
                restId: id,
                withCommunity: false,
                includePromotedContent: false,
                withVoice: false,
                withFocalTweet: false,
            });
            const ct0 = getCookie("ct0");
            const gt = getCookie("gt");
            const headers = {
                "x-twitter-active-user": ct0 ? "yes" : "no",
                "x-twitter-client-language": (document.documentElement.lang || "zh-cn").toLowerCase(),
            };
            if (ct0) headers["x-csrf-token"] = ct0;
            else if (gt) headers["x-guest-token"] = gt;
            headers["authorization"] = "Bearer " + PUBLIC_BEARER;

            const fullUrl =
                location.origin +
                "/i/api/graphql/" +
                TWEET_DOC_ID +
                "/TweetResultByRestId?variables=" +
                encodeURIComponent(JSON.stringify(vars)) +
                "&features=%7B%7D";
            try {
                const res = await fetch(fullUrl, { credentials: "include", headers });
                if (res.ok) {
                    netOk = true;
                    const j = await res.json();
                    const r =
                        j &&
                        j.data &&
                        j.data.tweet_result_by_rest_id &&
                        j.data.tweet_result_by_rest_id.result;
                    if (r) {
                        const note =
                            r.note_tweet &&
                            r.note_tweet.note_tweet_results &&
                            r.note_tweet.note_tweet_results.result;
                        // 新版 schema 里正文在 details.full_text，旧版/兼容路径也一并尝试
                        const text =
                            (note && note.text) ||
                            (r.details && r.details.full_text) ||
                            (r.legacy && r.legacy.tweet && r.legacy.tweet.full_text) ||
                            (r.legacy && r.legacy.full_text) ||
                            "";
                        if (text) {
                            // 顺带记下 t.co → 展开 URL 的映射，补全文后正文链接能解析高亮
                            const emap = {};
                            for (const src2 of [note && note.entities, r.details && r.details.entities]) {
                                for (const u2 of ((src2 || {}).urls) || []) {
                                    if (u2.url && u2.expanded_url) emap[u2.url] = u2.expanded_url;
                                }
                            }
                            if (Object.keys(emap).length) fullUrlMaps.set(String(id), emap);
                            return text;
                        }
                    }
                }
            } catch (e) {}

            // 兜底：内嵌推文用的公开接口，无需任何鉴权（但 CORS 只放行 platform.twitter.com，
            // 所以得走 GM_xmlhttpRequest）
            try {
                const token = (((Number(id) / 1e15) * Math.PI).toString(36) || "1").replace(
                    /(0+|\.)/g,
                    "",
                );
                const j = await gmFetch(
                    "https://cdn.syndication.twimg.com/tweet-result?id=" +
                        encodeURIComponent(id) +
                        "&lang=" +
                        encodeURIComponent((document.documentElement.lang || "zh-cn").toLowerCase()) +
                        "&token=" +
                        encodeURIComponent(token),
                );
                if (j) {
                    netOk = true;
                    const text =
                        (j.note_tweet && j.note_tweet.text) ||
                        (j.article && j.article.title) ||
                        j.text ||
                        "";
                    if (text) return text;
                }
            } catch (e) {}
            return netOk ? "" : null;
        })();
        cache.set(id, p);
        return p;
    }

    function stripClamp(div) {
        div.className = (div.className || "")
            .toString()
            .split(/\s+/)
            .filter((c) => c && !/^(-)?line-clamp-\d+$/.test(c) && c !== "overflow-hidden")
            .concat(["whitespace-pre-wrap"])
            .join(" ");
        div.style.removeProperty("-webkit-line-clamp");
        div.style.removeProperty("display");
        div.style.removeProperty("overflow");
        div.style.removeProperty("max-height");
    }

    // 把全文补回 DOM：渲染文本与全文取最长公共前缀，分叉点之后的尾巴（截断缺失、
    // 或被剥掉的展示型链接——其显示文本如 viktor.com 与全文里的 t.co 原文对不上）
    // 统一换成全文尾巴。分叉点必须落在最后一个非空文本节点内，再往前说明结构不符，
    // 不硬改，只拆 line-clamp。
    function applyFullText(div, full) {
        const rendered = div.textContent || "";
        if (!rendered.trim() || full.length <= rendered.trim().length) return false;
        let i = 0;
        const max = Math.min(rendered.length, full.length);
        while (i < max && rendered.charAt(i) === full.charAt(i)) i++;
        const walker = document.createTreeWalker(div, NodeFilter.SHOW_TEXT, null);
        const nodes = [], starts = [];
        let c, off = 0;
        while ((c = walker.nextNode())) {
            const len = (c.nodeValue || "").length;
            if (c.nodeValue && c.nodeValue.trim()) {
                nodes.push(c);
                starts.push(off);
            }
            off += len;
        }
        if (!nodes.length) return false;
        let hitIdx;
        if (i >= rendered.length) {
            hitIdx = nodes.length - 1; // 纯前缀截断：全文尾巴接在最后一个节点
        } else {
            hitIdx = -1;
            for (let k = 0; k < nodes.length; k++) {
                if (i < starts[k] + nodes[k].nodeValue.length) { hitIdx = k; break; }
            }
            if (hitIdx < 0 || hitIdx < nodes.length - 1) return false;
        }
        nodes[hitIdx].nodeValue = full.slice(starts[hitIdx]);
        stripClamp(div);
        return true;
    }

    function injectExpandButton(article, div, label) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "xgu-btn";
        btn.textContent = label || "展开全文";
        div.setAttribute("data-xgu-busy", "1");
        btn.addEventListener("click", (e) => {
            e.preventDefault();
            e.stopPropagation();
            expand(article, div, btn);
        });
        div.insertAdjacentElement("afterend", btn);
    }

    async function expand(article, div, btn) {
        const id = articleTweetId(article);
        if (!id || !div) return;
        if (btn) btn.textContent = "展开中…";
        let full = null;
        try {
            full = await fetchFullText(id);
        } catch (e) {
            full = null;
        }
        div.removeAttribute("data-xgu-busy");
        if (full === null) {
            // 接口挂了 / gt 过期：留个按钮让用户重试（自动模式下唯一会出现按钮的情况）
            cache.delete(id);
            if (btn) btn.textContent = "展开全文（没取到全文，点这里重试）";
            else injectExpandButton(article, div, "展开全文（没取到全文，点这里重试）");
            return;
        }
        // 拿到的全文更长就改写最后一个文本节点；对不上（文本没缺）就只拆 CSS 折叠
        if (!(full && applyFullText(div, full))) stripClamp(div);
        if (btn) btn.remove();
        schedule();
    }

    // ------------------------------------------------------------------
    // 主清理逻辑
    // ------------------------------------------------------------------
    function processClampedPosts() {
        if (!CONFIG.expandNotes) return;
        for (const div of document.querySelectorAll("article div[class*='line-clamp-']")) {
            if (clampLevel(div) < 2) continue; // line-clamp-1 是用户名那种单行省略
            const article = div.closest("article");
            if (!article) continue;
            const next = div.nextElementSibling;
            if (next && next.classList.contains("xgu-btn")) continue;
            if (div.getAttribute("data-xgu-busy")) continue;
            const id = articleTweetId(article);
            if (!id) continue;
            div.setAttribute("data-xgu-busy", "1");
            if (CONFIG.autoExpand) expand(article, div, null);
            else injectExpandButton(article, div);
        }
    }

    const RX_APP_PROMO =
        /(扫码获取应用|获取 X 应用|下载 X 应用|使用 X 应用打开|在 X 应用中打开|Open in (the )?X app|Get the X app|Download the X app|Scan to get)/i;

    function processAppPromo() {
        if (!CONFIG.hideAppPromo) {
            for (const el of document.querySelectorAll("body > [data-xgu-hidden='1']")) {
                el.removeAttribute("data-xgu-hidden");
                el.style.removeProperty("display");
            }
            return;
        }
        for (const el of document.querySelectorAll("body > button, body > div, body > aside")) {
            const text = (el.innerText || "").trim();
            if (!text || text.length > 120) continue; // 不要碰应用根容器
            if (RX_APP_PROMO.test(text)) hideEl(el);
        }
    }

    // ------------------------------------------------------------------
    // 游客点开帖子后弹出的“不要错过…/注册”登录墙弹窗。
    // 它的按钮可能是 <button>（JS 路由）而不是 <a>，CSS 的 :has(a[href]) 兜不住；
    // 而且只藏弹窗本体不够——外面还有一层全屏遮罩会挡住点击，得连遮罩一起藏。
    // ------------------------------------------------------------------
    const RX_AUTH_WALL =
        /(不要错过|注册|创建.{0,6}账号|登录|加入.{0,6}x|\b(?:sign\s?in|log\s?in|sign\s?up|create\s+(?:your\s+|an\s+)?account|join\s.{0,20}today)\b)/i;

    // 弹窗的根通常是一个 absolute/fixed 全屏层，只藏 dialog 本体会留下透明遮罩挡住页面点击
    function overlayRootOf(el) {
        let root = el;
        for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
            const cs = getComputedStyle(p);
            if (cs.position === "fixed" || cs.position === "absolute") root = p;
        }
        return root;
    }

    function processAuthDialogs() {
        if (!CONFIG.hideDialogs || !isGuest()) return;
        for (const d of document.querySelectorAll("[role='dialog'], [data-slot='dialog-content']")) {
            if (d.getAttribute("data-xgu-authdialog") === "1") continue;
            if (d.querySelector("video")) continue; // 视频灯箱不是登录墙
            let bigMedia = false;
            for (const img of d.querySelectorAll("img")) {
                const r = img.getBoundingClientRect();
                if (r.width > 150 && r.height > 150) { bigMedia = true; break; }
            }
            if (bigMedia) continue; // 图片灯箱不是登录墙
            // 用 textContent 而非 innerText：弹窗可能已被 CSS 藏掉，那时 innerText 是空串
            const text = (d.textContent || "").replace(/\s+/g, " ").trim();
            if (!text || text.length > 1500) continue;
            if (!RX_AUTH_WALL.test(text)) continue;
            d.setAttribute("data-xgu-authdialog", "1");
            hideEl(overlayRootOf(d));
        }
    }

    // 游客拿不到下一页，时间线列表后面那个永远转圈骨架屏就留在那里碍眼，直接去掉
    function processStuckSkeletons() {
        if (!isGuest()) return;
        for (const ul of document.querySelectorAll("ul")) {
            if (!ul.querySelector("article")) continue;
            const host = ul.parentElement;
            if (!host) continue;
            for (const sib of host.children) {
                if (sib === ul) continue;
                if (sib.querySelector("article")) continue;
                if (!sib.querySelector('[class*="bg-fg-alpha"]')) continue;
                hideEl(sib);
            }
        }
    }

    // ------------------------------------------------------------------
    // “自动加载更多”：静默用游客 token 从 GraphQL 里多挖帖子，
    // 结果克隆原生帖子卡片渲染（renderClonedTweet），无感地续在时间线后面
    // ------------------------------------------------------------------
    //
    // 2026-10-27 实测（@DevinAI，1506 posts）：
    //   UserByScreenName    gN4nj1-ZM9aMPdSh9g3M9A  → 200（必须带 PV 变量，features 可以给空）
    //   UserTweets          E8Wq-_jFSaU7hxVcuOPR9g  → 200，永远 100 条 profile_best_highlights；
    //                         count=5/20/100/200 返回一模一样 → 服务端忽略 count，且不下发 cursor
    //   UserHighlightsTweets gmHw9geMTncZ7jeLLUUNOw → 200，40 条，带 Top/Bottom cursor，
    //                         翻第 2 页返回 0 条（说明这 40 条就是全部）
    //   UserMedia / UserTweetsAndReplies / UserOriginalsTimeline / SearchTimeline / Likes → 404
    //   两者按 id 去重 ≈ 115 条，比 SSR 的 5 条多 23 倍；但顺序不是时间线，
    //   也拿不到完整历史（那是登录态才有的 profile-tweets 桶）。
    //
    // doc id 每 2-4 周会轮换。失效时去这两处捞新的：
    //   https://raw.githubusercontent.com/fa0311/twitter-openapi/refs/heads/main/src/config/placeholder.json
    //   https://raw.githubusercontent.com/mikf/gallery-dl/master/gallery_dl/extractor/twitter.py
    // ------------------------------------------------------------------
    const DOCS = {
        userByScreenName: ["gN4nj1-ZM9aMPdSh9g3M9A", "AMIBMjtxEEATh4z8V9GtRg"],
        userTweets: ["E8Wq-_jFSaU7hxVcuOPR9g", "7_KBXBpG0zBPRN6UCIV0-w"],
        userHighlights: ["gmHw9geMTncZ7jeLLUUNOw"],
    };

    let mintedGuestToken = "";

    function fetchSignal() {
        try {
            if (typeof AbortSignal !== "undefined" && AbortSignal.timeout)
                return AbortSignal.timeout(20000);
        } catch (e) {}
        return undefined;
    }

    async function ensureGuestToken() {
        const fromCookie = getCookie("gt");
        if (fromCookie) return fromCookie;
        if (mintedGuestToken) return mintedGuestToken;
        try {
            const res = await fetch("https://api.x.com/1.1/guest/activate.json", {
                method: "POST",
                credentials: "include",
                signal: fetchSignal(),
                headers: { authorization: "Bearer " + PUBLIC_BEARER, "content-type": "application/json" },
            });
            if (res.ok) {
                const j = await res.json();
                if (j && j.guest_token) {
                    mintedGuestToken = j.guest_token;
                    return mintedGuestToken;
                }
            }
        } catch (e) {}
        return "";
    }

    function apiHeaders(gt) {
        const ct0 = getCookie("ct0");
        const h = {
            authorization: "Bearer " + PUBLIC_BEARER,
            "x-twitter-active-user": ct0 ? "yes" : "no",
            "x-twitter-client-language": (document.documentElement.lang || "zh-cn").toLowerCase(),
        };
        if (ct0) h["x-csrf-token"] = ct0;
        else if (gt) h["x-guest-token"] = gt;
        return h;
    }

    // 依次尝试候选 doc id，404 通常意味着这个 id 已经过期
    async function gql(docIds, op, variables) {
        const gt = await ensureGuestToken();
        for (const doc of docIds) {
            const url =
                "https://x.com/i/api/graphql/" + doc + "/" + op +
                "?variables=" + encodeURIComponent(JSON.stringify(variables)) +
                "&features=%7B%7D";
            try {
                const res = await fetch(url, {
                    credentials: "include",
                    signal: fetchSignal(),
                    headers: apiHeaders(gt),
                });
                if (!res.ok) continue;
                const j = await res.json();
                if (j && j.data) return j.data;
            } catch (e) {}
        }
        return null;
    }

    function timelineInstructions(data) {
        const u = data && data.user && data.user.result;
        const tl = u && u.timeline && u.timeline.timeline;
        return (tl && tl.instructions) || [];
    }

    function normTweet(result) {
        if (!result) return null;
        const lg = result.legacy || {};
        const inner = lg.retweeted_status_result &&
            lg.retweeted_status_result.result ? lg.retweeted_status_result.result : null;
        const src = inner || result;
        const slg = src.legacy || {};
        const note = ((src.note_tweet || {}).note_tweet_results || {}).result || {};
        const core = src.core || {};
        const ures = (core.user_results || {}).result || {};
        const user = ures.core || {};
        const rawAva = (ures.avatar && ures.avatar.url) ||
            (ures.core && ures.core.avatar && ures.core.avatar.url) ||
            (ures.legacy && ures.legacy.profile_image_url_https) ||
            ures.profile_image_url_https || "";
        const urls = ((slg.entities || {}).urls || []);
        const urlMap = {};
        for (const u of urls) if (u.url && u.expanded_url) urlMap[u.url] = u.expanded_url;
        const media = ((slg.extended_entities || slg.entities || {}).media || []).map((m) => m.media_url_https).filter(Boolean);
        const ft = note.text || src.details?.full_text || slg.full_text || "";
        // 时间线接口会把长帖尾部的 t.co 链接整段裁掉（实测：legacy 无 note_tweet/details，
        // full_text 停在句子中间）——有 URL 卡片却没有链接正文、或省略号结尾/实体越界，
        // 即疑似截断，渲染后用 TweetResultByRestId 补全文（见 backfillTruncated）
        const needsFull = !note.text && (
            ((result.card || src.card) && !/https?:\/\//.test(ft)) ||
            /…$/.test(ft) ||
            urls.some((u2) => Array.isArray(u2.indices) && u2.indices[1] > ft.length)
        );
        return {
            id: src.rest_id || slg.id_str,
            user: user.screen_name || lg.user_id_str || "",
            name: user.name || "",
            avatar: rawAva.replace("_normal", "_400x400"),
            date: slg.created_at || "",
            text: ft,
            needsFull,
            urls: urls.map((u) => u.expanded_url || u.url).filter(Boolean),
            urlMap,
            media,
            stats: {
                reply: slg.reply_count, retweet: slg.retweet_count,
                like: slg.favorite_count, views: ((src.views || {}).count) || "",
                bookmark: slg.bookmark_count,
            },
            rt: !!inner,
        };
    }

    function tweetResultOf(node) {
        // TimelineTimelineItem: content.itemContent.tweet_results.result
        // TimelineTimelineModule: content.items[].item.content.itemContent.tweet_results.result
        const tr = ((node || {}).itemContent || {}).tweet_results;
        if (tr && tr.result) return tr.result;
        const alt = (node || {}).tweet_results;
        return alt ? alt.result : null;
    }

    function collectTweets(data) {
        const out = [];
        for (const ins of timelineInstructions(data)) {
            for (const e of ins.entries || []) {
                const c = e.content || {};
                if (c.entryType === "TimelineTimelineItem") {
                    const t = normTweet(tweetResultOf(c.itemContent));
                    if (t && t.id) out.push(t);
                } else if (c.entryType === "TimelineTimelineModule") {
                    for (const it of c.items || []) {
                        const inner = (it.item || {}).content || it.item || {};
                        const t = normTweet(tweetResultOf(inner.itemContent) || tweetResultOf(inner));
                        if (t && t.id) out.push(t);
                    }
                }
            }
        }
        return out;
    }

    function profileScreenName() {
        const m = /^\/([A-Za-z0-9_]{1,20})\/?$/.exec(location.pathname);
        if (!m) return null;
        const reserved = ["home", "search", "explore", "notifications", "messages", "i", "settings",
                          "compose", "hashtag", "login", "signup", "about", "tos", "privacy", "jobs"];
        const name = m[1];
        return reserved.indexOf(name.toLowerCase()) >= 0 ? null : name;
    }

    function fmtDate(s) {
        const d = new Date(s);
        return isNaN(d.getTime()) ? "" : d.toISOString().slice(0, 10);
    }

    // 互动数容器里最内层的数字 span（嵌套结构不定，沿单链往下找）
    function innermostSpan(el) {
        let n = el;
        while (n.children.length === 1 && n.firstElementChild.tagName === "SPAN") {
            n = n.firstElementChild;
        }
        return n;
    }

    // 正文兑底定位：不在链接/按钮里、也不包含 time/img/video 等 chrome 的“纯文本块”，
    // 取其中最长的一个（同文本多层嵌套时取最内层）。新版 x-web 没有 tweetText testid 时靠它。
    function mainTextBox(root) {
        const els = [];
        for (const el of root.querySelectorAll("div, span, p")) {
            if (el.closest("a, button, [role='link']")) continue;
            if (el.querySelector("time, img, video, button, [role='link'], [role='group']")) continue;
            const v = (el.textContent || "").trim();
            if (!v) continue;
            if (!v.replace(/[\d.,\s:万亿kKmMbB]/g, "")) continue; // 纯数字串（互动数条）不算正文
            els.push([el, v]);
        }
        if (!els.length) return null;
        let best = "";
        for (const [, v] of els) if (v.length > best.length) best = v;
        let box = null;
        for (const [el, v] of els) if (v === best) box = el; // DOM 序最后 = 最内层
        return box;
    }

    // 在整棵子树里把模板原文精确替换成新值（文本节点级别，嵌套结构再复杂也能命中）
    function replaceTextDeep(root, from, to) {
        if (!from) return;
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
        const hits = [];
        let n;
        while ((n = walker.nextNode())) {
            if ((n.nodeValue || "").trim() === from) hits.push(n);
        }
        for (const h of hits) h.nodeValue = to;
    }

    // 从当前 DOM 里找原生帖子卡片当模板（倒着找避开置顶帖；跳过我们自己克隆的）
    // 2026-10 新版 x-web 实测：卡片内无任何 data-testid；引用卡是嵌套 <article>；
    // 名字在 a[href=/{handle}] 的非 @ 文本里（老 DOM 的 User-Names 作兑底）。
    // 同时记一张带媒体图的卡（mediaCell）：给带图的帖子当模板，否则它们没图位可填
    function templateFromDom() {
        const arts = document.querySelectorAll("article");
        let last = null;
        let lastMedia = null;
        for (let i = arts.length - 1; i >= 0; i -= 1) {
            const art = arts[i];
            if (art.closest(".xgu-more")) continue; // 别拿自己克隆的卡片当模板
            if (art.querySelector("[data-testid='placementTracking']")) continue; // 跳过广告帖
            if (art.parentElement && art.parentElement.closest("article")) continue; // 引用卡的嵌套 article
            let id = "";
            let handle = "";
            for (const a of art.querySelectorAll("a[href]")) {
                if (a.closest("article") !== art) continue;
                const m = RX_PERMA.exec(a.getAttribute("href") || "");
                if (m) { handle = m[1]; id = m[2]; break; }
            }
            if (!id) continue;
            // 名字：同一 handle 的链接里的非 @ 文本（新老 DOM 通用）
            let name = "";
            for (const a of art.querySelectorAll('a[href="/' + handle + '"]')) {
                const w = document.createTreeWalker(a, NodeFilter.SHOW_TEXT, null);
                let n;
                while ((n = w.nextNode())) {
                    const v = (n.nodeValue || "").trim();
                    if (v && v.charAt(0) !== "@") { name = v; break; }
                }
                if (name) break;
            }
            if (!name) {
                const un = art.querySelector("[data-testid='User-Names']");
                if (un) {
                    const w = document.createTreeWalker(un, NodeFilter.SHOW_TEXT, null);
                    let n;
                    while ((n = w.nextNode())) {
                        const v = (n.nodeValue || "").trim();
                        if (v && v.charAt(0) !== "@") { name = v; break; }
                    }
                }
            }
            const cell = art.closest("[data-testid='cellInnerDiv']") || art.closest("li") || art;
            const entry = { cell, identity: { name, handle } };
            if (!last) last = entry;
            // 媒体模板：必须是自己卡内的媒体图（排除嵌套引用卡里的，否则渲染时随引用卡被删）
            if (!lastMedia && [...art.querySelectorAll("img[src*='/media/']")]
                .some((im) => im.closest("article") === art)) lastMedia = entry;
            if (last && lastMedia) break;
        }
        if (!last) return null;
        return {
            cell: last.cell,
            identity: last.identity,
            mediaCell: lastMedia ? lastMedia.cell : null,
            mediaIdentity: lastMedia ? lastMedia.identity : last.identity,
        };
    }

    // 克隆原生卡片，把数据换成挖到的帖子 → 和上面的原生卡片长得一模一样。
    // 2026-10 新版 x-web 实测结构（卡片内无 data-testid）：
    //   正文   div.whitespace-pre-wrap[dir=auto]（嵌套 article 里的是引用卡正文）
    //   引用卡 role=link > article（嵌套）
    //   时间戳 a[href*=status] 文本由 <script>formatRelativePastTimestamp</script> 驱动，无 <time>
    //   互动数 button[aria-label*=转帖/点赞/查看] > span.x-animated-count-visual
    //   头像   a > div.x-avatar > img[src*=profile_images]（带 srcset，换 src 前要先摘掉）
    // 正文富文本：URL / #话题 / @提及 解析成原生样式的链接。
    // 类名照抄页面原生正文链接（x-link text-brand hover:underline），t.co 映射到展开 URL，
    // 显示文本仿原生（去协议、超长截断）；句尾标点不吞进链接
    const RX_RICH = /https?:\/\/[^\s]+|(?:^|(?<=\s))#[^\s#]+|(?:^|(?<=\s))@[A-Za-z0-9_]{1,20}/gu;
    const RX_TRAIL = /[.,;:!?'")\]}…»›\u201D\uFF09\u3011\u3002\uFF0C\u3001]+$/;

    function displayUrl(u) {
        let s = u.replace(/^https?:\/\//i, "").replace(/^www\./i, "");
        return s.length > 32 ? s.slice(0, 31) + "…" : s;
    }

    function renderRichText(box, text, urlMap) {
        box.textContent = "";
        const frag = document.createDocumentFragment();
        let last = 0;
        RX_RICH.lastIndex = 0;
        let m;
        while ((m = RX_RICH.exec(text))) {
            if (m.index > last) frag.appendChild(document.createTextNode(text.slice(last, m.index)));
            let token = m[0];
            let trail = "";
            const tm = token.match(RX_TRAIL);
            if (tm && token.length > tm[0].length) {
                trail = tm[0];
                token = token.slice(0, -trail.length);
            }
            const a = document.createElement("a");
            a.className = "rounded-xs x-link hover:underline max-w-full text-brand";
            if (/^https?:/i.test(token)) {
                const expanded = urlMap && urlMap[token];
                a.href = expanded || token;
                a.textContent = expanded ? displayUrl(expanded) : token;
            } else if (token.charAt(0) === "#") {
                a.href = "/hashtag/" + encodeURIComponent(token.slice(1));
                a.textContent = token;
            } else {
                a.href = "/" + token.slice(1);
                a.textContent = token;
            }
            frag.appendChild(a);
            if (trail) frag.appendChild(document.createTextNode(trail));
            last = m.index + m[0].length;
        }
        if (last < text.length) frag.appendChild(document.createTextNode(text.slice(last)));
        box.appendChild(frag);
    }

    function renderClonedTweet(tpl, t) {
        const cell = tpl.cell.cloneNode(true);
        const art = cell.matches("article") ? cell : cell.querySelector("article");
        if (!art) return null;
        cell.setAttribute("data-xgu-clone", "1");
        if (t.id) cell.setAttribute("data-xgu-id", String(t.id));

        // 置顶/转推横幅：article 下不含 img/video 的短文本直接子块
        for (const child of [...art.children]) {
            if (child.querySelector("img, video")) continue;
            if (/已置顶|转推了|转帖了|Pinned|reposted/i.test((child.textContent || "").trim())) child.remove();
        }
        // 清掉：我们注入的按钮、旧隐藏标记、aria 残留
        for (const el of cell.querySelectorAll(".xgu-btn")) el.remove();
        for (const el of cell.querySelectorAll("[data-xgu-hidden],[data-xgu-authdialog],[data-xgu-busy]")) {
            el.removeAttribute("data-xgu-hidden");
            el.removeAttribute("data-xgu-authdialog");
            el.removeAttribute("data-xgu-busy");
            el.style.removeProperty("display");
        }
        art.removeAttribute("aria-label");

        // 引用卡：嵌套 <article>（连同 role=link 包装）整体拿掉；老 DOM 兜底 cardWrapper/socialContext
        for (const q of [...art.querySelectorAll("article")]) {
            const wrap = q.closest("[role='link']");
            (wrap || q).remove();
        }
        for (const el of cell.querySelectorAll("[data-testid='cardWrapper'], [data-testid='socialContext']")) el.remove();

        // 互动数：新版靠 button[aria-label] 关键词匹配；老 DOM 兜底 app-text-transition-container。
        // 无数据的槽位清空，宁可空着也不留模板的数
        // 互动数：回复动作在新版是 <a href=/compose/post…>，其余是 button，所以两样都要扫；
        // 未知动作清空防串数据，绝不留模板的数
        const statMap = [
            [/(转帖|转推|reposts?|retweets?)/i, t.stats.retweet],
            [/(点赞|喜欢|likes?)/i, t.stats.like],
            [/(查看|浏览|views?)/i, t.stats.views],
            [/(书签|bookmarks?)/i, t.stats.bookmark],
            [/(回复|repl)/i, t.stats.reply],
        ];
        for (const b of art.querySelectorAll("button, a")) {
            const label = b.getAttribute("aria-label") || "";
            const count = b.querySelector(".x-animated-count-visual");
            if (!count || !label) continue;
            let hit = false;
            for (const [rx, v] of statMap) {
                if (rx.test(label)) {
                    count.textContent = v == null || v === "" ? "" : String(v);
                    hit = true;
                    break;
                }
            }
            if (!hit) count.textContent = ""; // 未知动作：清空防串数据，绝不留模板的数
        }
        const counts = [t.stats.reply, t.stats.retweet, t.stats.like, t.stats.views];
        const counters = art.querySelectorAll("[data-testid='app-text-transition-container']");
        for (let i = 0; i < counters.length; i += 1) {
            const v = counts[i];
            innermostSpan(counters[i]).textContent = v == null || v === "" ? "" : String(v);
        }

        // 正文：新版标记 → 老 testid → 纯文本块启发式，三层兑底
        const preDivs = [...art.querySelectorAll("div[class*='whitespace-pre-wrap']")]
            .filter((d) => d.closest("article") === art);
        const txt = preDivs[0] || art.querySelector("[data-testid='tweetText']") || mainTextBox(art);
        if (txt) {
            stripClamp(txt);
            renderRichText(txt, t.text || "", t.urlMap);
        }

        // 时间戳：新版是 <a> + formatter 脚本（无 <time>）；老 DOM 兜底 <time>
        let tsDone = false;
        for (const s of art.querySelectorAll("script")) {
            if (!/formatRelativePastTimestamp/.test(s.textContent || "")) continue;
            const a = s.closest("a");
            if (a) {
                for (const n of [...a.childNodes]) {
                    if (n.nodeType === 3 && (n.nodeValue || "").trim()) n.nodeValue = fmtDate(t.date);
                }
                tsDone = true;
            }
            s.remove(); // 克隆里的 script 不会执行，留着无用
            break;
        }
        if (!tsDone) {
            const time = art.querySelector("time");
            if (time) {
                const d = new Date(t.date);
                if (!isNaN(d.getTime())) time.setAttribute("datetime", d.toISOString());
                time.textContent = fmtDate(t.date);
            }
        }

        // 头像：模板来自同一资料页（作者相同），默认就是对的，只在拿到 URL 时覆写。
        // 千万别删图——拿不到 URL 时删图就是“头像没了”
        const ava = art.querySelector("img[src*='profile_images']");
        if (ava && t.avatar) {
            ava.src = t.avatar;
            ava.removeAttribute("srcset");
            ava.alt = t.name || "";
        }

        // 名字 / @handle：同一资料页默认同名，只有 API 给出不同值（如转推）时才替换；
        // 拿不到新值就保持模板原样，绝不留空
        if (tpl.identity.name && t.name && t.name !== tpl.identity.name) {
            replaceTextDeep(cell, tpl.identity.name, t.name);
        }
        if (tpl.identity.handle && t.user && t.user !== tpl.identity.handle) {
            replaceTextDeep(cell, "@" + tpl.identity.handle, "@" + t.user);
        }

        // 链接全部指向新帖子（时间戳、正文、回复图标都指到 permalink）
        const perma = t.user ? "/" + t.user + "/status/" + t.id : "/i/web/status/" + t.id;
        for (const a of art.querySelectorAll("a[href]")) {
            if (/^\/([^/]+)\/status\/\d+/.test(a.getAttribute("href") || "")) a.setAttribute("href", perma);
        }

        // 媒体：模板的媒体图按序换 src（新版 src 带 ?format=… 查询串，要去掉扩展名），
        // 多余的删掉、没数据也删掉——宁可空着也不能挂模板的图；
        // 视频播放器没有可填数据，整体移除（含播放按钮）；图位不够时不再补，点原帖看全
        for (const vp of art.querySelectorAll("[data-testid='videoPlayer']")) vp.remove();
        for (const v of art.querySelectorAll("video")) v.remove();
        for (const b of art.querySelectorAll("button[aria-label]")) {
            if (/^(播放|Play)/.test(b.getAttribute("aria-label") || "")) b.remove();
        }
        const photos = Array.from(art.querySelectorAll("[data-testid='tweetPhoto']"));
        const mediaImgs = Array.from(art.querySelectorAll("img[src*='/media/']"));
        const slots = (photos.length
            ? photos.map((p) => p.querySelector("img"))
            : mediaImgs).filter(Boolean);
        if (t.media.length) {
            const patchImg = (im, url) => {
                im.src = url.replace(/\.[a-z0-9]+$/i, "") + "?format=jpg&name=small";
                im.removeAttribute("srcset");
                im.alt = "";
            };
            for (let k = 0; k < slots.length; k += 1) {
                if (k < t.media.length) patchImg(slots[k], t.media[k]);
                else {
                    const wrap = slots[k].closest("[data-testid='tweetPhoto']");
                    (wrap || slots[k]).remove();
                }
            }
        } else {
            for (const s of slots) {
                const wrap = s.closest("[data-testid='tweetPhoto']");
                (wrap || s).remove();
            }
        }

        return cell;
    }

    const extraCache = new Map();
    const inflight = new Map(); // 同屏去重：同一资料页只发一次请求

    function renderExtra(host, list) {
        const tpl = templateFromDom();
        host.textContent = "";
        if (!tpl) return;
        const frag = document.createDocumentFragment();
        for (const t of list) {
            if (!t.text && !t.media.length) continue; // 没正文没媒体的空数据别渲染成鬼卡片
            // 带图的帖子用「带图位的模板」，否则模板没图位可填
            const use = t.media.length && tpl.mediaCell
                ? { cell: tpl.mediaCell, identity: tpl.mediaIdentity }
                : tpl;
            const c = renderClonedTweet(use, t);
            if (c) frag.appendChild(c);
        }
        host.appendChild(frag);
        backfillTruncated(host, list);
    }

    // 时间线接口会把长帖尾部的链接整段裁掉（实测 @SpaceXSI 帖：正文停在
    // “The X Subscription is available at”，t.co 被剥掉）。这里用游客可调的
    // TweetResultByRestId（与「展开全文」共用 cache）逐条补全文，原位更新克隆。
    // 限流预算：游客令牌 ~150 次/15 分钟，给「展开全文」留余量
    async function backfillTruncated(host, list) {
        let budget = 60;
        for (const t of list) {
            if (!t.needsFull || budget <= 0) continue;
            budget -= 1;
            let full = null;
            try {
                full = await fetchFullText(t.id);
            } catch (e) {
                full = null;
            }
            if (typeof full !== "string" || full.length <= (t.text || "").length) continue;
            t.text = full;
            t.needsFull = false;
            const cell = host.querySelector('[data-xgu-id="' + String(t.id).replace(/"/g, "") + '"]');
            if (!cell || !document.contains(cell)) continue; // 容器被 React 清场：缓存里已是全文
            const txt = cell.querySelector("div[class*='whitespace-pre-wrap']");
            if (txt) renderRichText(txt, full, fullUrlMaps.get(String(t.id)) || t.urlMap);
        }
    }

    function ensureExtraPosts(screenName) {
        const cached = extraCache.get(screenName);
        if (cached && cached.length) return Promise.resolve(cached);
        let p = inflight.get(screenName);
        if (p) return p;
        p = fetchExtraPosts(screenName).then(
            (list) => {
                inflight.delete(screenName);
                if (list && list.length) extraCache.set(screenName, list);
                return list;
            },
            (err) => {
                inflight.delete(screenName);
                throw err;
            },
        );
        inflight.set(screenName, p);
        return p;
    }

    // 静默加载失败时才降级出一个重试按钮，不默认展示任何提示
    function showRetry(host, screenName, msg) {
        host.setAttribute("data-xgu-state", "error");
        host.textContent = "";
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "xgu-btn xgu-big";
        btn.textContent = msg + "，点这里重试";
        btn.addEventListener("click", (e) => {
            e.preventDefault();
            host.setAttribute("data-xgu-state", "");
            host.textContent = "";
            processLoadMore();
        });
        host.appendChild(btn);
    }

    async function fetchExtraPosts(screenName) {
        const uidData = await gql(DOCS.userByScreenName, "UserByScreenName",
            Object.assign({}, PV, { screenName: screenName }));
        let uid = uidData && uidData.user_result_by_screen_name
            ? uidData.user_result_by_screen_name.result.rest_id : null;
        if (!uid) throw new Error("no-user-id");
        const merged = new Map();
        const ut = await gql(DOCS.userTweets, "UserTweets", {
            userId: uid, count: 100, includePromotedContent: false,
            withQuickPromoteEligibilityTweetFields: false, withVoice: true,
        });
        for (const t of collectTweets(ut)) merged.set(t.id, t);
        let cursor = null;
        for (let page = 0; page < 4; page += 1) {
            const v = { userId: uid, count: 50, includePromotedContent: false, withVoice: true };
            if (cursor) v.cursor = cursor;
            const hl = await gql(DOCS.userHighlights, "UserHighlightsTweets", v);
            if (!hl) break;
            const got = collectTweets(hl);
            let added = 0;
            for (const t of got) if (!merged.has(t.id)) { merged.set(t.id, t); added += 1; }
            cursor = null;
            for (const ins of timelineInstructions(hl)) {
                for (const e of ins.entries || []) {
                    const c = e.content || {};
                    if (c.entryType === "TimelineTimelineCursor" && c.cursorType === "Bottom")
                        cursor = c.value;
                }
            }
            if (!cursor || added === 0) break;
        }
        return [...merged.values()].sort((a, b) => (a.id < b.id ? 1 : -1));
    }

    function processLoadMore() {
        if (!CONFIG.loadExtra || !isGuest()) return;
        const screenName = profileScreenName();
        if (!screenName) return;
        let host = document.querySelector(".xgu-more");
        if (!host) {
            const arts = document.querySelectorAll("article");
            if (!arts.length) return;
            const anchor = arts[arts.length - 1].closest("li") || arts[arts.length - 1];
            if (!anchor || !anchor.parentElement) return;
            host = document.createElement("div");
            host.className = "xgu-more";
            anchor.parentElement.insertBefore(host, anchor.nextSibling);
        }
        // SPA 换了资料页时 React 不一定卸载容器，对不上号就重置
        if (host.getAttribute("data-xgu-screenname") !== screenName) {
            host.setAttribute("data-xgu-screenname", screenName);
            host.setAttribute("data-xgu-state", "");
            host.textContent = "";
        }
        const st = host.getAttribute("data-xgu-state");
        if (st === "loading" || st === "error") return;
        if (st === "done" && host.childElementCount > 0) return;

        const cached = extraCache.get(screenName);
        if (cached && cached.length) {
            host.setAttribute("data-xgu-state", "done");
            renderExtra(host, cached);
            return;
        }

        // 静默自动加载：不发按钮，直接拉数据
        host.setAttribute("data-xgu-state", "loading");
        host.textContent = "";
        const row = document.createElement("div");
        row.className = "xgu-loading";
        row.textContent = "正在通过游客接口加载更多帖子…";
        host.appendChild(row);
        ensureExtraPosts(screenName).then(
            (list) => {
                if (!document.contains(host)) return; // React 把容器摸掉了，下一轮 cleanup 会重建
                if (!list || !list.length) {
                    showRetry(host, screenName, "游客接口没返回帖子");
                    return;
                }
                host.setAttribute("data-xgu-state", "done");
                renderExtra(host, list);
            },
            (err) => {
                if (document.contains(host)) {
                    showRetry(host, screenName, "游客接口载入失败" +
                        (err && err.message ? "（" + err.message + "）" : ""));
                }
            },
        );
    }

    function cleanup() {
        syncOnboardingFlag();
        processClampedPosts();
        processAppPromo();
        processAuthDialogs();
        processStuckSkeletons();
        processLoadMore();
    }

    let scheduled = false;
    function run() {
        if (!scheduled) return;
        scheduled = false;
        try {
            cleanup();
        } catch (e) {
            /* 页面结构变化时不要拖死 observer */
        }
    }
    // 注意：后台标签页里 requestAnimationFrame 根本不执行（自动化/后台打开时就是这样），
    // 所以这里用 setTimeout 做主调度，rAF 只是让前台时更及时；两者谁先到谁跑。
    function schedule() {
        scheduled = true;
        setTimeout(run, 0);
        setTimeout(run, 250);
        requestAnimationFrame(run);
    }
    document.addEventListener("visibilitychange", () => {
        if (!document.hidden) {
            scheduled = false;
            schedule();
        }
    });

    // ------------------------------------------------------------------
    // 点击帖子正文直接跳详情页
    // 游客点时间线里的帖子，X 的前端会把点击拦去登录墙/注册弹窗；但
    // /{user}/status/{id} 详情页本身游客可访问（不在 307 名单里），所以在
    // 捕获阶段接管点击，提取卡内 permalink 直接跳。
    //   - 挂在 window 捕获阶段：早于 X 的 React 委托监听（root 容器/document bubble）
    //   - 只管「正文」区域：按钮/动作条（回复/转帖/点赞/书签/分享/更多）、
    //     @提及、#话题、外链等一律放行原生行为
    //   - 指向本帖的真 <a>（媒体的 /photo/1、/analytics 等子页）统一改跳基础详情页
    //   - pointerdown/mousedown 只 stopPropagation：掐掉 X 的手势监听，不动默认行为
    //   - click 才 preventDefault 并跳转；中键/Ctrl/Meta 开新标签
    //   - 嵌套引用卡里的 article 用 closest 拿到的就是最内层，点引用卡正文跳原帖
    // ------------------------------------------------------------------
    const RX_ANY_STATUS = /^\/([A-Za-z0-9_]{1,20})\/status\/(\d+)/;

    function interceptTweetClick(e) {
        if (!CONFIG.tweetLinks || !isGuest()) return;
        const t = e.target;
        if (!t || !t.closest) return;
        const art = t.closest("article");
        if (!art) return;
        // 交互控件一律放行：动作条按钮、分享/更多菜单、表单、我们注入的按钮
        if (t.closest("button, [role='button'], .xgu-btn, input, textarea, select, [contenteditable='true']")) return;
        const innerA = t.closest("a[href]");
        let perma = null;
        if (innerA) {
            const m = RX_ANY_STATUS.exec(innerA.getAttribute("href") || "");
            if (!m) return; // 非本帖链接（提及/话题/外链）放行
            perma = "/" + m[1] + "/status/" + m[2];
        } else {
            // 非链接非按钮区域：只有点中「正文」才算"打开帖子"，卡片其余位置不管
            const body = t.closest("[data-testid='tweetText'], div[class*='whitespace-pre-wrap']");
            if (!body || body.closest("article") !== art) return;
            perma = articlePermalink(art);
        }
        if (e.type === "pointerdown" || e.type === "mousedown") {
            if (e.button > 1) return;
            e.stopPropagation(); // 不 preventDefault，保留文本选择/默认行为
            return;
        }
        if (e.type === "auxclick" ? e.button !== 1 : e.button !== 0) return;
        if (!perma || perma === location.pathname) return;
        const sel = window.getSelection && window.getSelection();
        if (sel && String(sel).length) return; // 拖选文本后松手也触发 click，别跳
        e.preventDefault();
        e.stopImmediatePropagation();
        if (e.type === "auxclick" || e.ctrlKey || e.metaKey) {
            window.open(perma, "_blank", "noopener");
        } else {
            location.href = perma;
        }
    }
    for (const evType of ["pointerdown", "mousedown", "click", "auxclick"]) {
        W.addEventListener(evType, interceptTweetClick, true);
    }

    // ------------------------------------------------------------------
    // 拦截 SPA 强制跳转登录漏斗
    // 用户主动点“登录/注册”（真实 <a href>）时放行 3 秒
    // ------------------------------------------------------------------
    let allowUntil = 0;
    document.addEventListener(
        "pointerdown",
        (e) => {
            const a = e.target && e.target.closest && e.target.closest("a[href]");
            if (a && (a.getAttribute("href") || "").indexOf(ONBOARDING) >= 0) allowUntil = Date.now() + 3000;
        },
        true,
    );

    function shouldBlock(url) {
        if (!CONFIG.blockForcedLogin) return false;
        if (Date.now() < allowUntil) return false;
        if (url == null) return false;
        const s = String(url);
        return s.indexOf(ONBOARDING) >= 0 && s.indexOf("mode=") >= 0;
    }

    function patchHistory(name) {
        const original = W.history[name];
        if (typeof original !== "function") return;
        W.history[name] = function (state, title, url) {
            if (shouldBlock(url)) {
                toast("已拦截跳转到登录页：该页面对游客不可用（服务端限制）");
                schedule();
                return;
            }
            const ret = original.apply(this, arguments);
            schedule();
            return ret;
        };
    }
    patchHistory("pushState");
    patchHistory("replaceState");
    W.addEventListener("popstate", schedule);
    W.addEventListener("hashchange", schedule);
    W.addEventListener("focus", schedule);

    // ------------------------------------------------------------------
    // 启动
    // ------------------------------------------------------------------
    applyStaticCss();
    syncOnboardingFlag();

    toggle("removeWall", "移除底部登录遮罩墙");
    toggle("hideLoginCard", "移除侧栏登录卡片");
    toggle("hideDialogs", "移除登录弹窗");
    toggle("unclamp", "取消正文折叠");
    toggle("expandNotes", "注入「展开全文」");
    toggle("autoExpand", "自动展开全文");
    toggle("blockForcedLogin", "拦截强制跳转登录");
    toggle("hideAppPromo", "隐藏扫码下载 App 浮层");
    toggle("hideHeaderAuth", "隐藏顶部登录/注册按钮");
    toggle("loadExtra", "自动加载更多帖子（游客接口）");
    toggle("tweetLinks", "点击帖子直接跳详情页");

    const mo = new MutationObserver(() => schedule());

    function start() {
        applyStaticCss();
        scheduled = true;
        run();
        schedule();
        mo.observe(document.documentElement, { childList: true, subtree: true });
    }

    if (document.documentElement) start();
    document.addEventListener("DOMContentLoaded", start);
    W.addEventListener("load", schedule);
})();
