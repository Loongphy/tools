#!/usr/bin/env python3
"""Antigravity CLI custom status line aligned with Codex status header style."""

from datetime import datetime, timedelta, timezone
import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile
import time
import unicodedata

# ─── ANSI 16-Color Palette ───────────────────────────────────────────────────
R = "\033[0m"
B = "\033[1m"
D = "\033[2m"

GRAY = "\033[90m"
RED = "\033[91m"
GREEN = "\033[92m"
YELLOW = "\033[93m"
BLUE = "\033[94m"
MAGENTA = "\033[95m"
CYAN = "\033[96m"
WHITE = "\033[97m"

SOFT_CYAN = "\033[36m"
SEP = f" {D}│{R} "

# ─── Nerd Font v3 Icons ──────────────────────────────────────────────────────
ICO_MODEL = "\uee9c"    # nf-fa-microchip / codex model icon
ICO_GIT = "\uf418"      # nf-oct-git_branch
ICO_5H = "\uf464"       # nf-oct-clock / codex rate-limit icon
ICO_WEEK = "\uf455"     # nf-oct-calendar
ICO_CTX = "\uf0e4"      # nf-fa-tachometer
ICO_HASH = "\uf292"     # nf-fa-hashtag
ICO_SHIELD = "\uf49c"   # nf-oct-shield
ICO_FILE = "\uf481"     # nf-oct-file
ICO_USERS = "\uf0c0"    # nf-fa-users
ICO_COGS = "\uf085"     # nf-fa-cogs
ICO_PLAN = "\uf400"     # nf-oct-light_bulb
ICO_EDITS = "\uf448"    # nf-oct-pencil
ICO_AUTO = "\uf427"     # nf-oct-rocket
ICO_GEAR = "\uf423"     # nf-oct-gear
ICO_WARN = "\uf071"     # nf-fa-warning

ANSI_RE = re.compile(r"\x1b\[[0-9;]*[A-Za-z]")
SETTINGS_PATH = os.path.expanduser("~/.gemini/antigravity-cli/settings.json")
GIT_CACHE_TTL = 3.0
GIT_TIMEOUT = 1.5


def char_width(ch: str) -> int:
    """Return terminal display width of a single Unicode character."""
    if unicodedata.combining(ch):
        return 0
    return 2 if unicodedata.east_asian_width(ch) in ("W", "F") else 1


def vis_len(text: str) -> int:
    """Return visible display width of text after stripping ANSI escapes."""
    plain = ANSI_RE.sub("", text)
    return sum(char_width(ch) for ch in plain)


def truncate_ansi(text: str, max_width: int) -> str:
    """Truncate ANSI-styled text to max_width visible columns safely."""
    if max_width <= 0:
        return ""
    if vis_len(text) <= max_width:
        return text

    target = max(0, max_width - 1)
    out = []
    width = 0
    i = 0
    n = len(text)
    has_ansi = False

    while i < n:
        if text[i] == "\x1b":
            m = ANSI_RE.match(text, i)
            if m:
                out.append(m.group(0))
                has_ansi = True
                i = m.end()
                continue
        ch = text[i]
        cw = char_width(ch)
        if width + cw > target:
            break
        out.append(ch)
        width += cw
        i += 1

    ellipsis = "…" if max_width >= 1 else ""
    if has_ansi:
        return "".join(out) + R + GRAY + ellipsis + R
    return "".join(out) + ellipsis


def align_lr(left: str, right: str, width: int, min_gap: int = 2) -> str:
    """Join left and right segments with padding to span width."""
    if not right:
        return truncate_ansi(left, width)
    if not left:
        return truncate_ansi(right, width)
    lw = vis_len(left)
    rw = vis_len(right)
    gap = width - lw - rw
    if gap >= min_gap:
        return f"{left}{' ' * gap}{right}"
    return truncate_ansi(f"{left}  {right}", width)


