# Developer Tools

A personal collection of daily developer scripts, CLI configurations, Fish shell utilities, and browser userscripts.

## Terminal & Editor Configs

**Files**: [windows-terminal.json](./windows-terminal.json) | [starship.toml](./starship.toml) | [zed-settings.json](./zed-settings.json)

- **windows-terminal.json** — Windows Terminal configuration including color schemes, keybindings, font settings, and profile defaults.
- **starship.toml** — Cross-shell Starship prompt configuration compatible with Fish, Bash, Zsh, and more.
- **zed-settings.json** — Zed editor settings.

## Antigravity CLI Status Line

**Files**: [statusline.py](./antigravity-cli/statusline.py) | [statusline.sh](./antigravity-cli/statusline.sh) | [settings.example.json](./antigravity-cli/settings.example.json)

Custom status line for Antigravity CLI (`agy`) aligned with the Codex TUI status header style:

- **Codex-style left layout**: `model │ git │ 5h quota + local HH:MM reset │ weekly quota` using Nerd Font v3 icons (no block/sparkline bars).
- **Orchestrator planner + executor resolution**: Reads `orchestrator.planner` and `orchestrator.executor` from `~/.gemini/antigravity-cli/settings.json` (with official defaults fallback) so `Orchestrator (...)` expands to the active planner + executor pair.
- **Cached Git status**: Single-call `git -c core.fsmonitor=false status --porcelain=v2 --branch -z --untracked-files=normal` with a 3s temp-file cache and 1.5s timeout, showing branch, `↑ahead`, `↓behind`, `+changed`, and `?untracked`.
- **Clean context & session telemetry**: Displays context usage (`%` and token ratio, without `ctx` prefix), estimated USD cost, active modes/extras, conversation ID prefix (`-` before the first prompt), and responsive 1-line / 2-line fallback based on `terminal_width`.

### Setup

1. Copy `statusline.py` and `statusline.sh` to `~/.gemini/antigravity-cli/` and ensure `statusline.sh` is executable (`chmod +x ~/.gemini/antigravity-cli/statusline.sh`).
2. Add the `statusLine` block from [settings.example.json](./antigravity-cli/settings.example.json) into `~/.gemini/antigravity-cli/settings.json`.
3. Configure your terminal emulator to use a Nerd Font v3 font (e.g., `JetBrainsMono Nerd Font` or `CaskaydiaCove Nerd Font`).

## Fish Shell Utilities

**File**: [devtools.fish](./devtools.fish)

### Git Aliases

- `main` — Switch to the `main` branch
- `cl` — Shorthand for `git clone`
- `gp` — Shorthand for `git push`
- `gd` — Delete all local branches except `main`
- `gpl` — Shorthand for `git pull --rebase`
- `gnoe` — Shorthand for `git commit --amend --reset-author --no-edit`
- `gc` — Shorthand for `git checkout`
- `gda` — Fetch latest branches and delete all non-`main` branches

### Node.js Tools

- `node-lts` — Install and configure the latest Node.js LTS release via `fnm`, and automatically install:
  - `@antfu/ni` — Unified package manager runner
  - `@openai/codex` — OpenAI Codex CLI

### Other Utilities

- `kp <port>` — Kill the process listening on the specified port
- `py` — Alias for `python3`
- `myip` — Check proxy connectivity by displaying current public IP info
- `d` — Alias for `nr dev` (requires `@antfu/ni`)
- `e` — Alias for `edit.exe` (Windows editor)

## CLI / System Services

- **devin-autoretry** has moved to [devin-dashboard](../devin-dashboard): automatically retries `continue` in 5-minute windows when Devin CLI free models hit HTTP 429 (managed via systemd). Scripts, systemd units, rule examples, and docs live there.

## Userscripts

