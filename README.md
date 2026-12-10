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

![agy statusline](https://github.com/user-attachments/assets/af7374c6-36c1-4390-a159-c8782f983980)

Custom status line for Antigravity CLI (`agy`) aligned with the Codex TUI status header style:

- **Codex-style left layout**: `model │ git │ 5h quota + local HH:MM reset │ weekly quota` using Nerd Font v3 icons (no block/sparkline bars).
- **Orchestrator planner + executor resolution**: Reads `orchestrator.planner` and `orchestrator.executor` from `~/.gemini/antigravity-cli/settings.json` (with official defaults fallback) so `Orchestrator (...)` expands to the active planner + executor pair.
- **Cached Git status**: Single-call `git -c core.fsmonitor=false status --porcelain=v2 --branch -z --untracked-files=normal` with a 3s temp-file cache and 1.5s timeout, showing branch, `↑ahead`, `↓behind`, `+changed`, and `?untracked`.
- **Prompt cache hit rate**: Incrementally reads `transcript.jsonl` (cached by inode/mtime/byte-offset in `/tmp/`, with `context_window.current_usage` fallback) to display cumulative and last-request cache hit rates (`Cache XX.X%/last YY.Y%`, compact `C XX.X%/YY.Y%`).
- **Clean context & session telemetry**: Displays active cycle modes (`auto` / `edits` / `plan`) and dynamic extras, context usage (`%` and token ratio, without `ctx` prefix), conversation ID prefix (`-` before the first prompt), and strictly single-line progressive width degradation based on `terminal_width` (with `COLUMNS` fallback).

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

### Other Utilities

- `myip` — Check proxy connectivity by displaying current public IP info
- `e` — Alias for `edit.exe` ([Microsoft Edit](https://github.com/microsoft/edit), TUI editor)

## Userscripts

| Tool | Description | File |
|------|-------------|------|
| **YouTube Screenshot** | Capture the current video frame timestamp to save or copy to clipboard | [youtube-screenshot.user.js](./youtube-screenshot.user.js) |
| **Bilibili 字幕拼接截图** | 首张截取完整画面，之后截取底部字幕区域并按时间顺序拼接，支持裁剪范围调整、片段定位/删除、下载与复制 | [bilibili-subtitle-stitch.user.js](./bilibili-subtitle-stitch.user.js) |
| **中英文空格排版** | 中英/数字混排的视觉留白（不改文本）；跳过输入框、代码块和可编辑区域。 | [cjk-latin-autospace.user.js](./cjk-latin-autospace.user.js) |
| **linux.do 发帖时间列** | 给 linux.do 话题列表新增发帖时间列，适配移动端和多主题 | [linux-do-post-time.user.js](./linux-do-post-time.user.js) |
| **HarmonyOS Sans SC 字体替换** | 白名单站点字体替换为 HarmonyOS Sans SC（webfont + 本地回退），菜单一键添加当前站点 | [harmonyos-sans-sc.user.js](./harmonyos-sans-sc.user.js) |