def fmt_tokens(count: float) -> str:
    """Format token count concisely (e.g., 0, 12k, 480k, 1M)."""
    n = max(0, int(round(count)))
    if n == 0:
        return "0"
    if n >= 1_000_000:
        val = n / 1_000_000
        return f"{val:.0f}M" if abs(val - round(val)) < 0.05 else f"{val:.1f}M"
    if n >= 1_000:
        val = n / 1_000
        return f"{val:.0f}k" if val >= 10 or abs(val - round(val)) < 0.05 else f"{val:.1f}k"
    return str(n)


def format_reset_hhmm(entry: dict) -> str:
    """Format quota reset timestamp into local HH:MM (matching Codex status header)."""
    rt = entry.get("reset_time")
    if isinstance(rt, str) and rt:
        try:
            ts = rt[:-1] + "+00:00" if rt.endswith("Z") else rt
            dt = datetime.fromisoformat(ts)
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=timezone.utc)
            if (dt - datetime.now(timezone.utc)).total_seconds() > 0:
                return dt.astimezone().strftime("%H:%M")
        except ValueError:
            pass

    sec = entry.get("reset_in_seconds")
    if isinstance(sec, (int, float)) and sec > 0:
        return (datetime.now().astimezone() + timedelta(seconds=float(sec))).strftime("%H:%M")
    return ""


def load_orchestrator_settings() -> tuple[str, dict]:
    """Read saved model and orchestrator planner/executor config from settings.json."""
    try:
        with open(SETTINGS_PATH, "r", encoding="utf-8") as f:
            data = json.load(f)
        if not isinstance(data, dict):
            return "", {}
        saved_model = str(data.get("model") or "").strip()
        orch = data.get("orchestrator")
        return saved_model, (orch if isinstance(orch, dict) else {})
    except Exception:
        return "", {}


def shorten_single_model(name: str) -> str:
    """Shorten a model label cleanly for compact status bar layouts."""
    out = name.replace("Gemini 4 ", "").replace("Claude ", "").strip()
    for src, dst in (
        (" (XHigh)", "(XH)"),
        ("(XHigh)", "(XH)"),
        (" (High)", "(H)"),
        ("(High)", "(H)"),
        (" (Medium)", "(M)"),
        ("(Medium)", "(M)"),
        (" (Low)", "(L)"),
        ("(Low)", "(L)"),
        (" (Max)", "(Max)"),
        ("(Max)", "(Max)"),
    ):
        out = out.replace(src, dst)
    return out


def resolve_model_display(model_obj: dict) -> tuple[str, str, str]:
    """Return (full_label, compact_label, quota_hint_model) for single or Orchestrator models."""
    raw_model = str(model_obj.get("display_name") or model_obj.get("id") or "").strip()
    model_id = str(model_obj.get("id") or "").strip()
    effort = str(model_obj.get("effort") or "").strip()

    if not raw_model:
        return "", "", ""

    if "orchestrator" not in raw_model.lower() and "orchestrator" not in model_id.lower():
        eff_sfx = (
            f" ({effort.capitalize()})"
            if effort and effort.lower() not in raw_model.lower()
            else ""
        )
        full_label = f"{raw_model}{eff_sfx}"
        return full_label, shorten_single_model(full_label), full_label

    saved_model, orch = load_orchestrator_settings()
    m = re.search(r"\(([^)]+)\)", raw_model)
    variant = m.group(1).strip() if m else ""

    payload_planner = str(model_obj.get("planner") or "").strip()
    cfg_planner = str(orch.get("planner") or "").strip()
    if payload_planner:
        planner = payload_planner
    elif cfg_planner and (
        not variant or variant.lower() in cfg_planner.lower() or saved_model == raw_model
    ):
        planner = cfg_planner
    elif variant:
        planner = f"Gemini 4 {variant} (High)"
    else:
        planner = "Gemini 4 Neon (High)"

    payload_executor = str(model_obj.get("executor") or "").strip()
    cfg_executor = str(orch.get("executor") or "").strip()
    executor = payload_executor or cfg_executor or "Gemini 4 Hydrogen (High)"

    if planner == executor:
        full_label = planner
        compact_label = shorten_single_model(planner)
    else:
        if planner.startswith("Gemini 4 ") and executor.startswith("Gemini 4 "):
            full_label = f"{planner} + {executor[len('Gemini 4 '):]}"
        else:
            full_label = f"{planner} + {executor}"
        compact_label = f"{shorten_single_model(planner)}+{shorten_single_model(executor)}"

    return full_label, compact_label, planner


