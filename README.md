# 开发工具集

这是一个用于存放日常开发脚本的工具集仓库。

## 终端工具

**文件**: [windows-terminal.json](./windows-terminal.json) | [starship.toml](./starship.toml)

- **windows-terminal.json** - Windows Terminal 的配置文件，包含主题、快捷键、终端配置等设置
- **starship.toml** - Starship 跨平台 shell 提示符的配置文件，支持 Fish/Bash/Zsh 等多种 shell

## Fish Shell 开发工具

**文件**: [devtools.fish](./devtools.fish)

### Git 别名

- `main` - 切换到 main 分支
- `cl` - git clone 的简写
- `gp` - git push 的简写
- `gd` - 删除所有非 main 分支
- `gpl` - git pull --rebase 的简写
- `gnoe` - git commit --amend --reset-author --no-edit 的简写
- `gc` - git checkout 的简写
- `gda` - 获取最新分支并删除所有非 main 分支

### Node.js 工具

- `node-lts` - 安装并配置最新的 Node.js LTS 版本（使用 fnm），同时自动安装：
  - `@antfu/ni` - 统一的包管理器运行器
  - `@openai/codex` - OpenAI Codex CLI 工具

### 其他工具

- `kp <port>` - 杀死指定端口的进程
- `py` - python3 的别名
- `myip` - 检查代理是否工作（显示 IP 信息）
- `d` - `nr dev` 的别名（需要 @antfu/ni）
- `e` - `edit.exe` 的别名（Windows 编辑器）

## CLI / 系统服务

| 工具 | 描述 | 文件 |
|------|------|------|
| **devin-autoretry** | Devin CLI 免费模型撞 429 后，按 5 分钟窗口串行补发 `continue`（systemd 常驻） | [devin-autoretry](./devin-autoretry) · [说明](./devin-autoretry.md) |

```bash
cd /coding/tools
ln -sf "$PWD/devin-autoretry" ~/.local/bin/devin-autoretry
install -Dm644 devin-autoretry.service /etc/systemd/system/
systemctl daemon-reload && systemctl enable --now devin-autoretry
```

调度模型：注入当成稀缺令牌 → 全局同时只发 1 条 → 12 秒探针判定「接住 / 429」→ 一遇 429 就封窗到下个窗口边界。
依据与参数见 [devin-autoretry.md](./devin-autoretry.md)。

## 工具列表

| 工具 | 描述 | 文件 |
|------|------|------|
| **YouTube 视频截图** | 视频截图当前时间戳，保存、复制截图 | [youtube-screenshot.user.js](./youtube-screenshot.user.js) |
| **中英文空格排版** | 中英/数字混排的视觉留白（不改文本）；跳过输入框、代码块和可编辑区域。 | [cjk-latin-autospace.user.js](./cjk-latin-autospace.user.js) |
| **x.user.js** | 树状结构标记 X 左侧栏相关页面元素 | [x.user.js](./x.user.js) |
| **X 回复过滤** | 从用户 `/with_replies` 里筛出有非本人回复的回复，并可内联展开对话。 | [x-reply-filter.user.js](./x-reply-filter.user.js) |
| **x-com-block.user.js** | 黑名单csv批量屏蔽 | [x-com-block.user.js](./x-com-block.user.js) |
| **m365-copilot-gpt-deep-thinking** | 打开 Microsoft 365 Copilot 聊天页或新建聊天时，自动将模型选择器设为「GPT-5.6 Sol 深度思考」；无 Sol 子菜单时回退到扁平「深度思考」 | [m365-copilot.user.js](./m365-copilot.user.js) |
| **linux.do 发帖时间列** | 给 linux.do 话题列表新增发帖时间列，适配移动端和多主题 | [linux-do-post-time.user.js](./linux-do-post-time.user.js) |
| **X 游客解锁** | 去掉未登录访问 x.com 时的“继续前往 X”遮罩墙 / 侧栏登录卡片 / 登录弹窗（含点帖后的注册墙），展开被截断的正文；资料页静默自动追加游客接口挖到的帖子（克隆原生卡片渲染） | [x-guest-unlock.user.js](./x-guest-unlock.user.js) |
| **HarmonyOS Sans SC 字体替换** | 白名单站点字体替换为 HarmonyOS Sans SC（webfont + 本地回退），菜单一键添加当前站点 | [harmonyos-sans-sc.user.js](./harmonyos-sans-sc.user.js) |

