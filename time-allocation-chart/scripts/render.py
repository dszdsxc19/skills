#!/usr/bin/env python3
"""Validate an allocation JSON and generate standalone HTML. Standard library only."""
import argparse
import json
import math
from pathlib import Path

LEVELS = {"略讲", "简讲", "常规", "重点", "精讲", "待定", "预留"}
ROLES = {"base", "context", "primary", "secondary", "reserve"}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def nonblank(value):
    return isinstance(value, str) and bool(value.strip())


def number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value) and value >= 0


def validate(data):
    require(isinstance(data, dict), "Input must be a JSON object")
    for field in ("title", "defaultPlan"):
        require(nonblank(data.get(field)), f"{field}: nonempty string required")
    sections = data.get("sections")
    require(isinstance(sections, list) and len(sections) > 0, "sections must be a nonempty array")
    ids = set()
    reserves = set()
    for s in sections:
        require(isinstance(s, dict), "section must be an object")
        require(nonblank(s.get("id")) and nonblank(s.get("label")), "section id and label required")
        require(s["id"] not in ids, f"Duplicate section: {s['id']}")
        require(isinstance(s.get("role"), str) and s["role"] in ROLES, f"Invalid role for {s['id']}")
        ids.add(s["id"])
        if s["role"] == "reserve":
            reserves.add(s["id"])
    plans = data.get("plans")
    require(isinstance(plans, list) and len(plans) > 0, "plans must be a nonempty array")
    plan_ids = set()
    for p in plans:
        require(isinstance(p, dict) and nonblank(p.get("id")) and nonblank(p.get("label")), "plan id and label required")
        require(p["id"] not in plan_ids, f"Duplicate plan: {p['id']}")
        plan_ids.add(p["id"])
        mode = p.get("mode", "quantitative")
        require(mode in ("quantitative", "qualitative"), f"Plan {p['id']}: invalid mode")
        if mode == "qualitative":
            require("values" not in p and "total" not in p, f"Plan {p['id']}: qualitative plans cannot have numeric values or totals")
            levels = p.get("levels")
            require(isinstance(levels, dict) and set(levels) == ids, f"Plan {p['id']}: levels must exactly match section IDs")
            for sid, level in levels.items():
                require(isinstance(level, str) and level in LEVELS, f"Plan {p['id']}: invalid level for {sid}")
                require((sid in reserves and level == "预留") or (sid not in reserves and level != "预留"), f"Plan {p['id']}: reserve sections must use 预留; other sections cannot")
            continue
        require(nonblank(data.get("unit")), "unit required for quantitative plans")
        require("levels" not in p, f"Plan {p['id']}: quantitative plans cannot have levels")
        v = p.get("values")
        require(isinstance(v, dict) and set(v) == ids, f"Plan {p['id']}: values must exactly match section IDs")
        require(all(number(x) for x in v.values()), f"Plan {p['id']}: values must be finite nonnegative numbers")
        total = math.fsum(v.values())
        require(math.isfinite(total) and total > 0, f"Plan {p['id']}: positive finite total required")
        if "total" in p:
            require(number(p["total"]) and math.isclose(total, p["total"], rel_tol=1e-10, abs_tol=1e-10), f"Plan {p['id']}: total {p['total']} does not match sum {total}")
    require(data["defaultPlan"] in plan_ids, "Unknown defaultPlan")
    focus = data.get("focusIds", [])
    require(isinstance(focus, list) and all(nonblank(x) for x in focus), "focusIds must be an array of strings")
    require(len(set(focus)) == len(focus) and set(focus) <= ids - reserves, "focusIds must be unique known non-reserve section IDs")
    if focus:
        require(nonblank(data.get("focusLabel")), "focusLabel required when focusIds is nonempty")
    for field in ("focusLabel", "mainLabel", "reserveLabel"):
        if field in data:
            require(nonblank(data[field]), f"{field}: nonempty string required")
    if "showCumulative" in data:
        require(isinstance(data["showCumulative"], bool), "showCumulative must be boolean")


def render(data, destination):
    validate(data)
    template = (Path(__file__).resolve().parent.parent / "assets" / "template.html").read_text(encoding="utf-8")
    payload = json.dumps(data, ensure_ascii=False, allow_nan=False).replace("&", "\\u0026").replace("<", "\\u003c").replace(">", "\\u003e").replace("\u2028", "\\u2028").replace("\u2029", "\\u2029")
    require(template.count("__ALLOCATION_DATA__") == 1, "Template marker missing or duplicated")
    output = Path(destination)
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(template.replace("__ALLOCATION_DATA__", payload), encoding="utf-8")
    return output


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("data", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    try:
        result = render(json.loads(args.data.read_text(encoding="utf-8")), args.output)
    except (ValueError, OSError, OverflowError) as exc:
        parser.exit(2, f"Error: {exc}\n")
    print(result)