def find_git_root(cwd: str) -> bool:
    """Return True if cwd is inside a git repository/worktree without spawning git."""
    cur = os.path.abspath(cwd)
    while True:
        if os.path.exists(os.path.join(cur, ".git")):
            return True
        parent = os.path.dirname(cur)
        if parent == cur:
            return False
        cur = parent


def parse_git_porcelain(stdout: bytes) -> dict | None:
    """Parse `git status --porcelain=v2 --branch -z` output into branch/counts."""
    branch = ""
    oid = ""
    ahead = 0
    behind = 0
    changed = 0
    untracked = 0

    tokens = stdout.split(b"\x00")
    i = 0
    n = len(tokens)
    while i < n:
        tok_bytes = tokens[i]
        if not tok_bytes:
            i += 1
            continue
        tok = tok_bytes.decode("utf-8", "replace")
        if tok.startswith("# branch.head "):
            branch = tok[len("# branch.head "):].strip()
            i += 1
        elif tok.startswith("# branch.oid "):
            oid = tok[len("# branch.oid "):].strip()
            i += 1
        elif tok.startswith("# branch.ab "):
            parts = tok[len("# branch.ab "):].split()
            for part in parts:
                if part.startswith("+"):
                    try:
                        ahead = int(part[1:])
                    except ValueError:
                        pass
                elif part.startswith("-"):
                    try:
                        behind = int(part[1:])
                    except ValueError:
                        pass
            i += 1
        elif tok.startswith("# "):
            i += 1
        elif tok.startswith("1 ") or tok.startswith("u "):
            changed += 1
            i += 1
        elif tok.startswith("2 "):
            changed += 1
            i += 2  # Skip extra NUL-terminated origPath token
        elif tok.startswith("? "):
            untracked += 1
            i += 1
        else:
            i += 1

    if branch == "(detached)":
        branch = f"detached@{oid[:7]}" if oid and oid != "(initial)" else "detached"
    if not branch:
        return None
    return {
        "branch": branch,
        "ahead": ahead,
        "behind": behind,
        "changed": changed,
        "untracked": untracked,
    }


def collect_git_status(d: dict) -> dict | None:
    """Collect git branch, ahead/behind, changed, and untracked counts with short TTL cache."""
    vcs = d.get("vcs")
    if isinstance(vcs, dict):
        vcs_type = str(vcs.get("type") or "").strip().lower()
        if vcs_type and vcs_type != "git":
            return None

    ws = d.get("workspace") if isinstance(d.get("workspace"), dict) else {}
    cwd = str(ws.get("current_dir") or "").strip() or str(d.get("cwd") or "").strip()
    if not cwd or not os.path.isdir(cwd):
        return None

    real_cwd = os.path.realpath(cwd)
    if not find_git_root(real_cwd):
        return None

    uid = os.getuid() if hasattr(os, "getuid") else 0
    digest = hashlib.sha1(real_cwd.encode("utf-8", "replace")).hexdigest()[:12]
    cache_path = os.path.join(tempfile.gettempdir(), f"agy-statusline-git-{uid}-{digest}.json")

    now = time.time()
    try:
        with open(cache_path, "r", encoding="utf-8") as f:
            cached = json.load(f)
        if isinstance(cached, dict) and now - float(cached.get("ts", 0)) <= GIT_CACHE_TTL:
            data = cached.get("data")
            return data if isinstance(data, dict) else None
    except Exception:
        pass

    try:
        proc = subprocess.run(
            [
                "git",
                "-c",
                "core.fsmonitor=false",
                "status",
                "--porcelain=v2",
                "--branch",
                "-z",
                "--untracked-files=normal",
            ],
            cwd=real_cwd,
            stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            timeout=GIT_TIMEOUT,
            check=False,
        )
        info = parse_git_porcelain(proc.stdout) if proc.returncode == 0 else None
    except Exception:
        info = None

    try:
        fd, tmp_path = tempfile.mkstemp(
            prefix=f"agy-git-{uid}-", suffix=".tmp", dir=tempfile.gettempdir()
        )
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as f:
                json.dump({"ts": now, "data": info}, f)
            os.replace(tmp_path, cache_path)
        except Exception:
            try:
                os.unlink(tmp_path)
            except Exception:
                pass
    except Exception:
        pass

    return info