| Tool | Description | File |
|------|-------------|------|
| **YouTube Screenshot** | Capture the current video frame timestamp to save or copy to clipboard | [youtube-screenshot.user.js](./youtube-screenshot.user.js) |
| **Bilibili Subtitle Stitch** | Capture a full frame first, then stitch subsequent bottom subtitle crops chronologically; supports crop range adjustment, segment jump/delete, download, and copy | [bilibili-subtitle-stitch.user.js](./bilibili-subtitle-stitch.user.js) |
| **CJK-Latin Autospace** | Visual spacing between CJK and Latin/numeric text without mutating content; skips inputs, code blocks, and editable elements | [cjk-latin-autospace.user.js](./cjk-latin-autospace.user.js) |
| **x.user.js** | Mark X left sidebar elements in a tree structure | [x.user.js](./x.user.js) |
| **X Reply Filter** | Filter replies from a user's `/with_replies` tab to show replies from other users with inline thread expansion | [x-reply-filter.user.js](./x-reply-filter.user.js) |
| **x-com-block.user.js** | Batch block users from a CSV blocklist | [x-com-block.user.js](./x-com-block.user.js) |
| **linux.do Post Time Column** | Add a post creation timestamp column to the linux.do topic list with mobile and multi-theme support | [linux-do-post-time.user.js](./linux-do-post-time.user.js) |
| **X Guest Unlock** | Remove unauthenticated X overlays, sidebar login cards, and signup modals; expand truncated long posts; silently append guest-API fetched posts on profile pages via cloned native cards | [x-guest-unlock.user.js](./x-guest-unlock.user.js) |
| **HarmonyOS Sans SC Font** | Replace fonts on whitelisted sites with HarmonyOS Sans SC (webfont + local fallback), with one-click menu toggle for the current site | [harmonyos-sans-sc.user.js](./harmonyos-sans-sc.user.js) |

- **m365-copilot-gpt-deep-thinking** has moved to [chatgpt-usage](../chatgpt-usage/m365-copilot.user.js).

<img width="2116" height="1216" alt="PixPin_2026-08-19_15-50-11" src="https://github.com/user-attachments/assets/867cad64-5094-40d2-a568-ad0c2600c84c" />

### `x-guest-unlock.user.js`

Removes restrictions when browsing `x.com` as an unauthenticated guest. Verified frontend/backend boundaries on the 2026-10 `x-web` (TanStack Start SSR + Relay) stack:

**Frontend restrictions (bypassed by the script)**

| Symptom | Implementation | Selector / Strategy |
|---------|----------------|---------------------|
| Bottom "View full profile / Continue to X" overlay wall | `main > aside.fixed.bottom-0` containing gradient overlay + `<a href="/i/jf/onboarding/web?mode=login&redirect_after_login=...">`; `html`/`body` do **not** have `overflow:hidden` — posts remain in the DOM underneath | Hidden via CSS `:has()` |
| Sidebar "Log in or sign up" card | `aside.hidden.lg\:flex > … > section:has(a[href*="/i/jf/onboarding"])` | Hidden via CSS `:has()` |
| Login/signup modal (including post-click signup wall) | `dialog:has(a[href*="/i/flow/login\|signup"])`, with button text fallback and full-screen backdrop removal (guest mode only) | CSS + JS |
| "Get the app" QR floating button | `body > button.fixed` matched by text | Hidden via JS |
| Truncated long post body | Container uses Tailwind `line-clamp-5` without a "Show more" button for guests; full text is absent from the DOM and fetched via guest GraphQL | Injects "Show more" button |

**Backend restrictions (cannot be bypassed by userscript)**

- Profile timeline: SSR runs `UserOriginalsTimeline` (`count:20, cursor:null`) and returns only 5 entries + `TimelineTerminateTimeline` with **no `BottomCursor`**, preventing pagination; `?count=100` / `?cursor=` URL parameters are ignored.
- Direct client calls to `UserOriginalsTimeline` (doc ID `rVE8i-Vb3CHvwPTvTKgDJw`) return **404** (blocked for guests).
- `/search`, `/explore`, `/hashtag/*`, `/i/lists`, and `/<user>/media|with_replies|reposts` return **HTTP 307** redirecting to `/i/jf/onboarding/web?mode=login`.
- Post details return only the focal tweet + 2 reply thread items (`TweetDetail` works for guests, also without cursor).
- Guest-accessible endpoints (`authorization: Bearer <public bearer>` + `x-guest-token: <gt cookie>` + `x-twitter-active-user: no`): `UserByScreenName`, `TweetResultByRestId` (`kz76KDSlN6fcOJyezSmqZg`, used to expand long posts), and `TweetDetail`. `cdn.syndication.twimg.com/tweet-result?id=…&token=…` also requires no auth and acts as a fallback.

