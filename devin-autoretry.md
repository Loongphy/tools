# devin-autoretry

Devin CLI 免费模型撞 429 后，等窗口恢复再自动补一句 `continue`。

不做「到点一起发」，而是把注入当成稀缺令牌：**全局同时只发 1 条**，发完盯 12 秒日志判断
是否被接住；一遇 429 立刻封窗到下一个窗口，本窗口不再碰任何会话。

## 为什么要这样调度

本地 9 天 / 355 行 429 日志测出来的：

| 观测 | 数据 |
|---|---|
| 额度账号级共享 | 同一次撞墙里多个会话报**同一个** reset 时间 |
| 窗口是 5 分钟栅格 | reset 落在 `HH:(5k+1):00`，25/30 命中，11-12 之后 17/17 |
| 报文 `reset in N` 不可信 | 同一簇内出现过 30s / 1m / 12m / 41m / 57m / 1h |
| devin 自己只重试 3 次 | `attempt=1 max=3`，约 4 秒放弃，且 429 会中止当轮 turn |

一个窗口约够 2 个「起步请求」，撑不住 2 个并行 agent loop。所以同时发 N 条不会变快，
只会让 N-K 个连炸，并把正在跑的那个的下一轮 tool call 撞掉。窗口真实容量 K 由探针现测，
不用猜。

## 安装

```bash
cd /coding/tools
ln -sf "$PWD/devin-autoretry" ~/.local/bin/devin-autoretry        # 部署（软链，单一来源）
install -Dm644 devin-autoretry.service /etc/systemd/system/
install -Dm644 devin-autoretry.rules.example ~/.config/devin/autoretry.rules   # 可选
systemctl daemon-reload
systemctl enable --now devin-autoretry
```

要求 root（TIOCSTI 需要 `CAP_SYS_ADMIN`）、`/var/log` 可写、Python ≥ 3.10、纯标准库。

不想常驻就手动跑：`python3 ~/.local/bin/devin-autoretry`（前台，Ctrl-C 退出）。

## 用法

```bash
devin-autoretry --list      # 当前 pid / 会话 / tty / 文案
devin-autoretry --replay    # 只解析历史日志，验证正则是否还匹配
devin-autoretry --dry-run   # 全流程空跑，不写 tty
tail -f /var/log/devin-autoretry.log
```

日志长这样：

| 行 | 含义 |
|---|---|
| `🚀 注入 /dev/pts/N (...第 k 次)` | 已发出，进入探针期 |
| `✅ 探针 ... 接住了` | 拿到窗口，继续跑 |
| `🧪 探针 ... 429` | 测到窗口上限 → 封窗等下个 `HH:X1:00` |
| `⏳ 封窗至 ...` | 等待中，此期间不碰任何会话 |
| `⏹ ... 投递 N 次都没接住` | 深亏空，需人工处理 |

## 参数

| 参数 | 默认 | 说明 |
|---|---|---|
| `--max-per-window` | 3 | 每窗口最多注入几次（探针上限） |
| `--probe` | 12 | 注入后观察多久判定「接住 / 429」 |
| `--gap` | 5 | 两次注入的最小间隔 |
| `--max-attempts` | 6 | 单会话最多投递几次（每条都会留在上下文里） |
| `--grid-mod` / `--grid-offset` | 5 / 1 | 窗口栅格；服务器换了窗口就改这里 |
| `--cap-wait` | 600 | 报文说 reset 在更久之后，就先按栅格探一次 |

改参数：`systemctl edit devin-autoretry`（覆盖 `ExecStart`），或直接改 unit。

## 文案规则

`~/.config/devin/autoretry.rules`，每轮重读：

```
polite-humerus  = /goal resume
bedecked-study  = continue
*               = continue      # 兜底
```

键可以是会话名或 pid。临时改一次也可用 `--pid 1234=文案`。

## 注意

- 注入靠 TIOCSTI，只对**挂在 tty 上**的会话有效；headless / 无 pty 的会话拿不到。
- 每条 `continue` 都会在会话上下文里留一条 user 消息，所以有 `--max-attempts` 兜底。
- 会话被 `devin -r` 重开会换 pid，脚本按 `~/.local/share/devin/cli/session_locks/*.lock` 跟随。
- 改了脚本先 `--replay` 验证，再 `systemctl restart devin-autoretry`；崩了会 5 秒重启一次，看日志文件即可。
