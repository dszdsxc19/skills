---
name: time-allocation-chart
description: >-
  Create document-ready time, emphasis, agenda and resource allocation charts as standalone HTML. Supports quantitative allocations with exact values, qualitative emphasis when durations or ratios are unknown, and switching between qualitative and quantitative plans. Use for presentation agenda planning, speaking depth, priorities, meeting timeboxes, workload and resource budgets, 分享时间分配图、详略规划图、模糊权重、资源分配图. Not for concurrent timelines, Gantt charts, traces, or time series.
---

# Time Allocation Chart / 分配与详略可视化

Use the bundled template to create a quiet, document-ready allocation chart. The agent decides what to convey and organizes data; the template handles layout and calculation. Deliver standalone HTML by default, and PNG when requested and browser rendering is available. Do not make up measurements, percentages or ratios to satisfy a visual design.

## 1. Select the mode before creating data

| Situation | Mode | Visual grammar |
|---|---|---|
| Known durations or a requested numeric budget proposal | `quantitative` | Proportional total bar, aligned linear comparison bars, values and computed summary |
| Only relative importance, speaking depth, or coarse priority is known | `qualitative` | Equal-width sequence markers (if ordered), five ordinal steps, descriptive labels and qualitative summary |
| User wants to compare the initial rough plan with concrete time plans | Mixed plans in one file | A plan switch changes the grammar, labels and summary together |

Choose qualitative when the request says “大致、详略、重点、模糊权重” and no amounts are given. Do not ask for arbitrary numeric values just to create a graphic. If the user explicitly wants a proposed numeric schedule, derive one from the constraints and label it as a proposal in the plan label or chart title. If the source gives an approximate duration or a range, preserve that uncertainty in the accompanying text; do not convert a range into a midpoint or use an exact total unless the user authorizes a planning estimate. If only partial numeric values are known, keep the partial facts in the surrounding text and do not silently fill the missing values. Do not conflate importance with elapsed time or imply that ordinal steps are ratios.

## 2. Input contract

Create a JSON object. See `examples/agenda.json` (backward-compatible numeric example), `examples/agenda-qualitative.json` (rough emphasis), and `examples/agenda-mixed.json` (both modes).

Shared fields:

- `title`: short chart title, required.
- `unit`: common display unit, required if any quantitative plan exists; e.g. `min`, `h`, `元`, `人日`. Optional for qualitative-only input.
- `sections`: nonempty ordered array of `{ "id", "label", "role" }`. Each ID is unique. Roles: `base` (ordinary), `context` (context), `primary` (main highlight), `secondary` (secondary highlight), `reserve` (Q&A, buffer, or explicitly excluded from main allocation). Color represents role, not a separate magnitude scale.
- `plans`: nonempty array of plans with unique `id` and meaningful `label`.
- `defaultPlan`: ID of an existing plan. One plan is fine; the switch is hidden.
- `focusIds`: optional unique IDs of non-reserve sections forming the designated focus group. Omit or leave empty if none. `focusLabel` required when this array is nonempty. For qualitative plans the footer uses the focused sections actually marked 重点/精讲; if no group is defined, it uses all sections marked 重点/精讲.
- `mainLabel`, `reserveLabel`: optional labels for quantitative summary, defaults to `主要分配`, `预留`.
- `showCumulative`: optional boolean, default true. For ordered agendas show cumulative values in quantitative mode and sequence markers in qualitative mode. For unordered allocations set false; quantitative mode still displays composition but no cumulative values, qualitative mode hides the sequence entirely.

Quantitative plan:

```json
{"id":"40","label":"40 分钟（建议）","mode":"quantitative","values":{"intro":2,"practice":33,"qa":5},"total":40}
```

`mode` defaults to `quantitative` for old inputs. `values` must exactly cover section IDs. Values must be finite nonnegative numbers in the shared unit; the sum must be finite and positive. Optional `total` must match the sum. Never silently normalize to fit a requested total. If authorized to plan, make any buffer explicit. Preserve meaningful source precision. Do not include `levels`.

Qualitative plan:

```json
{"id":"rough","label":"详略规划","mode":"qualitative","levels":{"intro":"略讲","practice":"精讲","qa":"预留"}}
```

`levels` must exactly cover section IDs. Allowed values and meanings:

