import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';

const types = {
  agent: ['Agent', '#555951'],
  llm: ['LLM', '#7c8993'],
  tool: ['Tool', '#84988d'],
  workflow: ['Workflow', '#a99b89'],
  retriever: ['Retriever', '#8d899d'],
  http: ['HTTP', '#7b9295'],
  database: ['Database', '#a18f87'],
  sandbox: ['Sandbox', '#9198aa'],
  other: ['Other', '#90958d'],
  mixed: ['Mixed types', '#6c7376'],
  gap: ['Uninstrumented', '#d5d9d2'],
};
const statuses = {
  ok: ['OK', '', '#64786a'],
  error: ['Error', 'error', '#963d32'],
  warning: ['Warning', 'attention', '#8a604a'],
  timeout: ['Timeout', 'attention', '#8a604a'],
  cancelled: ['Cancelled', 'attention', '#8a604a'],
  unknown: ['Unknown', '', '#7b8178'],
};
const layout = { width: 1280, left: 48, right: 1232, axisStart: 388, axisEnd: 1028, row: 26 };

function escapeXml(value) {
  return String(value).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '�')
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

function truncate(value, budget, size = 18) {
  const glyphs = Array.from(value, character => {
    let ratio = 0.56;
    if (/[^\x00-\x7f]/u.test(character) || /[MW@]/.test(character)) ratio = 1;
    else if (/[ ilIft'.]/.test(character)) ratio = 0.31;
    else if (/[A-Zmw]/.test(character)) ratio = 0.73;
    return { character, width: size * ratio };
  });
  if (glyphs.reduce((total, glyph) => total + glyph.width, 0) <= budget) return value;

  let used = 0;
  let label = '';
  for (const { character, width } of glyphs) {
    used += width;
    if (used > budget - size) return `${label.trimEnd()}…`;
    label += character;
  }
  return label;
}

function duration(ms) {
  if (ms >= 1000) return `${(ms / 1000).toFixed(2)} s`;
  if (ms > 0 && ms < 0.001) return '<0.001 ms';
  return `${Number(ms.toFixed(3))} ms`;
}

function normalize(input) {
  if (!Array.isArray(input?.spans) || !input.spans.length) throw new Error('Expected a non-empty spans array.');
  const byId = new Map();
  for (const [index, raw] of input.spans.entries()) {
    if (typeof raw?.id !== 'string' || !raw.id.trim() || typeof raw.name !== 'string' || !raw.name.trim()) {
      throw new Error(`spans[${index}] needs a non-empty string id and name.`);
    }
    const id = raw.id.trim();
    if (byId.has(id)) throw new Error(`Duplicate span ID "${id}".`);
    const { startMs, endMs } = raw;
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) {
      throw new Error(`Span "${id}" needs finite numeric startMs ≤ endMs.`);
    }
    const type = typeof raw.type === 'string' ? raw.type.toLowerCase() : '';
    const status = typeof raw.status === 'string' ? raw.status.toLowerCase() : 'unknown';
    const parentId = raw.parentId == null ? null : String(raw.parentId).trim();
    byId.set(id, {
      id, startMs, endMs, parentId, name: raw.name.trim(),
      type: Object.hasOwn(types, type) && type !== 'mixed' && type !== 'gap' ? type : 'other',
      status: Object.hasOwn(statuses, status) ? status : 'unknown',
      duration: endMs - startMs, children: [],
    });
  }

  const ordered = [...byId.values()].sort((left, right) => left.startMs - right.startMs || right.endMs - left.endMs);
  const roots = [];
  for (const span of ordered) {
    if (span.parentId === null) roots.push(span);
    else {
      span.parent = byId.get(span.parentId);
      if (!span.parent) throw new Error(`Span "${span.id}" has missing parent "${span.parentId}".`);
      span.parent.children.push(span);
    }
  }
  const spans = [];
  const stack = roots.slice().reverse();
  while (stack.length) {
    const span = stack.pop();
    span.depth = span.parent ? span.parent.depth + 1 : 0;
    spans.push(span);
    for (let index = span.children.length - 1; index >= 0; index--) stack.push(span.children[index]);
  }
  if (spans.length !== ordered.length) {
    const unreachable = ordered.find(span => span.depth === undefined);
    throw new Error(`Parent cycle in the component containing span "${unreachable.id}".`);
  }

  const origin = ordered[0].startMs;
  let latest = origin;
  let longest;
  for (const span of spans) {
    latest = Math.max(latest, span.endMs);
    if (span.parent && (!longest || span.duration > longest.duration)) longest = span;
  }
  const elapsed = latest - origin;
  if (!Number.isFinite(elapsed)) throw new Error('The trace time range is too large to represent.');
  const name = typeof input.trace?.name === 'string' && input.trace.name.trim() ? input.trace.name.trim() : 'Agent execution';
  return { spans, ordered, origin, elapsed, name, longest, sample: input.trace?.sample === true };
}

function addTime(totals, type, amount) {
  totals.set(type, (totals.get(type) ?? 0) + amount);
}

function exclusiveTime(spans) {
  const totals = new Map();
  for (const span of spans) {
    let covered = 0;
    let edge = span.startMs;
    for (const child of span.children) {
      const start = Math.max(child.startMs, edge);
      const end = Math.min(child.endMs, span.endMs);
      if (end > start) {
        covered += end - start;
        edge = end;
      }
    }
    addTime(totals, span.type, Math.max(0, span.duration - covered));
  }
  return totals;
}

function scanTimeline(trace, useWallClock) {
  const events = new Map();
  for (const span of trace.spans) {
    for (const time of [span.startMs, span.endMs]) {
      if (!events.has(time)) events.set(time, { starts: [], ends: [] });
    }
    if (span.duration > 0) {
      events.get(span.startMs).starts.push(span);
      events.get(span.endMs).ends.push(span);
    }
  }
  const times = [...events.keys()].sort((left, right) => left - right);
  const active = new Set();
  const leaves = new Set();
  const totals = new Map();
  let peak = { start: trace.origin, end: trace.origin, leaves: [] };
  for (const [index, start] of times.slice(0, -1).entries()) {
    const end = times[index + 1];
    for (const span of events.get(start).ends) {
      active.delete(span);
      leaves.delete(span);
    }
    for (const span of events.get(start).starts) {
      active.add(span);
      if (span.children.length === 0) leaves.add(span);
    }
    if (leaves.size > peak.leaves.length) peak = { start, end, leaves: [...leaves] };
    else if (leaves.size > 0 && peak.end === start && peak.leaves.length === leaves.size && peak.leaves.every(span => leaves.has(span))) peak.end = end;

    if (useWallClock) {
      const ancestors = new Set();
      for (const span of active) {
        for (let parent = span.parent; parent && !ancestors.has(parent); parent = parent.parent) ancestors.add(parent);
      }
      const activeTypes = new Set();
      for (const span of active) {
        if (!ancestors.has(span)) activeTypes.add(span.type);
      }
      const type = activeTypes.size > 1 ? 'mixed' : activeTypes.values().next().value ?? 'gap';
      addTime(totals, type, end - start);
    }
  }
  return { peak, totals };
}

function text(x, y, value, style, attributes = '') {
  return `<text x="${x}" y="${y}" class="${style}" ${attributes}>${escapeXml(value)}</text>`;
}

function rect(x, y, width, height, fill, radius = 0) {
  return `<rect x="${x}" y="${y}" width="${width}" height="${height}" fill="${fill}" rx="${radius}"/>`;
}

function horizontal(y, style = 'rule') {
  return `<line x1="${layout.left}" y1="${y}" x2="${layout.right}" y2="${y}" class="${style}"/>`;
}

function tickOffsets(elapsed) {
  if (elapsed === 0) return [0];
  const target = elapsed / 8;
  const base = 10 ** Math.floor(Math.log10(target));
  const step = base * [1, 2, 2.5, 4, 5, 8, 10].find(factor => factor >= target / base);
  const offsets = [0];
  if (step > 0 && Number.isFinite(step)) {
    for (let offset = step; offset < elapsed - step * 0.35; offset += step) offsets.push(offset);
  }
  return [...offsets, elapsed];
}

function drawHeader(trace, peak, title, chart) {
  const parts = [
    '<circle cx="53" cy="43" r="4" fill="#7e827b"/>',
    text(66, 48, trace.sample ? 'SIMULATED TRACE' : 'TRACE', 'metric-label'),
    text(trace.sample ? 225 : 132, 48, truncate(trace.name, 670, 15), 'caption'),
    text(48, 94, title, 'headline'),
  ];
  if (chart === 'breakdown') return parts;
  const metrics = [
    [48, 'TOTAL ELAPSED', duration(trace.elapsed)],
    [248, 'SPANS', trace.spans.length],
    [388, 'LONGEST STEP', trace.longest ? duration(trace.longest.duration) : '—'],
    [743, 'PEAK CONCURRENCY', peak.leaves.length],
  ];
  for (const [x, label, value] of metrics) {
    parts.push(text(x, 130, label, 'metric-label'), text(x, 164, value, label === 'LONGEST STEP' ? 'metric-value accent' : 'metric-value'));
  }
  if (trace.longest) {
    const nameX = 400 + duration(trace.longest.duration).length * 16;
    parts.push(text(nameX, 162, truncate(trace.longest.name, 717 - nameX, 15), 'caption'));
  }
  parts.push(text(780, 162, 'leaf spans', 'caption'), horizontal(184.5));
  return parts;
}

function drawSpan(span, center, scale, width, longest, view) {
  const { id, parentId, parent, depth, name, startMs, endMs, duration: elapsed, type } = span;
  const x = scale(startMs);
  const indentLimit = view === 'tree' ? 5 : 7;
  const labelX = 64 + (view === 'tree' ? 19 : 28) * Math.min(depth, indentLimit);
  const label = depth > indentLimit ? `${depth} · ${name}` : name;
  const [status, statusStyle, statusColor] = statuses[span.status];
  const details = `${name} · ${types[type][0]} · ${duration(elapsed)} · ${status}${parent ? ` · Parent ${parent.name}` : ''}`;
  const accent = longest === span;
  const color = accent ? '#a4543d' : types[type][1];
  const parts = [`<g data-span="${escapeXml(id)}" data-parent="${escapeXml(parentId ?? '')}" data-type="${type}" data-start-ms="${startMs}" data-end-ms="${endMs}"><title>${escapeXml(details)}</title>`];
  if (depth) parts.push(`<path d="M${labelX - 16} ${center - 6}v7h7" class="branch"/>`);
  const right = view === 'tree' ? 298 : 370;
  const clip = view === 'tree' ? 'trace-diagram-tree-labels' : 'trace-diagram-labels';
  parts.push(text(labelX, center + 6, truncate(label, right - labelX), `span-name${accent ? ' accent' : ''}`, `clip-path="url(#${clip})"`));
  if (view === 'tree') parts.push(text(307, center + 5, types[type][0], 'caption'));
  if (elapsed === 0) {
    parts.push(`<path d="M${x} ${center - 7}l4 7l-4 7l-4 -7Z" fill="${color}"/>`);
  } else {
    const barHeight = accent ? 20 : span.parent ? 16 : 14;
    parts.push(rect(x, center - barHeight / 2, width, barHeight, color, 3));
    if (accent && width >= 108) parts.push(text(x + width - 11, center + 5, 'Longest step', 'bar-note', 'text-anchor="end"'));
  }
  const statusFill = span.status === 'ok' ? statusColor : 'none';
  parts.push(
    text(1122, center + 6, duration(elapsed), `duration${accent ? ' accent' : ''}`, 'text-anchor="end"'),
    `<circle cx="1157" cy="${center}" r="3.5" fill="${statusFill}" stroke="${statusColor}"/>`,
    text(1168, center + 6, status, `status ${statusStyle}`),
    '</g>',
  );
  return parts;
}

function drawWaterfall(trace, peak, view) {
  const { left, right, axisStart, axisEnd, row } = layout;
  const groups = view === 'grouped'
    ? Object.keys(types).map(type => [type, trace.ordered.filter(span => span.type === type)]).filter(([, spans]) => spans.length)
    : [[null, trace.spans]];
  let cursor = 240;
  const sections = groups.map(([type, spans]) => {
    const top = cursor;
    cursor += row * (spans.length + (type ? 1 : 0));
    return { type, top, spans };
  });
  const length = ms => ms / (trace.elapsed || 1) * (axisEnd - axisStart);
  const scale = ms => axisStart + length(ms - trace.origin);
  const parts = [
    text(left, 208, 'Execution span', 'column'),
    text(axisStart, 208, 'Elapsed time', 'column'),
    text(1122, 208, 'Duration', 'column', 'text-anchor="end"'),
    text(1153, 208, 'Status', 'column'),
  ];
  for (const { type, top, spans } of sections) {
    if (type) parts.push(rect(left, top, right - left, 22, '#f5f6f3', 3));
    spans.forEach((span, index) => {
      const topOfRow = top + (type ? row : 0) + index * row;
      if (span === trace.longest) parts.push(rect(left, topOfRow - (type ? 3 : 0), right - left, row, '#fcf5f1'));
      else if (!type && index % 2) parts.push(rect(left, topOfRow, right - left, row, '#f8f9f7'));
    });
  }
  const ticks = tickOffsets(trace.elapsed);
  const tickUnit = trace.elapsed >= 1000 ? 's' : 'ms';
  const tickDivisor = tickUnit === 's' ? 1000 : 1;
  for (const [index, offset] of ticks.entries()) {
    const tickX = axisStart + length(offset);
    const tickValue = Number((offset / tickDivisor).toPrecision(5));
    const tickLabel = index === 0 || index === ticks.length - 1 ? `${tickValue} ${tickUnit}` : tickValue;
    parts.push(text(tickX, 230, tickLabel, 'axis', 'text-anchor="middle"'));
    parts.push(`<line x1="${tickX}" y1="239" x2="${tickX}" y2="${cursor}" class="grid"/>`);
  }
  if (view === 'tree') parts.push(text(307, 208, 'Type', 'column'));
  for (const { type, top, spans } of sections) {
    if (type) {
      parts.push(text(62, top + 16, types[type][0].toUpperCase(), 'group'));
      const parent = spans[0].parent;
      if (parent?.parent && spans.every(span => span.parent === parent)) {
        const parentX = 78 + types[type][0].length * 8;
        parts.push(text(parentX, top + 16, truncate(`Parent · ${parent.name}`, axisStart - parentX - 10, 15), 'caption'));
      }
      const members = spans.map((span, index) => peak.leaves.includes(span) ? index : -1).filter(index => index !== -1);
      if (members.length >= 2 && members.length === peak.leaves.length && members.at(-1) - members[0] + 1 === members.length) {
        const begin = scale(peak.start);
        const end = scale(peak.end);
        const note = `${members.length} ${type === 'tool' ? 'tools' : 'spans'} overlap · ${duration(peak.end - peak.start)}`;
        const fitsAfter = end + 210 < axisEnd;
        parts.push(
          rect(begin, top + row + members[0] * row - 4, end - begin, members.length * row, '#edf1ee'),
          `<path d="M${begin} ${top + 17}v-6H${end}v6" fill="none" stroke="#788e80"/>`,
          text(fitsAfter ? end + 12 : begin - 12, top + 16, note, 'caption', fitsAfter ? '' : 'text-anchor="end"'),
        );
      }
    }
    spans.forEach((span, index) => {
      const center = top + (type ? 36 : 13) + index * row;
      parts.push(...drawSpan(span, center, scale, length(span.duration), trace.longest, view));
    });
  }
  parts.push(horizontal(cursor + 0.5));
  return { parts, bottom: cursor };
}

function drawStackedBreakdown(items, total, top) {
  const { left, right } = layout;
  const parts = ['<g aria-hidden="true">'];
  let x = left;
  for (const [type, ms] of items) {
    const width = (right - left) * (ms / total);
    parts.push(rect(x, top + 54, width, 11, types[type][1]));
    if (x !== left) parts.push(`<line x1="${x}" y1="${top + 54}" x2="${x}" y2="${top + 65}" stroke="#fff" stroke-width="2"/>`);
    x += width;
  }
  parts.push('</g>');
  items.forEach(([type, ms], index) => {
    const [label, color] = types[type];
    const labelX = left + (index % 5) * 205;
    const y = top + 100 + Math.floor(index / 5) * 29;
    parts.push(
      `<g data-latency-type="${type}" data-ms="${ms}">`,
      rect(labelX, y - 11, 11, 11, color, 2),
      `<text x="${labelX + 21}" y="${y}" class="breakdown-label">${label}<tspan dx="8" class="caption">${escapeXml(duration(ms))}</tspan></text>`,
      '</g>',
    );
  });
  return { parts, bottom: top + 141 + Math.floor((items.length - 1) / 5) * 29 };
}

function drawDonutBreakdown(items, total, top, isWallClock) {
  const row = 47;
  const contentHeight = Math.max(248, 32 + items.length * row);
  const centerX = 305;
  const centerY = top + 70 + contentHeight / 2;
  const headerY = centerY - (32 + items.length * row) / 2 + 12;
  const anchorEnd = 'text-anchor="end"';
  const anchorMiddle = 'text-anchor="middle"';
  const parts = ['<g aria-hidden="true">'];
  let offset = 0;
  for (const [type, ms] of items) {
    const share = ms / total;
    parts.push(`<circle cx="${centerX}" cy="${centerY}" r="101" fill="none" stroke="${types[type][1]}" stroke-width="38" pathLength="1" stroke-dasharray="${share} ${1 - share}" stroke-dashoffset="${-offset}" transform="rotate(-90 ${centerX} ${centerY})"/>`);
    offset += share;
  }
  const totalLabel = duration(total);
  const totalAttributes = totalLabel.length > 9 ? `${anchorMiddle} textLength="144" lengthAdjust="spacingAndGlyphs"` : anchorMiddle;
  parts.push(
    '</g>',
    text(centerX, centerY - 11, isWallClock ? 'TOTAL ELAPSED' : 'TOTAL EXCLUSIVE', 'metric-label', anchorMiddle),
    text(centerX, centerY + 25, totalLabel, 'metric-value', totalAttributes),
    text(575, headerY, 'CATEGORY', 'metric-label'),
    text(951, headerY, 'DURATION', 'metric-label', anchorEnd),
    text(1100, headerY, 'SHARE', 'metric-label', anchorEnd),
    `<line x1="550" y1="${headerY + 12}" x2="1100" y2="${headerY + 12}" class="rule"/>`,
  );
  items.forEach(([type, ms], index) => {
    const [label, color] = types[type];
    const y = headerY + 40 + index * row;
    const percentage = (ms / total) * 100;
    parts.push(
      `<g data-latency-type="${type}" data-ms="${ms}">`,
      rect(550, y - 13, 13, 13, color, 2),
      text(575, y, label, 'breakdown-label'),
      text(951, y, duration(ms), 'duration', anchorEnd),
      text(1100, y, percentage < 0.1 ? '<0.1%' : `${percentage.toFixed(1)}%`, 'duration', anchorEnd),
      '</g>',
    );
  });
  return { parts, bottom: top + 108 + contentHeight };
}

function drawBreakdown(totals, method, top, hasWaterfall) {
  const isWallClock = method === 'wall-clock';
  const items = Object.keys(types).filter(type => totals.get(type) > 0).map(type => [type, totals.get(type)]);
  const total = items.reduce((sum, [, ms]) => sum + ms, 0);
  if (!isWallClock) items.sort((left, right) => right[1] - left[1]);
  const parts = [`<g data-breakdown="${method}" data-total-ms="${total}" data-breakdown-shape="${hasWaterfall ? 'stacked' : 'donut'}">`];
  if (hasWaterfall) parts.push(text(layout.left, top + 36, 'Latency breakdown', 'section-title'));
  const policy = isWallClock
    ? 'Wall-clock time · Parent spans exclude child time · Parallel time counted once'
    : `${hasWaterfall ? `Aggregate exclusive time · ${duration(total)} total` : 'Exclusive span time'} · Parallel spans counted independently`;
  parts.push(text(hasWaterfall ? 275 : layout.left, top + 35, policy, 'caption'));
  if (!items.length) {
    parts.push(text(layout.left, top + 66, 'No positive-duration intervals in this trace.', 'caption'), '</g>');
    return { parts, bottom: top + 104 };
  }
  const chart = hasWaterfall ? drawStackedBreakdown(items, total, top) : drawDonutBreakdown(items, total, top, isWallClock);
  parts.push(...chart.parts, '</g>');
  return { parts, bottom: chart.bottom };
}

function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      out: { type: 'string' },
      chart: { type: 'string', default: 'both' },
      view: { type: 'string', default: 'grouped' },
      latency: { type: 'string' },
      sample: { type: 'boolean' },
      help: { type: 'boolean' },
    },
  });
  if (values.help) {
    console.log('Usage: node render-trace.mjs INPUT.json --out REPORT.html [--view grouped|tree] [--chart both|waterfall|breakdown] [--latency wall-clock|exclusive] [--sample]');
    return;
  }
  const [input] = positionals;
  const { out, chart, view } = values;
  if (positionals.length !== 1 || !out) throw new Error('Supply one input JSON path and --out REPORT.html. See --help.');
  if (resolve(input) === resolve(out)) throw new Error('Input and output must be different files.');
  if (!['grouped', 'tree'].includes(view)) throw new Error('--view must be grouped or tree.');
  if (!['both', 'waterfall', 'breakdown'].includes(chart)) throw new Error('--chart must be both, waterfall, or breakdown.');
  const method = values.latency ?? (view === 'tree' ? 'exclusive' : 'wall-clock');
  if (!['wall-clock', 'exclusive'].includes(method)) throw new Error('--latency must be wall-clock or exclusive.');

  const trace = normalize(JSON.parse(readFileSync(input, 'utf8').replace(/^\ufeff/, '')));
  trace.sample ||= Boolean(values.sample);
  const hasWaterfall = chart !== 'breakdown';
  const hasBreakdown = chart !== 'waterfall';
  const isWallClock = method === 'wall-clock';
  const { peak, totals } = scanTimeline(trace, isWallClock && hasBreakdown);
  const title = hasWaterfall ? 'Agent Execution Trace Waterfall' : 'Latency Breakdown';
  const description = `${trace.sample ? 'Simulated trace. ' : ''}${trace.name} · ${trace.spans.length} spans over ${duration(trace.elapsed)}${hasBreakdown ? ` · ${isWallClock ? 'Wall-clock' : 'Exclusive'} latency breakdown` : ''}.`;
  const header = drawHeader(trace, peak, title, chart);
  const waterfall = hasWaterfall ? drawWaterfall(trace, peak, view) : { parts: [], bottom: 96 };
  const breakdown = hasBreakdown
    ? drawBreakdown(isWallClock ? totals : exclusiveTime(trace.spans), method, waterfall.bottom, hasWaterfall)
    : { parts: [], bottom: waterfall.bottom + 36 };
  const height = Math.max(hasWaterfall ? 720 : 260, breakdown.bottom);
  const figure = [rect(0, 0, layout.width, height, '#fff'), ...header, ...waterfall.parts, ...breakdown.parts].join('\n        ');
  const template = readFileSync(new URL('../assets/report.html', import.meta.url), 'utf8');
  const replacements = { TITLE: escapeXml(title), DESCRIPTION: escapeXml(description), HEIGHT: height, FIGURE: figure };
  writeFileSync(out, template.replace(/\{\{(TITLE|DESCRIPTION|HEIGHT|FIGURE)\}\}/g, (_, key) => replacements[key]));
  console.log(resolve(out));
}

try {
  main();
} catch (error) {
  console.error(`Agent Trace Diagrams: ${error.message}`);
  process.exitCode = 1;
}
