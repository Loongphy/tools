# Developer Tools

A personal collection of daily developer scripts, CLI configurations, Fish shell utilities, and browser userscripts.

## Terminal & Editor Configs

**Files**: [windows-terminal.json](./windows-terminal.json) | [starship.toml](./starship.toml) | [zed-settings.json](./zed-settings.json)

- **windows-terminal.json** — Windows Terminal configuration including color schemes, keybindings, font settings, and profile defaults.
- **starship.toml** — Cross-shell Starship prompt configuration compatible with Fish, Bash, Zsh, and more.
- **zed-settings.json** — Zed editor settings.

### Terminal Font Stack

Configured in [windows-terminal.json](./windows-terminal.json) under `profiles.defaults`:

```json
"font": {
    "face": "Berkeley Mono, CaskaydiaCove Nerd Font, LXGW WenKai Mono",
    "weight": "medium"
}
```

- **`Berkeley Mono`** — Primary monospace font for Latin/ASCII characters, numbers, punctuation, and clean terminal/code alignment.
- **`CaskaydiaCove Nerd Font`** — Nerd Font v3 icon and symbol fallback, rendering Git branch/status icons, Antigravity CLI status line glyphs, Starship prompt symbols, and powerline separators.
- **`LXGW WenKai Mono`** — Monospace CJK fallback font so Chinese characters stay crisp, readable, and properly aligned alongside Latin text.
- **`"weight": "medium"`** — Sets a medium stroke weight for clearer legibility on HiDPI and LCD displays.

## Antigravity CLI Status Line

**Files**: [statusline.py](./antigravity-cli/statusline.py) | [statusline.sh](./antigravity-cli/statusline.sh) | [settings.example.json](./antigravity-cli/settings.example.json)

Custom status line for Antigravity CLI (`agy`) aligned with the Codex TUI status header style:

- **Codex-style left layout**: `model │ git │ 5h quota + local HH:MM reset │ weekly quota` using Nerd Font v3 icons (no block/sparkline bars).
- **Orchestrator planner + executor resolution**: Reads `orchestrator.planner` and `orchestrator.executor` from `~/.gemini/antigravity-cli/settings.json` (with official defaults fallback) so `Orchestrator (...)` expands to the active planner + executor pair.
- **Cached Git status**: Single-call `git -c core.fsmonitor=false status --porcelain=v2 --branch -z --untracked-files=normal` with a 3s temp-file cache and 1.5s timeout, showing branch, `↑ahead`, `↓behind`, `+changed`, and `?untracked`.
- **Clean context & session telemetry**: Displays context usage (`%` and token ratio, without `ctx` prefix), estimated USD cost, active modes/extras, conversation ID prefix (`-` before the first prompt), and responsive 1-line / 2-line fallback based on `terminal_width`.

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
| **linux.do Post Time Column** | Add a post creation timestamp column to the linux.do topic list with mobile and multi-theme support | [linux-do-post-time.user.js](./linux-do-post-time.user.js) |
| **HarmonyOS Sans SC Font** | Replace fonts on whitelisted sites with HarmonyOS Sans SC (webfont + local fallback), with one-click menu toggle for the current site | [harmonyos-sans-sc.user.js](./harmonyos-sans-sc.user.js) |