<img width="2116" height="1216" alt="PixPin_2026-08-19_15-50-11" src="https://github.com/user-attachments/assets/867cad64-5094-40d2-a568-ad0c2600c84c" />

### x-guest-unlock.user.js

未登录（游客）访问 x.com 时的限制解除。2026-10 对新版 x-web（TanStack Start SSR + Relay）实测的前/后端分界：

**前端限制（脚本已解除）**

| 现象 | 实现 | 定位方式 |
|------|------|----------|
| 底部“查看 X 的完整个人资料 / 继续前往 X”遮罩墙 | `main > aside.fixed.bottom-0`，内含渐变遮罩 + `<a href="/i/jf/onboarding/web?mode=login&redirect_after_login=...">`；html/body **没有** overflow:hidden，帖子其实都在 DOM 里，只是被 fixed 层盖住并拦截点击 | CSS `:has()` 隐藏 |
| 侧栏“登录或注册 X”卡片 | `aside.hidden.lg\:flex > … > section:has(a[href*="/i/jf/onboarding"])` | CSS `:has()` 隐藏 |
| 登录弹窗（含点帖后的“不要错过…/注册”注册墙） | dialog:has(a[href*="/i/flow/login|signup"])；按钮是 <button> 时按文案兜底（连同全屏遮罩一起隐藏，仅游客态生效） | CSS + JS |
| “扫码获取应用”浮层 | `body > button.fixed`（文案匹配） | JS 隐藏 |
| 长帖正文被截断 | 正文容器带 Tailwind `line-clamp-5`，游客端不给“显示更多”按钮；**完整文本并不在 DOM 里**，要用游客可调的 GraphQL 取回 | 注入“展开全文”按钮 |

**后端限制（脚本无法解除）**

- 资料页时间线：SSR 服务端执行 `UserOriginalsTimeline`（`count:20, cursor:null`），只回 5 条 entry + `TimelineTerminateTimeline`，**没有 BottomCursor**，客户端无从翻页；`?count=100` / `?cursor=` 等 URL 参数被忽略。
- 客户端直接调 `UserOriginalsTimeline`（doc id `rVE8i-Vb3CHvwPTvTKgDJw`）→ **404**（游客禁止）。
- `/search`、`/explore`、`/hashtag/*`、`/i/lists`、`/<user>/media|with_replies|reposts` → **HTTP 307** 跳 `/i/jf/onboarding/web?mode=login`。
- 帖子详情只给 focal + 2 条回复线程（`TweetDetail` 游客可调，但同样无游标）。
- 游客**可以**调通的接口（`authorization: Bearer <公开 bearer>` + `x-guest-token: <gt cookie>` + `x-twitter-active-user: no`）：`UserByScreenName`、`TweetResultByRestId`（`kz76KDSlN6fcOJyezSmqZg`，脚本取长帖全文用的就是它）、`TweetDetail`。另外 `cdn.syndication.twimg.com/tweet-result?id=…&token=…` 完全免鉴权，脚本作为兜底。

登录页 `/i/jf/onboarding/*` 会打上 `:root[data-xgu-onboarding]`，所有隐藏规则都带 `:root:not([data-xgu-onboarding])` 前缀，避免把登录界面一起藏掉。

如果哪天“展开全文”失效，多半是 doc id 换了：去 `abs.twimg.com/x-web/x-web/assets/*.js` 里搜 `params:{id:` 找 `TweetResultByRestId` 的新 id 即可。

### 追加实测：游客 token 到底能挖多少（2026-10-27）