Login pages (`/i/jf/onboarding/*`) receive `:root[data-xgu-onboarding]`, and all hiding rules are scoped with `:root:not([data-xgu-onboarding])` so the sign-in flow stays intact.

If "Show more" stops working, the GraphQL doc ID likely rotated: search `abs.twimg.com/x-web/x-web/assets/*.js` for `params:{id:` to locate the new `TweetResultByRestId` ID.

### Additional Findings: Guest Token Scraping Limits (2026-10-27)

`count: 20` is a **client-side** hardcoded request parameter (`getVariables`), not a server limit. For guests, the server ignores `count` completely (`count=5/20/100/200` return identical byte sizes).

| Query | Doc ID | Guest Result |
|-------|--------|--------------|
| `UserByScreenName` | `gN4nj1-ZM9aMPdSh9g3M9A` | 200, `result.rest_id` (requires PV variable; `features` can be `{}`) |
| `UserTweets` | `E8Wq-_jFSaU7hxVcuOPR9g` | 200, **fixed 100 items** (`profile_best_highlights`), no cursor |
| `UserHighlightsTweets` | `gmHw9geMTncZ7jeLLUUNOw` | 200, 40 items, **has Top/Bottom cursor** (page 2 returns 0 items = end) |
| `TweetResultByRestId` | `kz76KDSlN6fcOJyezSmqZg` | 200, includes full `note_tweet` text (used for expansion) |
| `TweetDetail` | `xllWRe9mpQZ2bhfWxZLdXQ` | 200, focal + 2 replies only, no cursor |
| `UserMedia` / `UserTweetsAndReplies` / `UserOriginalsTimeline` / `UserRepliesTimeline` / `UserVideoTimeline` / `SearchTimeline` / `Likes` / `Followers` | — | **404** (blocked for guests) |

Conclusion: SSR gives 5 posts, while guest GraphQL calls yield **115 posts** (100 curated + 15 Highlights-only after ID deduplication). The script silently loads them on profile pages and renders them by cloning native timeline cards (updating body, timestamp, media, and engagement counts; author avatar/name are overwritten only when fresh data arrives) seamlessly after the 5 SSR items. Note that these 115 items come from curated/Highlights buckets rather than strict chronological order or full history (which requires authenticated `profile-tweets`).

2026-10 `x-web` DOM facts for cloned rendering (cards have **no `data-testid`** attributes; legacy `tweetText` / `User-Names` / `app-text-transition-container` are gone):

- Post body: `div.whitespace-pre-wrap[dir=auto]`; matching divs inside nested `<article>` (wrapped by `role=link`) belong to quoted cards and must be left untouched.
- Timestamp: `<a href=/{user}/status/{id}>` embeds `<script>__xClientTextFormatters.run(…, "formatRelativePastTimestamp", …)</script>` with **no `<time>` element**; remove the lazy script after replacing the text node in clones.
- Engagement counts: `span.x-animated-count-visual` inside `button[aria-label="N 转帖. 转帖"]` (zh-CN locale selector); the **reply action is `<a href="/compose/post?in_reply_to=…">`, not a `<button>`**, so count scanning must include `<a>` elements.
- Avatar & media: `div.x-avatar > img[src*=profile_images]` carries `srcset` (strip `srcset` before replacing `src`); media images live at `img[src*="/media/"]` using `?format=webp&name=large`.
- Inline links: native links use `<a class="rounded-xs x-link … text-brand">`; the script parses URLs, hashtags, and mentions into matching links, expands `t.co` URLs using native formatting (stripping scheme, truncating long URLs), and keeps trailing punctuation outside `<a>`.
- Timeline container: `UL > LI > ARTICLE`; card cloning copies the entire `LI` (preserving border styles).

Supporting details:

