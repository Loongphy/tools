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


EFFORT_DISPLAY_MAP = {
    "low": "Low",
    "medium": "Medium",
    "high": "High",
    "xhigh": "XHigh",
    "max": "Max",
}

EFFORT_SHORT_RULES = (
    (re.compile(r"\s*\(xhigh\)", re.IGNORECASE), "(XH)"),
    (re.compile(r"\s*\(high\)", re.IGNORECASE), "(H)"),
    (re.compile(r"\s*\(medium\)", re.IGNORECASE), "(M)"),
    (re.compile(r"\s*\(low\)", re.IGNORECASE), "(L)"),
    (re.compile(r"\s*\(max\)", re.IGNORECASE), "(Max)"),
)


def format_effort_label(effort: str) -> str:
    """Normalize reasoning effort label casing (e.g., xhigh -> XHigh)."""
    key = effort.strip().lower()
    return EFFORT_DISPLAY_MAP.get(key, effort.strip().capitalize())


def strip_model_brand(name: str) -> str:
    """Strip redundant vendor/family prefixes while keeping full effort labels."""
    return name.replace("Gemini 4 ", "").replace("Claude ", "").strip()


def shorten_single_model(name: str) -> str:
    """Shorten a model label cleanly for compact status bar layouts."""
    out = strip_model_brand(name)
    for pat, dst in EFFORT_SHORT_RULES:
        out = pat.sub(dst, out)
    return out


def resolve_model_display(model_obj: dict) -> tuple[str, str, str, str]:
    """Return (full_label, mid_label, compact_label, quota_hint_model)."""
    raw_model = str(model_obj.get("display_name") or model_obj.get("id") or "").strip()
    model_id = str(model_obj.get("id") or "").strip()
    effort = str(model_obj.get("effort") or "").strip()

    if not raw_model:
        return "", "", "", ""

    if "orchestrator" not in raw_model.lower() and "orchestrator" not in model_id.lower():
        eff_sfx = (
            f" ({format_effort_label(effort)})"
            if effort and effort.lower() not in raw_model.lower()
            else ""
        )
        full_label = f"{raw_model}{eff_sfx}"
        return (
            full_label,
            strip_model_brand(full_label),
            shorten_single_model(full_label),
            full_label,
        )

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
        mid_label = strip_model_brand(planner)
        compact_label = shorten_single_model(planner)
    else:
        if planner.startswith("Gemini 4 ") and executor.startswith("Gemini 4 "):
            full_label = f"{planner} + {executor[len('Gemini 4 '):]}"
        else:
            full_label = f"{planner} + {executor}"
        mid_label = f"{strip_model_brand(planner)} + {strip_model_brand(executor)}"
        compact_label = f"{shorten_single_model(planner)}+{shorten_single_model(executor)}"

    return full_label, mid_label, compact_label, planner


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


def resolve_transcript_path(d: dict) -> str:
    """Resolve transcript.jsonl path from payload or conversation_id."""
    tp = str(d.get("transcript_path") or "").strip()
    if tp and os.path.isfile(tp):
        return tp
    cid = str(d.get("conversation_id") or d.get("session_id") or "").strip()
    if not cid:
        return ""
    candidate = os.path.expanduser(
        f"~/.gemini/antigravity-cli/brain/{cid}/.system_generated/logs/transcript.jsonl"
    )
    return candidate if os.path.isfile(candidate) else ""


