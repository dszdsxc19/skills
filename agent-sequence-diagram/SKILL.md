---
name: agent-sequence-diagram
description: Create publication-ready annotated Agent sequence diagrams to explain and diagnose a single agent turn or multi-turn conversation, including Agent Loops, model calls, context, Skill loading, tool and sandbox execution, validation, retries, blocked capabilities, and final delivery. Use when asked to draw Agent execution traces, Agent Loop interaction diagrams, Agent × Sandbox cases, or locate failures along an agent conversation. Default to standalone HTML with inline SVG for technical documents; use Mermaid only when requested or when text-native diagrams are required.
---

# Agent Sequence Diagram

## Objective

Turn an agent execution scenario or observed trace into an annotated sequence diagram that answers:

- What did the user ask for, and what was delivered?
- What did the model request, what did the harness execute, and what feedback came back?
- Where does each Agent Loop begin and end?
- Where did execution fail, stall, retry unnecessarily, or deviate from the goal? Why, if supported by evidence?

This is a behavioral and interaction diagram, not a conceptual loop diagram, architecture diagram, or latency waterfall. The vertical axis represents order, not elapsed time, unless timing is explicitly encoded from measured data.

## 1. Establish scope and evidence

Identify the user's intended outcome, input/context, actual available participants and tools, relevant constraints, and final outcome. If the input is a real trace, use the trace as the source of truth: preserve ordering, observed tool calls, responses, and status. If the input is a scenario rather than a trace, construct a plausible representative path and mark it as an illustrative example. Never invent observed latency, token counts, logs, model thoughts, or confirmed root causes. Label hypotheses as such. Use decision summaries grounded in tool calls or supplied information, not private chain of thought.

For a with/without Sandbox comparison, hold the user goal and other capabilities constant; distinguish an actual failure from a hypothetical missing capability. A tool that provides equivalent safe script execution can also satisfy the functional requirement; do not claim that Sandbox is the only implementation. Identify exactly which capability is missing and where the path stops.

## 2. Build the semantic sequence before drawing

Use only participants that actually matter to the case. Common choices:

| Participant | Responsibility |
|---|---|
| User | Task, feedback, delivered result |
| Agent / Harness | Assembles context, dispatches calls, updates state |
| Model | Returns observable tool-call requests or final response |
| Skill / Skill Tool | Supplies instructions and resource references |
| Sandbox | Executes scripts/commands and returns outputs or errors |
| Business Tools / External API | Performs business operations or generates media |

Do not automatically include all participants. Prefer 3–5 lanes; add more only when needed to explain the case. A Skill instruction is not itself an execution environment. Do not draw the Model directly executing tools when the harness dispatches them.

Construct the event list with: turn ID, loop ID, sender, receiver, short message, kind (request / response / tool_call / tool_result / final), status (normal / failed / passed / blocked / unknown), and optionally measured duration and evidence. Attach each diagnostic note to an event ID. Keep the event order consistent with the source. Show the initial task and final delivery separately from the model-call groups.

For this skill, one Loop is one model invocation plus its returned action(s) and any resulting tool execution/feedback before the next model invocation. Parallel tool calls may belong to a single Loop; group them together and indicate concurrency only if known. A final model invocation with no tools can be a final Loop. A new user request creates a new Turn. Do not call each tool step an independent Loop. If the runtime uses a different explicit definition, preserve that definition and label it.

Typical sequence (adapt, do not force):

1. User → Agent: task and inputs.
2. Agent → Model: task + context + tool definitions (or relevant context delta).
3. Model → Agent: observable action request.
4. Agent → Tool / Sandbox: dispatch the requested operation.
5. Tool / Sandbox → Agent: result, error, or artifact reference.
6. Next Loop: Agent sends updated context; Model changes action based on feedback.
7. Agent / Model: final answer or structured completion.
8. Agent → User: actual delivered outcome, or explicit incomplete/blocked status.

Show Skill discovery/loading only when relevant. Show a validation failure as feedback, not necessarily a system fault. If a media task has multiple deliverables, distinguish intermediate artifacts from the final result. Do not imply that a word-count check proves audio/video duration or quality.

## 3. Visual grammar

