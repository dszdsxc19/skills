#!/usr/bin/env python3
"""用本机 Orca 的现有工作区安排个人任务。只通过公开 CLI 操作调度。"""

import argparse
from contextlib import contextmanager
from datetime import datetime
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import shlex
import subprocess
import sys
import time
from zoneinfo import ZoneInfo


CLI = os.getenv("ORCA_CLI_COMMAND") or ("orca-dev" if os.getenv("ORCA_DEV_REPO_ROOT") else "orca")
SELF = [sys.executable, str(Path(__file__).resolve())]
STATE = Path.home() / ".local/state/orca-scheduler"


@contextmanager
def locked():
    STATE.mkdir(mode=0o700, parents=True, exist_ok=True)
    with (STATE / "dispatch.lock").open("a") as stream:
        fcntl.flock(stream, fcntl.LOCK_EX)
        yield


def orca(*args):
    operation = " ".join(args[:2])
    result = subprocess.run([CLI, *args, "--environment", "local", "--json"],
                            capture_output=True, text=True, timeout=45)
    try:
        data = json.loads(result.stdout)
    except ValueError:
        raise RuntimeError(f"Orca {operation} 返回异常，先回读列表和任务状态再处理")
    if result.returncode or not data.get("ok"):
        code = (data.get("error") or {}).get("code", "unknown")
        raise RuntimeError(f"Orca {operation} 失败 ({code})，先回读任务状态")
    return data["result"]


def workspace():
    # 在同一个目录中启动的独立终端也能访问 Orca CLI，单靠路径无法确定会话归属。
    session_id = os.getenv("ORCA_AGENT_SESSION_ID")
    terminal = os.getenv("ORCA_TERMINAL_HANDLE")
    if not session_id and not terminal:
        raise ValueError("仅支持从 Orca 会话使用此调度入口")
    current = orca("worktree", "current")["worktree"]
    if current.get("hostId") != "local" or current.get("isArchived"):
        raise ValueError("需要本机上可用的 Orca 工作区")
    if not Path.cwd().is_relative_to(Path(current["path"]).resolve()):
        raise ValueError("当前目录与 Orca 工作区不符")
    caller = orca("status").get("caller") or {}
    active_id = (caller.get("orcaSessionId") or "").removeprefix("orca_session_id:")
    if session_id and caller.get("live") and active_id == session_id.removeprefix("orca_session_id:"):
        return current
    if terminal:
        terminals = orca("terminal", "list", "--worktree", "id:" + current["id"])["terminals"]
        if any(t["handle"] == terminal and t["worktreeId"] == current["id"] for t in terminals):
            return current
    raise ValueError("Orca 未确认当前会话归属，已停止调度")


def execution_agent(current, requested):
    agents = orca("agent", "installed", "--worktree", "id:" + current["id"])["agents"]
    if requested is not None:
        if requested not in {item["id"] for item in agents}:
            raise ValueError("指定的执行 Agent 在该工作区不可用")
        return requested
    defaults = [item["id"] for item in agents if item.get("default")]
    if len(defaults) != 1:
        raise ValueError("Orca 未提供唯一可用的默认执行 Agent，请在 Orca 设置中核实")
    return defaults[0]


def tasks():
    return orca("automations", "list")["automations"]


def show(task_id):
    return orca("automations", "show", task_id)["automation"]


def check_ssh(host):
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]*", host):
        raise ValueError("请使用已授权的 SSH 主机别名")
    result = subprocess.run(["ssh", "-oBatchMode=yes", "-oClearAllForwardings=yes",
                             "-oStrictHostKeyChecking=yes", "-oUpdateHostKeys=no",
                             "-oConnectTimeout=8", host, "true"],
                            stdin=subprocess.DEVNULL, capture_output=True, timeout=15)
    if result.returncode:
        raise RuntimeError(f"本机 SSH 只读检查失败，核对 {host} 的网络和已有授权")