def collect_cache_stats(d: dict) -> tuple[float, float | None] | None:
    """Return (cumulative_pct, last_pct) from transcript.jsonl with incremental byte-offset cache."""
    total_in = 0
    total_cr = 0
    last_in: int | None = None
    last_cr: int | None = None

    path = resolve_transcript_path(d)
    if path:
        try:
            real_path = os.path.realpath(path)
            st = os.stat(real_path)
            uid = os.getuid() if hasattr(os, "getuid") else 0
            digest = hashlib.sha1(real_path.encode("utf-8", "replace")).hexdigest()[:12]
            cache_path = os.path.join(
                tempfile.gettempdir(), f"agy-statusline-cache-{uid}-{digest}.json"
            )

            offset = 0
            need_scan = True
            try:
                with open(cache_path, "r", encoding="utf-8") as f:
                    cached = json.load(f)
                if isinstance(cached, dict) and cached.get("ino") == st.st_ino:
                    c_off = int(cached.get("offset", 0))
                    if c_off == st.st_size and cached.get("mtime_ns") == st.st_mtime_ns:
                        total_in = int(cached.get("total_in", 0))
                        total_cr = int(cached.get("total_cr", 0))
                        last_in = cached.get("last_in")
                        last_cr = cached.get("last_cr")
                        need_scan = False
                    elif 0 < c_off <= st.st_size:
                        offset = c_off
                        total_in = int(cached.get("total_in", 0))
                        total_cr = int(cached.get("total_cr", 0))
                        last_in = cached.get("last_in")
                        last_cr = cached.get("last_cr")
            except Exception:
                pass

            if need_scan and offset < st.st_size:
                with open(real_path, "rb") as f:
                    f.seek(offset)
                    chunk = f.read()
                nl = chunk.rfind(b"\n")
                if nl >= 0:
                    complete = chunk[: nl + 1]
                    new_offset = offset + nl + 1
                    for raw_line in complete.splitlines():
                        if (
                            b"input_tokens" not in raw_line
                            and b"cache_read_tokens" not in raw_line
                        ):
                            continue
                        try:
                            obj = json.loads(raw_line.decode("utf-8", "replace"))
                        except ValueError:
                            continue
                        if not isinstance(obj, dict):
                            continue
                        inp = int(obj.get("input_tokens") or 0)
                        cr = int(obj.get("cache_read_tokens") or 0)
                        if inp > 0 or cr > 0:
                            total_in += inp
                            total_cr += cr
                            last_in = inp
                            last_cr = cr

                    try:
                        fd, tmp_path = tempfile.mkstemp(
                            prefix=f"agy-cache-{uid}-",
                            suffix=".tmp",
                            dir=tempfile.gettempdir(),
                        )
                        try:
                            with os.fdopen(fd, "w", encoding="utf-8") as f:
                                json.dump(
                                    {
                                        "ino": st.st_ino,
                                        "offset": new_offset,
                                        "mtime_ns": st.st_mtime_ns,
                                        "total_in": total_in,
                                        "total_cr": total_cr,
                                        "last_in": last_in,
                                        "last_cr": last_cr,
                                    },
                                    f,
                                )
                            os.replace(tmp_path, cache_path)
                        except Exception:
                            try:
                                os.unlink(tmp_path)
                            except Exception:
                                pass
                    except Exception:
                        pass
        except Exception:
            pass

    if total_in + total_cr == 0:
        cw = d.get("context_window") if isinstance(d.get("context_window"), dict) else {}
        cu = cw.get("current_usage") if isinstance(cw.get("current_usage"), dict) else {}
        inp = int(cu.get("input_tokens") or 0)
        cr = int(cu.get("cache_read_input_tokens") or 0)
        if inp > 0 or cr > 0:
            total_in = last_in = inp
            total_cr = last_cr = cr

    if total_in + total_cr <= 0:
        return None

    cum_pct = total_cr / (total_cr + total_in) * 100.0
    last_pct = (
        (last_cr / (last_cr + last_in) * 100.0)
        if (last_in is not None and last_cr is not None and (last_cr + last_in) > 0)
        else None
    )
    return cum_pct, last_pct


def build_right_parts(d: dict) -> dict[str, str]:
    """Build formatted telemetry pieces for progressive single-line layouts."""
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

    head_str = " ".join(t for t in (mode_tok, vim_mode) if t)

    # Cache hit rate (cumulative / last request, matching pi status header)
    cache_stats = collect_cache_stats(d)
    if cache_stats is not None:
        cum_pct, last_pct = cache_stats
        cum_str = f"{cum_pct:.1f}"
        last_str = f"{last_pct:.1f}" if last_pct is not None else "—"
        cache_full = f"{GRAY}Cache {cum_str}%/last {last_str}%{R}"
        cache_cmp = f"{GRAY}C {cum_str}%/{last_str}%{R}"
    else:
        cache_full = ""
        cache_cmp = ""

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

    right_full_items = [x for x in (head_str, cache_full, ctx_full, extras_str, sid_str) if x]
    right_mid_items = [x for x in (head_str, cache_cmp, ctx_cmp, sid_str) if x]
    right_no_sid_items = [x for x in (head_str, cache_cmp, ctx_cmp) if x]
    right_no_mode_items = [x for x in (cache_cmp, ctx_cmp) if x]

    return {
        "right_full": SEP.join(right_full_items),
        "right_mid": SEP.join(right_mid_items),
        "right_no_sid": SEP.join(right_no_sid_items),
        "right_no_mode": SEP.join(right_no_mode_items),
        "right_ctx_only": ctx_cmp,
    }