- When no `gt` cookie exists, `POST https://api.x.com/1.1/guest/activate.json` (with only the public bearer token) returns `access-control-allow-origin: https://x.com` for in-page `fetch`.
- Guest token rate limit is ~**150 requests / 15 minutes**.
- Requests must send `x-twitter-active-user: no` + `x-guest-token: <gt>`; sending `yes` returns 403.
- Doc IDs rotate every 2–4 weeks; live sources for updated IDs:
  - `fa0311/twitter-openapi` → `src/config/placeholder.json` (includes `variables`/`features`/`fieldToggles`)
  - `mikf/gallery-dl` → `gallery_dl/extractor/twitter.py`
  - `zedeus/nitter` → `src/**.nim`
- **Timeline endpoints truncate trailing URLs on long posts** (observed on `@SpaceXSI`: `UserTweets`'s `legacy.full_text` stops at 261 chars `"…available at"` with no `note_tweet`/`details`/`entities.urls`, whereas `TweetResultByRestId`'s `note_tweet…text` has the full 286 chars including `https://t.co/…`). The script flags likely truncated posts (URL card present without `http` in body, trailing ellipsis, or out-of-bounds entities) and silently backfills them via `TweetResultByRestId` (60-post rate-limit budget, shared cache with "Show more").

### Third-Party Anonymous X Access (Verified Same Day)

Public mirrors are largely shut down since Nitter received a cease-and-desist on 2026-08-24 ([zedeus/nitter#1442](https://github.com/zedeus/nitter/issues/1442)):

| Target | Observed Result |
|--------|-----------------|
| `xcancel.com` (top pick in most 2026 guides) | **451 "XCancel service is suspended"** |
| `nitter.net` | 200, status page with no tweets |
| `nitter.tiekoetter.com` / `nitter.kareem.one` | Cloudflare "Making sure you're not a bot!" |
| `nitter.poast.org` / `nitter.catsarch.com` | Connection failed |
| `twiiit.com` | 403 |
| `api.fxtwitter.com/<user>/status/<id>` | **200**, full tweet JSON (single post only, no user timeline) |
| `cdn.syndication.twimg.com/tweet-result?id=…&token=…` | **200**, no auth required (used as script fallback) |

Notable repositories:

- `DevamShah/pravaha` — Self-hosted client using public guest tokens for timelines/posts/trends; its README documents the guest SearchTimeline block, ~150 req/15min limit, and 2–4 week queryId rotation (matching our observations).
- `fa0311/twitter-openapi` + `fa0311/TwitterInternalAPIDocument` — Maintained unofficial X internal API definitions and queryId sources.
- `FixTweet/FxTwitter` — Fixup service (`fxtwitter`/`vxtwitter`) rewriting `x.com` links to embed-friendly pages + JSON API without login.
- `ryantenney/xcancel-forwarder`, `ThatRendle/nitterify` — Redirects `x.com` links to mirrors (most public mirrors are down, though the pattern remains reusable).
- `mikf/gallery-dl`, `yt-dlp/yt-dlp` — Download X images/videos (most scenarios require login cookies).

### `x-clean.user.js`

- Hide unnecessary marketing buttons
- Quick search in the right sidebar
- Mosaic DEMO mode

```text
header[role="banner"]  (width=88 via CSS)
└─ div (first/only div inside header, width=88 via CSS)
   └─ div (top-parent, width=88 via JS; flex column; justify-content: space-between)
      ├─ div (top)
      │  ├─ div (logo)
      │  ├─ div (left-top)
      │  │  └─ nav[role="navigation"]
      │  │     ├─ a[href="/home"] ...
      │  │     ├─ a[href="/notifications"] ...
      │  │     └─ ...
      │  └─ div (left-middle)
      │     └─ a[href="/compose/post"]  (compose post button)
      └─ div (account)
         └─ div (account-inner / wrapper)
            └─ button[data-testid="SideNav_AccountSwitcher_Button"] avatar
               ├─ div (userAvatar-parent)
               │  └─ div[data-testid="UserAvatar-Container-<username>"] userAvatar
               ├─ div (extra-1, hidden on narrow widths)
               └─ div (extra-2, hidden on narrow widths)
```