def resolve_time(args, zone, now):
    if args.after:
        match = re.fullmatch(r"([1-9]\d*)([mhd])", args.after)
        if not match:
            raise ValueError("--after 使用 30m、2h 或 1d")
        elapsed = int(match[1]) * {"m": 60, "h": 3600, "d": 86400}[match[2]]
        # Orca 精度为分钟，向上取整，避免早于用户指定的间隔。
        return datetime.fromtimestamp(((now + elapsed + 59) // 60) * 60, zone)
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}([+-]\d{2}:\d{2})?", args.at):
        raise ValueError("--at 使用 YYYY-MM-DDTHH:MM，时区用 --timezone 指定")
    wall = datetime.fromisoformat(args.at)
    target = wall.replace(tzinfo=zone)
    if wall.tzinfo and wall.utcoffset() != target.utcoffset():
        raise ValueError("输入时间的偏移与指定时区不符")
    if target.utcoffset() != target.replace(fold=1).utcoffset():
        raise ValueError("该时间因夏令时跳过或重复，请改用明确的 UTC 时间")
    if target.timestamp() <= now:
        raise ValueError("该时间已经过去，请核实日期")
    return target


def in_window(epoch, grace, now):
    return epoch <= now < epoch + grace * 60


def make_plan(args, current):
    zone = ZoneInfo(args.timezone)
    if args.until and not args.cron:
        raise ValueError("条件跟进需要 --cron 指定检查频率")
    if not args.name.strip() or not args.prompt.strip() or args.grace <= 0:
        raise ValueError("需要任务名称、具体指令和正的补跑窗口")
    if args.until is not None and not args.until.strip():
        raise ValueError("请写清楚停止检查的条件")
    if args.cron:
        trigger = " ".join(args.cron.split())
        if len(trigger.split()) != 5:
            raise ValueError("使用五段 Cron 表达式")
        target = None
    else:
        target = resolve_time(args, zone, int(time.time()))
        trigger = f"{target.minute} {target.hour} {target.day} {target.month} *"

    mode = "once" if target else "until" if args.until else "repeat"
    identity = [current["id"], args.name, args.provider, args.timezone, trigger,
                target.isoformat() if target else None, args.until, args.prompt.strip(),
                args.ssh_host, args.grace]
    key = hashlib.sha256(json.dumps(identity).encode()).hexdigest()[:24]
    header = f"[orca-scheduler {mode} {key}]"
    instructions = [header, "这是已安排的本轮任务。只执行本轮，不新建调度，不扩大原授权。"]
    gate = None
    finish = shlex.join([*SELF, "finish", key])
    if target:
        epoch = str(int(target.timestamp()))
        gate = shlex.join([*SELF, "gate", key, epoch, str(args.grace)])
        claim = shlex.join([*SELF, "claim", key])
        instructions.extend([
            f"单次执行时间 {target.isoformat(timespec='minutes')}。开始前必须先在当前工作区执行以下命令。",
            claim,
            "仅当命令输出的 JSON 中 run 为 true 时继续，其他情况停止。先完成下方本轮请求，再执行以下收尾命令。无论请求成功或失败，都要停用本次任务并核对回执。",
            finish,
        ])
    elif args.until:
        instructions.extend([
            f"检查结束条件「{args.until}」。有证据已满足时，先执行下列命令停用本任务并回读状态，再报告结果。",
            finish,
            "条件未满足则结束本轮，等待下一次调度。取数失败或无法验证时说明原因，保留任务。",
        ])
    if args.ssh_host:
        instructions.append(f"通过本机已授权的 SSH 别名 {args.ssh_host} 检查。连接失败时报告核查受阻。")
    instructions.extend(["本轮请求", args.prompt.strip()])
    return {"name": args.name, "workspaceId": current["id"], "agentId": args.provider,
            "timezone": zone.key, "rrule": trigger, "missedRunGraceMinutes": args.grace,
            "prompt": "\n".join(instructions), "gate": gate, "target": target}


def verify(task, plan):
    for field in ("name", "workspaceId", "agentId", "timezone", "rrule", "prompt", "missedRunGraceMinutes"):
        if task.get(field) != plan[field]:
            raise RuntimeError(f"同名任务或回读配置有差异 ({field})，请先核对任务 {task['id']}")
    if (task.get("workspaceMode") != "existing" or task.get("executionTargetType") != "local"
            or task.get("executionTargetId") != "local"):
        raise RuntimeError("实际执行主机或工作区模式与预期不符")
    if (task.get("precheck") or {}).get("command") != plan["gate"]:
        raise RuntimeError("日期预检与预期不符")
    next_at = datetime.fromtimestamp(task["nextRunAt"] / 1000, ZoneInfo(plan["timezone"]))
    if plan["target"] and next_at.timestamp() != plan["target"].timestamp():
        raise RuntimeError(f"运行时间不符，Orca 回读为 {next_at.isoformat()}")
    return {"id": task["id"], "enabled": task["enabled"],
            "next": next_at.isoformat(timespec="minutes") if task["enabled"] else None,
            "planned": next_at.isoformat(timespec="minutes")}


def create(args):
    current = workspace()
    args.provider = execution_agent(current, args.provider)
    plan = make_plan(args, current)
    if args.ssh_host:
        check_ssh(args.ssh_host)
    info = {"name": args.name, "workspace": current["path"], "host": "local",
            "provider": args.provider, "timezone": args.timezone, "trigger": plan["rrule"],
            "at": plan["target"].isoformat(timespec="minutes") if plan["target"] else None,
            "ssh_verified": args.ssh_host, "until": args.until}
    with locked():
        existing = [t for t in tasks() if t.get("workspaceId") == current["id"] and t["name"] == args.name]
        if len(existing) > 1:
            raise RuntimeError("本工作区有多个同名任务，请按 ID 核实")
        if existing:
            return dict(info, action="existing", **verify(show(existing[0]["id"]), plan))
        if not args.apply:
            return dict(info, action="preview")

        # 先以停用状态写入并核对。回执中断时，重试按工作区和名称找到原记录。
        command = ["automations", "create", "--name", args.name, "--provider", args.provider,
                   "--workspace", "id:" + current["id"], "--timezone", args.timezone,
                   "--trigger", plan["rrule"], "--prompt", plan["prompt"], "--disabled",
                   "--missed-run-grace-minutes", str(args.grace)]
        if plan["gate"]:
            command += ["--precheck", plan["gate"]]
        task_id = orca(*command)["automation"]["id"]
        record = verify(show(task_id), plan)
        if record["enabled"]:
            raise RuntimeError(f"任务 {task_id} 初始状态异常，请立即核对")
        if args.disabled:
            return dict(info, action="staged", **record)
        if plan["target"] and plan["target"].timestamp() <= time.time():
            raise RuntimeError(f"已错过计划时间，任务 {task_id} 保持停用")
        try:
            orca("automations", "edit", task_id, "--enabled")
            record = verify(show(task_id), plan)
        except (ValueError, RuntimeError, TypeError, KeyError, OSError, subprocess.TimeoutExpired):
            orca("automations", "edit", task_id, "--disabled")
            raise
        if not record["enabled"]:
            raise RuntimeError(f"任务 {task_id} 未启用")
        return dict(info, action="created", **record)


def managed_task(key):
    wid = workspace()["id"]
    headers = {f"[orca-scheduler {m} {key}]" for m in ("once", "until")}
    matches = [t for t in tasks() if t.get("workspaceId") == wid
               and t.get("prompt", "").partition("\n")[0] in headers]
    if len(matches) != 1:
        raise RuntimeError("本工作区缺少唯一匹配的任务，停止操作")
    task = show(matches[0]["id"])
    if (task["workspaceId"] != wid or task.get("executionTargetType") != "local"
            or task["prompt"].partition("\n")[0] not in headers):
        raise RuntimeError("运行期间任务已变更")
    return task


def run_step(args):
    if not re.fullmatch("[0-9a-f]{24}", args.key):
        raise ValueError("无效的任务标识")
    claim = STATE / (args.key + ".claimed")
    if args.action == "gate":
        return {"run": in_window(args.epoch, args.grace, time.time()) and not claim.exists()}
    with locked():
        task = managed_task(args.key)
        if not task["enabled"]:
            return {"run": False, "reason": "disabled"}
        once = task["prompt"].startswith("[orca-scheduler once ")
        if args.action == "claim":
            gate = shlex.split((task.get("precheck") or {}).get("command", ""))
            if not once or len(gate) != 6 or gate[2:4] != ["gate", args.key]:
                raise RuntimeError("任务缺少单次执行校验")
            if not in_window(int(gate[4]), int(gate[5]), time.time()):
                return {"run": False, "reason": "outside_window"}
            try:
                claim.touch(mode=0o600, exist_ok=False)
            except FileExistsError:
                return {"run": False, "reason": "already_claimed"}
            return {"run": True}
        if once and not claim.exists():
            raise RuntimeError("本次任务还未领取")
        orca("automations", "edit", task["id"], "--disabled")
        if show(task["id"])["enabled"]:
            raise RuntimeError("停用未生效")
        return {"id": task["id"], "enabled": False}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="action", required=True)
    new = commands.add_parser("create", help="预览。加 --apply 才写入 Orca")
    new.add_argument("--name", required=True)
    new.add_argument("--prompt", required=True)
    new.add_argument("--timezone", required=True, help="IANA 时区")
    new.add_argument("--provider", help="仅在明确指定执行 Agent 时使用，默认遵循 Orca 的选择")
    timing = new.add_mutually_exclusive_group(required=True)
    timing.add_argument("--at", help="YYYY-MM-DDTHH:MM")
    timing.add_argument("--after", help="30m、2h、1d")
    timing.add_argument("--cron", help="五段 Cron")
    new.add_argument("--until", help="有证据可核实的终止条件")
    new.add_argument("--ssh-host", help="已授权、可从本机直连的 SSH 别名")
    new.add_argument("--grace", type=int, default=30, help="允许错过后补跑的分钟数")
    new.add_argument("--apply", action="store_true")
    new.add_argument("--disabled", action="store_true", help="仅登记并核对，保持停用")
    gate = commands.add_parser("gate")
    gate.add_argument("key")
    gate.add_argument("epoch", type=int)
    gate.add_argument("grace", type=int)
    for name in ("claim", "finish"):
        commands.add_parser(name).add_argument("key")
    args = parser.parse_args()
    try:
        result = create(args) if args.action == "create" else run_step(args)
        print(json.dumps(result, ensure_ascii=False))
        if args.action == "gate" and not result["run"]:
            return 1
    except (ValueError, KeyError, RuntimeError, OSError, TypeError, OverflowError) as exc:
        print(f"调度检查失败。{exc}", file=sys.stderr)
        return 2
    except subprocess.TimeoutExpired:
        print("命令超时，请回读 Orca 任务和运行记录后再决定是否重试", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