`count: 20` 是**客户端**硬编码的请求参数（`getVariables`），不是服务端限制。游客身份下服务端
完全忽略 `count`：`count=5/20/100/200` 返回的字节数一模一样。

| 查询 | doc id | 游客结果 |
|------|--------|----------|
| `UserByScreenName` | `gN4nj1-ZM9aMPdSh9g3M9A` | 200，`result.rest_id`（必须带 PV 变量，`features` 可以给空对象） |
| `UserTweets` | `E8Wq-_jFSaU7hxVcuOPR9g` | 200，**固定 100 条** `profile_best_highlights`，无 cursor |
| `UserHighlightsTweets` | `gmHw9geMTncZ7jeLLUUNOw` | 200，40 条，**有 Top/Bottom cursor**（翻第 2 页返回 0 条 = 已到底） |
| `TweetResultByRestId` | `kz76KDSlN6fcOJyezSmqZg` | 200，含 `note_tweet` 全文 → 脚本「展开全文」用它 |
| `TweetDetail` | `xllWRe9mpQZ2bhfWxZLdXQ` | 200，但只有 focal + 2 条回复线程，无 cursor |
| `UserMedia` / `UserTweetsAndReplies` / `UserOriginalsTimeline` / `UserRepliesTimeline` / `UserVideoTimeline` / `SearchTimeline` / `Likes` / `Followers` | — | **404**（游客禁止） |

结论：SSR 页面给 5 条，而用游客 token 直接调 GraphQL 能挖到 **115 条**（100 精选 + 15 条
Highlights 独有，按 id 去重），所以脚本会在资料页**静默自动**加载这批帖子，并克隆时间线
原生卡片渲染（正文/时间/媒体/互动数逐项替换；头像与名字来自同一作者，仅拿到新数据时覆写），
无感续在 SSR 5 条后面。但这 115 条来自“精选/Highlights”桶，**不是时间线顺序**，也拿不到
全部历史（那是登录态才有的 `profile-tweets`）。

克隆渲染适配的 2026-10 x-web DOM 事实（卡片内**无任何 data-testid**，老版的
`tweetText`/`User-Names`/`app-text-transition-container` 全部不存在）：

- 正文容器：`div.whitespace-pre-wrap[dir=auto]`；嵌套 `<article>`（外包 `role=link`）里的
  同类 div 是引用卡正文，不要碰
- 时间戳：`<a href=/{user}/status/{id}>` 内嵌
  `<script>__xClientTextFormatters.run(…, "formatRelativePastTimestamp", …)</script>`，
  **没有 `<time>` 元素**；克隆里替换文本节点后要把 script 删掉（惰性的，留着无用）
- 互动数：`button[aria-label="N 转帖. 转帖"]` 里的 `span.x-animated-count-visual`；
  **回复动作是 `<a href="/compose/post?in_reply_to=…">` 不是 button**，扫互动数要连 `a` 一起扫
- 头像：`div.x-avatar > img[src*=profile_images]`，带 `srcset`（换 `src` 前必须先摘掉）；
  媒体图在 `img[src*="/media/"]`，src 是 `?format=webp&name=large` 查询串风格
- 正文链接：原生为 `<a class="rounded-xs x-link … text-brand">`；脚本把 URL/#话题/@提及
  解析成同款链接，t.co 映射展开 URL 并仿原生显示（去协议、超长截断），句尾标点留在链接外
- 时间线容器 `UL > LI > ARTICLE`，模板克隆直接用整个 LI（含边框样式）

配套事实：

- 没有 `gt` cookie 时可以 `POST https://api.x.com/1.1/guest/activate.json`（只需公开 bearer），
  响应头 `access-control-allow-origin: https://x.com` → 页面内 fetch 可用。