| Label | Ordinal rank | Use |
|---|---:|---|
| 略讲 | 1 | Mention only / quick transition |
| 简讲 | 2 | Briefly explain the key point |
| 常规 | 3 | Normal depth |
| 重点 | 4 | Develop the key argument |
| 精讲 | 5 | Explain thoroughly with examples, evidence or demos |
| 待定 | — | Insufficient information; show no filled track |
| 预留 | — | Unquantified reserved section; show no filled track |

Ranks are internal visual steps, not actual amounts or ratios. Reserve sections must be `预留`; non-reserve sections cannot be `预留`. Do not include `values` or `total` in a qualitative plan. For non-speaking scenarios interpret the same levels as relative attention or allocation priority and explain this in the surrounding text; the template's Chinese labels remain speaking-depth oriented. Use `待定` rather than guessing when the relative order is unknown. When generating recommendations from an outline, label the plan as a recommendation. Do not sort unless the user asks; preserve narrative order for agendas.

## 3. Visual grammar

Both modes share a white card, system sans-serif typography, aligned labels, semantic color dots, generous whitespace, concise summary, and optional quiet plan switch. Use the following role colors consistently: base `#98A5B7`, context `#65748A`, primary `#179B4C`, secondary `#D9790B`, reserve `#A0A1A7`. Highlight only meaningful groups; do not use color alone. No gradients, decorative illustrations, heavy shadows, external fonts, CDN or libraries. Keep the static screenshot legible and long labels wrapped.

Quantitative:

1. Total composition bar: each segment width = item / total. Keep input order, hide zero-width segments, and show text only if it fits. Label the total. The bar expresses additive quantities only.
2. Detail rows: all linear bars start at zero and share a maximum across **all quantitative plans**. Qualitative plans never influence this scale. Keep zero rows and show exact values. For chronological agendas display cumulative amount including reserve.
3. Summary: main amount = total minus reserves. Focus share = focus amount divided by main amount (rounded whole percent with numerator/denominator disclosed). If main is zero show `—`; when no focus group is defined, show total instead. Reserve amount remains separate.

Qualitative:

1. Explicit note: 定性规划 · 仅表达相对详略，不代表实际时长或占比。
2. Optional sequence strip: equal-width numbered tiles in input order, labeled as sequence only, **not a stacked composition bar**. Hide it for unordered allocations.
3. Detail rows: five discrete equally sized cells, fill one through five by ordinal rank. Use textual labels on the right. No numeric axes, numeric values, percentages, continuous proportional bars, or cumulative column. `待定` and `预留` have no filled track and retain their text labels. The five-step scale does not imply that level 4 takes twice as much time as level 2.
4. Summary: name the focus group(s) and state that the duration is undetermined. No totals or percentages inferred from ranks. Switching to an explicit quantitative plan is allowed only when that plan has its own validated numeric inputs.

## 4. Render

Preferred workflow: prepare the JSON, run from this directory:

`python3 scripts/render.py path/to/data.json path/to/output.html`

Standard library only. Renderer validates each plan and embeds safe JSON into `assets/template.html`. If Python is unavailable, manually embed valid JSON at the exact `__ALLOCATION_DATA__` marker; escape `<`, `>`, `&` as Unicode escapes and preserve the schema. Do not leave the marker in output. No frontend project, installation, or network required. Do not use an image-generation model for charts where lengths or labels encode data. For visual changes edit CSS tokens without changing the underlying grammar.

## 5. Validate before delivery

- Verify mode selection, input units, section IDs, role consistency, plan IDs, and default plan. Ensure quantitative sums, focus denominator, reserve handling, cumulative endpoint and shared scales. Verify qualitative ranks remain ordinal and no synthetic totals or percentages appear. A reserve or unknown row must never masquerade as a zero measured duration.
- Test the example: 40 min total, 35 min main, 5 min reserve, 18 min focus, 51% rounded. Other quantitative plans are 30 and 60 min. Qualitative example emphasizes the central topics with one 精讲 and several 重点; the designated footer focus is 场景实践 + 工程优化. No minutes appear in its selected plan's plotted values.
- If possible load HTML with Playwright/Chromium, check all plan switches including switching from qualitative back to quantitative, console errors, data correctness, desktop and mobile layout, and no text clipping. For PNG select the desired plan, wait for fonts and layout, capture `.card` at 1200 CSS px / device scale 2 (or a suitable width). Do not claim a browser check unless performed.
- If no browser available, validate data and syntax and disclose that the visual check was not performed. Deliver HTML and optionally the input JSON, and state any assumptions. Do not paste code unless requested.