Use a left-to-right participant order (User, Agent, Model, relevant tools). Participant headers stay aligned at the top; vertical dashed lifelines descend through the drawing. Time/order flows top to bottom. Use horizontal directional arrows; put a concise label just above each arrow. Use solid arrows for requests and dashed arrows for returns/results. Model tool-call requests are observable messages, not hidden reasoning.

Each actual Loop is surrounded by a subtle rectangular group with a small heading, e.g. `Loop 02 · 首次校验`. Use separate Turn headers if multiple user messages are included. Keep headings clear and leave space between groups. Avoid diagram-internal paragraphs.

Color is semantic, not decorative:

- Neutral slate (`#64748b`) for lifelines, group borders, and supporting text.
- Muted blue (`#4b78b5`) for normal interactions.
- Red (`#c3423b`) for blocked operations or failed validation, with text explaining the status.
- Amber (`#a56c21`) for genuinely suspicious or redundant retries; do not flag necessary corrections as waste.
- Green (`#287a55`) for verified success; unknown or hypothetical outcomes must be labeled.

Use short numbered notes in a reserved side gutter to point at important events. Each note should identify the observation, supported cause (or explicitly labeled hypothesis), and impact if relevant. An alternative path that did not execute should be dashed and labeled counterfactual; never represent it as an observed event. Keep notes sparse: usually 1–3 per diagram. Do not invent failures to make a diagram interesting.

## 4. Rendering and layout

Default deliverable: a self-contained `.html` file using inline SVG, with no network dependencies, no JavaScript required, and a white or near-white background. Use SVG rather than generative raster art so exact labels, arrows, lifelines and grouping are preserved. Also export a standalone `.svg` if feasible or requested; export PNG only when requested or needed for embedding. For Markdown-native output, Mermaid `sequenceDiagram` is an acceptable alternative, but HTML/SVG is preferred for precise diagnostic layout.

Use `assets/example.html` as a visual reference (not a mandatory fixed template). It illustrates a Skill validation and correction case, not real execution data.

Layout guidelines:

- Use a clean, flat editorial style: no gradients, shadows, dashboard cards, decorative illustrations, or unnecessary UI controls.
- Set an SVG viewBox sized to the actual content; use scalable text, with a CJK-capable system font stack and sensible fallbacks.
- Allocate lanes based on label widths. Reserve an annotation gutter only if notes are needed. Use consistent vertical spacing, usually 36–48 SVG units per message; allow extra room for long labels. Adjust width/height instead of shrinking text excessively.
- Keep font sizes legible at the intended reading width; use a compact title and subdued legend, with whitespace and no wasted margins. Avoid horizontal scrolling in the default desktop presentation; if extremely long, split by Turn or phase.
- Label each return with meaningful outputs/errors rather than just `OK`; use filenames and concrete values only when supplied or explicitly illustrative.

## 5. Quality gate before delivery

Review the event list and render the diagram if a renderer is available. Inspect the result at its intended display size and fix issues before delivery. If no renderer is available, say so and perform structural checks; do not claim visual verification.

- Every arrow has the correct direction, participant, order, and legible label.
- Every tool result reaches the harness before being used in a later model invocation.
- Loop grouping follows model invocations rather than arbitrary steps; model and actual executor are separate where relevant.
- Group labels, arrowheads, and lifelines do not overlap text. No clipping, unreadably small labels, or cropped edges. No unintentional color ambiguity.
- Failures and alternatives have explicit text labels; observed facts, example data, and hypothetical paths are distinguishable.
- The final delivery matches the user task, or explicitly states what was not completed.
- No secrets, access tokens, or unnecessary personal data are reproduced from traces.
- HTML is valid, standalone, and usable offline. If exporting SVG, preserve the same labels and markers. Explain any missing evidence or export limitation briefly.

## 6. Delivery

Provide the artifact (HTML by default, SVG when appropriate), one sentence explaining what the diagram demonstrates, and a brief note for assumptions or evidence gaps. Do not paste implementation code unless asked. Use the user's language for event labels; technical identifiers may stay in English. Ask for a trace only if a real observed diagnosis is essential and cannot be inferred; otherwise create an explicitly illustrative diagram from the scenario.