def format_git_segment(info: dict | None) -> str:
    """Format git status segment matching Codex status header colors."""
    if not info or not info.get("branch"):
        return ""
    parts = [f"{BLUE}{ICO_GIT} {info['branch']}{R}"]
    if info.get("ahead", 0) > 0:
        parts.append(f"{GREEN}↑{info['ahead']}{R}")
    if info.get("behind", 0) > 0:
        parts.append(f"{RED}↓{info['behind']}{R}")
    if info.get("changed", 0) > 0:
        parts.append(f"{YELLOW}+{info['changed']}{R}")
    if info.get("untracked", 0) > 0:
        parts.append(f"{RED}?{info['untracked']}{R}")
    return " ".join(parts)


def quota_pct_color(pct: float) -> str:
    """Pick ANSI color for remaining quota percentage."""
    if pct <= 15:
        return f"{RED}{B}"
    if pct <= 40:
        return YELLOW
    return CYAN


def detect_active_group(model_name: str) -> str:
    """Determine which quota group the active model belongs to."""
    low = model_name.lower()
    if any(tok in low for tok in ("claude", "gpt", "opus", "sonnet", "o1", "o3", "o4")):
        return "3p"
    return "gemini"


def classify_quota_key(key: str) -> tuple[str, str]:
    """Classify a quota bucket key into (group_id, window_label)."""
    low = key.lower()
    if any(tok in low for tok in ("gemini", "google")):
        group = "gemini"
    elif any(tok in low for tok in ("3p", "claude", "gpt", "openai", "anthropic")):
        group = "3p"
    else:
        group = low.split("-")[0][:6] or "quota"

    if "5h" in low or "hour" in low:
        window = "5h"
    elif "week" in low or "7d" in low:
        window = "wk"
    else:
        parts = low.split("-")
        window = parts[-1][:4] if len(parts) > 1 else ""
    return group, window


def build_quota_segments(d: dict, quota_hint_model: str) -> tuple[str, str]:
    """Build independent 5h (+ HH:MM reset) and weekly quota segments."""
    raw_quota = d.get("quota") or {}
    if not isinstance(raw_quota, dict) or not raw_quota:
        return "", ""

    grouped: dict[str, dict[str, tuple[float, str]]] = {}
    for key, val in raw_quota.items():
        if not isinstance(val, dict) or val.get("disabled"):
            continue
        if isinstance(val.get("remaining_fraction"), (int, float)):
            pct = max(0.0, min(100.0, float(val["remaining_fraction"]) * 100.0))
        elif isinstance(val.get("remaining_amount"), (int, float)):
            pct = max(0.0, min(100.0, float(val["remaining_amount"])))
        else:
            continue
        group, window = classify_quota_key(str(key))
        hhmm = format_reset_hhmm(val) if window == "5h" else ""
        grouped.setdefault(group, {})[window] = (pct, hhmm)

    if not grouped:
        return "", ""

    active_group = detect_active_group(quota_hint_model)
    if active_group not in grouped:
        active_group = "gemini" if "gemini" in grouped else next(iter(grouped))

    windows = grouped[active_group]
    seg_5h = ""
    seg_wk = ""

    if "5h" in windows:
        pct, hhmm = windows["5h"]
        val_str = f"{pct:.0f}% {hhmm}" if hhmm else f"{pct:.0f}%"
        seg_5h = f"{quota_pct_color(pct)}{ICO_5H} {val_str}{R}"

    if "wk" in windows:
        pct, _ = windows["wk"]
        seg_wk = f"{quota_pct_color(pct)}{ICO_WEEK} {pct:.0f}%{R}"

    return seg_5h, seg_wk