- 游客 token 限流约 **150 请求 / 15 分钟**。
- 请求头必须是 `x-twitter-active-user: no` + `x-guest-token: <gt>`；写成 `yes` 会 403。
- doc id 每 2-4 周轮换，捞新 id 的活数据源：
  - `fa0311/twitter-openapi` → `src/config/placeholder.json`（含 variables/features/fieldToggles）
  - `mikf/gallery-dl` → `gallery_dl/extractor/twitter.py`
  - `zedeus/nitter` → `src/**.nim`
- **时间线接口会把长帖尾部链接整段裁掉**（实测 @SpaceXSI 帖：UserTweets 的 `legacy.full_text`
  261 字符停在 “…available at”，且无 `note_tweet`/`details`/`entities.urls`；而
  `TweetResultByRestId` 的 `note_tweet…text` 有完整 286 字符含 `https://t.co/…`）。脚本按
  「有 URL 卡片但正文无 http / 省略号结尾 / 实体越界」标记疑似截断，渲染后用
  TweetResultByRestId 静默补全（限流预算 60 条，与「展开全文」共用缓存）

### 匿名访问 x.com 的第三方方案（同日实测）

公共镜像基本被 X Corp 打掉了：2026-08-24 起 Nitter 项目收到 cease-and-desist
（[zedeus/nitter#1442](https://github.com/zedeus/nitter/issues/1442)）。

| 目标 | 实测结果 |
|------|----------|
| `xcancel.com`（多数 2026 指南首选） | **451 “XCancel service is suspended”** |
| `nitter.net` | 200 但页面里没有推文（状态页） |
| `nitter.tiekoetter.com` / `nitter.kareem.one` | Cloudflare “Making sure you're not a bot!” |
| `nitter.poast.org` / `nitter.catsarch.com` | 连接失败 |
| `twiiit.com` | 403 |
| `api.fxtwitter.com/<user>/status/<id>` | **200**，完整推文 JSON（单条可用，用户时间线不可用） |
| `cdn.syndication.twimg.com/tweet-result?id=…&token=…` | **200**，免鉴权（脚本兜底路径） |

值得看的仓库：

- `DevamShah/pravaha` — 自建，走公开 guest token，能看时间线/单推/趋势；README 里明确写了
  SearchTimeline 对 guest 封禁、~150 req/15min、queryId 2-4 周轮换（与本次实测一致）。
- `fa0311/twitter-openapi` + `fa0311/TwitterInternalAPIDocument` — 维护中的非官方 X 内部接口
  定义与 queryId 来源。
- `FixTweet/FxTwitter` — fixup 服务（fxtwitter/vxtwitter），把 x.com 链接换成免登录的可嵌入页面 + JSON API。
- `ryantenney/xcancel-forwarder`、`ThatRendle/nitterify` — 把 x.com 链接改写到镜像（镜像今天基本都挂了，思路可复用）。
- `mikf/gallery-dl`、`yt-dlp/yt-dlp` — 抓 X 的图片/视频（多数场景需要登录 cookie）。


### x-clean.user.js

- 隐藏不必要的营销按钮
- 右侧边栏快捷搜索
- 马赛克 DEMO 模式

```text
header[role="banner"]  (width=88 via CSS)
└─ div (header 内第一个/唯一 div, width=88 via CSS)
   └─ div (top-parent, width=88 via JS；flex column; justify-content: space-between)
      ├─ div (top)
      │  ├─ div (logo)
      │  ├─ div (left-top)
      │  │  └─ nav[role="navigation"]
      │  │     ├─ a[href="/home"] ...
      │  │     ├─ a[href="/notifications"] ...
      │  │     └─ ...
      │  └─ div (left-middle)
      │     └─ a[href="/compose/post"]  (发帖按钮)
      └─ div (account)
         └─ div (account-inner / wrapper)
            └─ button[data-testid="SideNav_AccountSwitcher_Button"] avatar
               ├─ div (userAvatar-parent)
               │  └─ div[data-testid="UserAvatar-Container-<username>"] userAvatar
               ├─ div (extra-1, 宽度变小时会隐藏)
               └─ div (extra-2, 宽度变小时会隐藏)
```