def resolve_usable_width(d: dict) -> int:
    """Resolve safe usable width from payload terminal_width or COLUMNS env var."""
    raw_cols = d.get("terminal_width")
    cols = int(raw_cols) if isinstance(raw_cols, (int, float)) and raw_cols > 0 else 0
    if cols <= 0:
        env_cols = os.environ.get("COLUMNS", "").strip()
        if env_cols.isdigit() and int(env_cols) > 0:
            cols = int(env_cols)
    if cols <= 0:
        cols = 100
    if cols <= 8:
        return max(1, cols)
    return max(1, cols - 4)


def render(d: dict) -> list[str]:
    """Render a single status line adapted progressively to terminal_width."""
    model_obj = d.get("model") if isinstance(d.get("model"), dict) else {}
    full_label, mid_label, cmp_label, quota_hint_model = resolve_model_display(model_obj)
    model_full = f"{CYAN}{ICO_MODEL} {full_label}{R}" if full_label else ""
    model_mid = f"{CYAN}{ICO_MODEL} {mid_label}{R}" if mid_label else ""
    model_cmp = f"{CYAN}{ICO_MODEL} {cmp_label}{R}" if cmp_label else ""

    git_str = format_git_segment(collect_git_status(d))
    seg_5h, seg_wk = build_quota_segments(d, quota_hint_model)

    left_full = SEP.join(x for x in (model_full, git_str, seg_5h, seg_wk) if x)
    left_mid = SEP.join(x for x in (model_mid, git_str, seg_5h, seg_wk) if x)
    left_cmp = SEP.join(x for x in (model_cmp, git_str, seg_5h, seg_wk) if x)
    left_no_model = SEP.join(x for x in (git_str, seg_5h, seg_wk) if x)
    left_quota_only = SEP.join(x for x in (seg_5h, seg_wk) if x)
    rp = build_right_parts(d)
    usable = resolve_usable_width(d)

    candidates = [
        (left_full, rp["right_full"]),           # 1. Full model + full right (Cache X%/last Y% + token ratio + sid)
        (left_full, rp["right_mid"]),            # 2. Full model + compact cache (C X%/Y%) + mode + sid
        (left_mid, rp["right_mid"]),             # 3. Strip brand prefix + compact cache + mode + sid
        (left_mid, rp["right_no_sid"]),          # 4. Drop sid (keep mid model + mode + compact cache)
        (left_cmp, rp["right_no_sid"]),          # 5. Abbreviate model (keep mode + compact cache)
        (left_cmp, rp["right_no_mode"]),         # 6. Drop mode (keep cmp model + compact cache)
        (left_cmp, rp["right_ctx_only"]),        # 7. Drop cache (keep cmp model + git + quota + ctx)
        (left_no_model, rp["right_ctx_only"]),   # 8. Drop model (keep git + 5h/wk + ctx)
        (left_quota_only, rp["right_ctx_only"]), # 9. Drop git (keep 5h/wk + ctx)
        (seg_5h, rp["right_ctx_only"]),          # 10. Keep 5h + ctx
    ]

    for left, right in candidates:
        if not left and not right:
            continue
        gap = 2 if (left and right) else 0
        if vis_len(left) + vis_len(right) + gap <= usable:
            return [align_lr(left, right, usable)]

    # 10. Extreme narrow fallback: safe single-line truncation
    fallback = seg_5h or rp["right_ctx_only"] or model_cmp
    return [truncate_ansi(fallback, usable)]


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