def build_right_parts(d: dict) -> dict[str, str]:
    """Build formatted telemetry pieces for the right side and two-line fallback."""
    state = str(d.get("agent_state") or "idle").lower()
    state_tok = ""
    if state in ("working", "tool_use", "authenticating", "initializing"):
        state_tok = f"{CYAN}{ICO_GEAR}{R}"
    elif state == "reviewing":
        state_tok = f"{YELLOW}{ICO_PLAN}{R}"
    elif state == "error":
        state_tok = f"{RED}{ICO_WARN}{R}"

    cycle = str(d.get("cycle_mode") or "").lower()
    mode_tok = ""
    if cycle == "plan":
        mode_tok = f"{BLUE}{ICO_PLAN} plan{R}"
    elif cycle == "accept-edits":
        mode_tok = f"{YELLOW}{ICO_EDITS} edits{R}"
    elif cycle == "auto":
        mode_tok = f"{GREEN}{ICO_AUTO} auto{R}"

    vim_mode = ""
    vim_obj = d.get("vim")
    if isinstance(vim_obj, dict) and vim_obj.get("mode"):
        vim_mode = f"{GRAY}[{vim_obj['mode']}]{R}"

    head_str = " ".join(t for t in (state_tok, mode_tok, vim_mode) if t)

    # Context window (no `ctx` text prefix, no block bar)
    cw = d.get("context_window") if isinstance(d.get("context_window"), dict) else {}
    used_pct = cw.get("used_percentage")
    cw_size = cw.get("context_window_size") or 0
    if isinstance(used_pct, (int, float)):
        pct_val = max(0.0, min(100.0, float(used_pct)))
        if pct_val >= 80:
            ctx_col = RED
        elif pct_val >= 55:
            ctx_col = YELLOW
        elif pct_val > 0:
            ctx_col = SOFT_CYAN
        else:
            ctx_col = GRAY
        tok_ratio = ""
        if isinstance(cw_size, (int, float)) and cw_size > 0:
            used_tokens = pct_val / 100.0 * float(cw_size)
            tok_ratio = f" {GRAY}{fmt_tokens(used_tokens)}/{fmt_tokens(cw_size)}{R}"
        ctx_full = f"{ctx_col}{ICO_CTX} {pct_val:.0f}%{R}{tok_ratio}"
        ctx_cmp = f"{ctx_col}{ICO_CTX} {pct_val:.0f}%{R}"
    else:
        ctx_full = f"{GRAY}{ICO_CTX} 0%{R}"
        ctx_cmp = f"{GRAY}{ICO_CTX} 0%{R}"

    # Cost
    cost = d.get("cost") if isinstance(d.get("cost"), dict) else {}
    usd = cost.get("total_usd")
    cost_str = f"{YELLOW}${usd:.2f}{R}" if isinstance(usd, (int, float)) else ""

    # Dynamic extras
    extras: list[str] = []
    sandbox = d.get("sandbox") if isinstance(d.get("sandbox"), dict) else {}
    if sandbox.get("enabled"):
        extras.append(f"{GREEN}{ICO_SHIELD}{R}")

    artifacts = d.get("artifact_count")
    if isinstance(artifacts, int) and artifacts > 0:
        extras.append(f"{GRAY}{ICO_FILE} {artifacts}{R}")

    subagents = d.get("subagents")
    if isinstance(subagents, list):
        running = sum(
            1 for s in subagents if isinstance(s, dict) and s.get("status") == "running"
        )
        if running > 0:
            extras.append(f"{CYAN}{ICO_USERS} {running}{R}")

    tasks = d.get("task_count")
    if isinstance(tasks, int) and tasks > 0:
        extras.append(f"{YELLOW}{ICO_COGS} {tasks}{R}")

    extras_str = " ".join(extras)

    # Conversation ID
    cid = str(d.get("conversation_id") or d.get("session_id") or "").strip()
    short_id = cid[:8] if cid else "-"
    sid_str = f"{GRAY}{ICO_HASH} {short_id}{R}"
    help_cue = f"{GRAY}?{R}"

    right_full_items = [
        x for x in (head_str, ctx_full, cost_str, extras_str, sid_str) if x
    ]
    right_cmp_items = [x for x in (state_tok, ctx_cmp, cost_str, sid_str) if x]

    right_full = f"{SEP.join(right_full_items)}  {help_cue}" if right_full_items else help_cue
    right_compact = SEP.join(right_cmp_items)

    left2_full = SEP.join(x for x in (head_str, ctx_full, cost_str, extras_str) if x)
    left2_cmp = SEP.join(x for x in (state_tok, ctx_cmp, cost_str) if x)

    return {
        "right_full": right_full,
        "right_compact": right_compact,
        "left2_full": left2_full,
        "left2_cmp": left2_cmp,
        "sid_help": f"{sid_str}  {help_cue}",
        "sid_only": sid_str,
    }


