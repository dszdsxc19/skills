---
name: agent-trace-diagrams
description: 用 Agent、LLM、Tool、Workflow 的 Span 数据创作执行追踪瀑布图（Trace Waterfall）和耗时拆分图（Latency Breakdown）。适用于展示调用时序、父子层级、并发、重试状态或各类操作耗时，可生成可离线打开并导出 SVG、PNG 的单文件 HTML。
---

# Agent Trace 图

## 选图和版式

- **Trace Waterfall** 用于定位慢步骤和观察并发。每个 Span 一行，横向起点和条长分别对应相对开始时间和耗时。缩进表示父子层级，状态用文字表达。
- **Latency Breakdown** 用于解释耗时构成。独立展示时用环形图，中心写出该口径的合计，旁边直接列出类别、时长和占比。作为瀑布图底部摘要时用一条堆叠横条，沿用类别颜色并标出各类时长。瀑布图顶部已给出墙钟总耗时。
- **分类版**是默认瀑布图版式，沿用已确认的 Research Agent 图稿。按 Agent、LLM、Tool、Workflow 等类型分行，保留原树深度，突出最长的非根步骤。只展示数据中实际出现的类别。
- **树形分析版**把父 Span 与子 Span 连续排列，同级按开始时间排序，便于分析嵌套调用。两种瀑布图版式的底部都用堆叠横条，计时口径可单独指定。

保持白底、黑灰字、低饱和类别色、细网格和留白。摘要采用一行数字，默认展示总耗时、Span 数、最长步骤和叶子 Span 峰值并发数。用暖棕色突出最长步骤，状态文字与时间条分别表达各自信息。图面信息应能直接读出，额外操作以导出为主。短 Trace 优先适配 16:9 和文档宽度，长 Trace 让画布随行数增长。

## 准备数据

输入是 UTF-8 JSON，包含非空 `spans` 数组和可选的 `trace` 对象。`trace.name` 是展示名称，`trace.sample: true` 在图中标记模拟数据。每个 Span 的字段见下表。

| 字段 | 含义 |
| --- | --- |
| `id`、`name` | 唯一 ID、可读名称，均为非空字符串 |
| `parentId` | 父 Span 的 ID，根 Span 用 `null` 或省略 |
| `type` | `agent`、`llm`、`tool`、`workflow`、`retriever`、`http`、`database`、`sandbox` 或 `other` |
| `startMs`、`endMs` | 同一时间基准下的毫秒数，结束时间不早于开始时间 |
| `status` | 已知状态如 `ok`、`error`、`warning`、`timeout`、`cancelled`，缺失或无法映射时显示未知 |

将 OpenTelemetry 或其他格式先归一化到这些字段。纳秒级整数字符串先用整数减去同一原点，再转换为毫秒，保留相对精度。真实数据的时间、父子关系和状态以输入为准。父子关系只描述嵌套，关键路径需要独立的依赖证据。原始关系无法补齐时交代具体缺口。用户要求示例或视觉预览时可以用内置模拟数据，图中和交付说明均标注。

## 耗时口径

- **总耗时**取最早开始到最晚结束的时间差。最长步骤取最长的非根 Span，峰值并发仅统计同一时刻活跃的叶子 Span。
- **墙钟时间**按时间边界切段。每段采用各活跃分支中仍在执行的最内层 Span。同类型并发只计一次，跨类型并发单列为 `Mixed types`，无活动的区间单列为 `Uninstrumented`。各项合计等于总耗时。
- **独占耗时**对每个 Span 扣除其直接子 Span 在父区间内的覆盖并集，再按类型累加。并发分支各自计时，合计可能高于总耗时。占比以所选口径的合计为分母，环形图中心标为 `Total elapsed` 或 `Total exclusive`。

两个 Tool 从第 1 秒到第 3 秒同时执行时，墙钟时间记为 2 秒，独占耗时合计记为 4 秒。

## 生成和检查

在本技能目录运行，或使用脚本、输入与输出的绝对路径。渲染器只用 Node.js 18+ 内置模块，生成的 HTML 通过浏览器直接打开。

```bash
node scripts/render-trace.mjs assets/sample-trace.json --out /path/to/report.html
node scripts/render-trace.mjs assets/sample-trace.json --chart breakdown --out /path/to/breakdown.html
node scripts/render-trace.mjs /path/to/trace.json --view tree --out /path/to/report.html
```

- `--chart waterfall|breakdown|both` 选择仅瀑布图、独立环形图或瀑布图加底部堆叠横条，默认 `both`。
- `--view grouped|tree` 选择瀑布图排序，默认 `grouped`。
- `--latency wall-clock|exclusive` 指定拆分口径，分类版默认 `wall-clock`，树形版默认 `exclusive`。
- `--sample` 显式标记模拟数据，也可在 JSON 设置 `trace.sample: true`。

在浏览器检查至少一处数值、轴线上的开始与结束时刻、父子缩进和真实重叠区间。确认当前口径的拆分合计、长名称可读性和普通文档宽度下的布局。需要交付 SVG 或 PNG 时，从页面右上角实际下载并检查。交付说明写明数据来源和耗时口径。