def render(d: dict) -> list[str]:
    """Render 1 or 2 status lines adapted to terminal_width."""
    model_obj = d.get("model") if isinstance(d.get("model"), dict) else {}
    full_label, cmp_label, quota_hint_model = resolve_model_display(model_obj)
    model_full = f"{CYAN}{ICO_MODEL} {full_label}{R}" if full_label else ""
    model_cmp = f"{CYAN}{ICO_MODEL} {cmp_label}{R}" if cmp_label else ""

    git_str = format_git_segment(collect_git_status(d))
    seg_5h, seg_wk = build_quota_segments(d, quota_hint_model)

    left_full = SEP.join(x for x in (model_full, git_str, seg_5h, seg_wk) if x)
    left_cmp = SEP.join(x for x in (model_cmp, git_str, seg_5h, seg_wk) if x)
    rp = build_right_parts(d)

    raw_cols = d.get("terminal_width")
    cols = int(raw_cols) if isinstance(raw_cols, (int, float)) and raw_cols > 0 else 100
    usable = max(40, cols - 4)

    # 1. Wide single-line
    if vis_len(left_full) + vis_len(rp["right_full"]) + 2 <= usable:
        return [align_lr(left_full, rp["right_full"], usable)]

    # 2. Balanced single-line
    if vis_len(left_full) + vis_len(rp["right_compact"]) + 2 <= usable:
        return [align_lr(left_full, rp["right_compact"], usable)]

    # 3. Compact single-line
    if vis_len(left_cmp) + vis_len(rp["right_compact"]) + 2 <= usable:
        return [align_lr(left_cmp, rp["right_compact"], usable)]

    # 4. Two-line fallback
    mg_full = SEP.join(x for x in (model_full, git_str) if x)
    mg_cmp = SEP.join(x for x in (model_cmp, git_str) if x)
    q_str = SEP.join(x for x in (seg_5h, seg_wk) if x)

    if mg_full and vis_len(mg_full) + vis_len(q_str) + (2 if q_str else 0) <= usable:
        line1 = align_lr(mg_full, q_str, usable)
    else:
        line1 = align_lr(mg_cmp or mg_full, q_str, usable)

    if vis_len(rp["left2_full"]) + vis_len(rp["sid_help"]) + 2 <= usable:
        line2 = align_lr(rp["left2_full"], rp["sid_help"], usable)
    elif vis_len(rp["left2_cmp"]) + vis_len(rp["sid_help"]) + 2 <= usable:
        line2 = align_lr(rp["left2_cmp"], rp["sid_help"], usable)
    else:
        line2 = align_lr(rp["left2_cmp"], rp["sid_only"], usable)

    return [line1, line2]


def main() -> None:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")

    try:
        payload = json.load(sys.stdin)
        if not isinstance(payload, dict):
            raise ValueError("payload must be a JSON object")
    except Exception:
        print(f"{GRAY}{ICO_MODEL} agy{R}")
        return

    for line in render(payload):
        print(line)


if __name__ == "__main__":
    main()
