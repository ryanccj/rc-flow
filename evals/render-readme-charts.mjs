/* global console */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const outDir = path.join(repoRoot, 'docs', 'assets');
const baselinePath = path.join(repoRoot, 'evals', 'baselines', 'gemini-4-neon-medium.json');

fs.mkdirSync(outDir, { recursive: true });

const THEMES = {
  light: {
    bg: '#ffffff',
    border: '#e2e8f0',
    panel: '#f8fafc',
    panelBorder: '#e2e8f0',
    text: '#0f172a',
    muted: '#64748b',
    subtle: '#94a3b8',
    grid: '#e2e8f0',
    trackABg: '#eff6ff',
    trackABorder: '#bfdbfe',
    trackAText: '#1d4ed8',
    trackBBg: '#f5f3ff',
    trackBBorder: '#ddd6fe',
    trackBText: '#6d28d9',
    nodeBg: '#ffffff',
    nodeBorder: '#cbd5e1',
    accentBg: '#eff6ff',
    accentBorder: '#3b82f6',
    accentText: '#1d4ed8',
    exploreBg: '#f0fdfa',
    exploreBorder: '#5eead4',
    exploreText: '#0f766e',
    gateBg: '#fffbeb',
    gateBorder: '#f59e0b',
    gateText: '#b45309',
    lintBg: '#f1f5f9',
    lintBorder: '#94a3b8',
    lintText: '#334155',
    barTrack: '#e2e8f0',
    barRc: '#2563eb',
    barOther: '#94a3b8',
    barControl: '#cbd5e1',
    pillOkBg: '#dcfce7',
    pillOkText: '#166534',
    pillWarnBg: '#fef3c7',
    pillWarnText: '#92400e',
    arrow: '#64748b',
    dashArrow: '#94a3b8',
    pillBg: '#f1f5f9',
    pillText: '#475569'
  },
  dark: {
    bg: '#0d1117',
    border: '#262c36',
    panel: '#141a23',
    panelBorder: '#323c4a',
    text: '#e6edf3',
    muted: '#8b98a8',
    subtle: '#6d7887',
    grid: '#242c37',
    trackABg: '#101b2b',
    trackABorder: '#274166',
    trackAText: '#8db8ea',
    trackBBg: '#1b1829',
    trackBBorder: '#65538f',
    trackBText: '#c4b5e6',
    nodeBg: '#17202c',
    nodeBorder: '#3c4654',
    accentBg: '#16202e',
    accentBorder: '#4f7fb5',
    accentText: '#9ec5f2',
    exploreBg: '#122223',
    exploreBorder: '#3a8f8a',
    exploreText: '#80d1cb',
    gateBg: '#211c13',
    gateBorder: '#a6823b',
    gateText: '#e5ca8c',
    lintBg: '#19202a',
    lintBorder: '#596575',
    lintText: '#c4cdd8',
    barTrack: '#21262d',
    barRc: '#58a6ff',
    barOther: '#6e7681',
    barControl: '#484f58',
    pillOkBg: '#122e1c',
    pillOkText: '#56d364',
    pillWarnBg: '#2e220b',
    pillWarnText: '#e3b341',
    arrow: '#6e7c8f',
    dashArrow: '#647285',
    pillBg: '#1f2733',
    pillText: '#9aa8b8'
  }
};

function escapeXml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function renderWorkflowSvg(themeName) {
  const t = THEMES[themeName];
  const font = "ui-sans-serif, -apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif";
  const mono = 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';

  const node = (x, y, w, h, title, sub, fill, stroke, titleColor, isMono = true) => `
  <g>
    <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="10" fill="${fill}" stroke="${stroke}" stroke-width="1.5"/>
    <text x="${x + w / 2}" y="${y + 22}" text-anchor="middle" font-family="${isMono ? mono : font}" font-size="12.5" font-weight="600" fill="${titleColor}">${escapeXml(title)}</text>
    <text x="${x + w / 2}" y="${y + 39}" text-anchor="middle" font-family="${font}" font-size="10.5" fill="${t.muted}">${escapeXml(sub)}</text>
  </g>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1240 400" width="1240" height="400" role="img" aria-label="rc-flow horizontal workflow diagram">
  <defs>
    <marker id="arr-${themeName}" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
      <path d="M 1 1.5 L 8.5 5 L 1 8.5 z" fill="${t.arrow}"/>
    </marker>
    <marker id="arr-dash-${themeName}" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
      <path d="M 1 1.5 L 8.5 5 L 1 8.5 z" fill="${t.dashArrow}"/>
    </marker>
    <marker id="arr-teal-${themeName}" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
      <path d="M 1 1.5 L 8.5 5 L 1 8.5 z" fill="${t.exploreText}"/>
    </marker>
    <marker id="arr-purple-${themeName}" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
      <path d="M 1 1.5 L 8.5 5 L 1 8.5 z" fill="${t.trackBText}"/>
    </marker>
  </defs>

  <!-- Canvas -->
  <rect x="0.75" y="0.75" width="1238.5" height="398.5" rx="14" fill="${t.bg}" stroke="${t.border}" stroke-width="1.5"/>

  <!-- Header -->
  <text x="28" y="32" font-family="${font}" font-size="13.5" font-weight="600" fill="${t.text}">rc-flow</text>
  <text x="84" y="32" font-family="${font}" font-size="12" fill="${t.muted}">— Optional pre-plan loops converge into one spec-driven delivery pipeline</text>

  <!-- Optional Pre-Plan Group -->
  <rect x="196" y="78" width="194" height="190" rx="12" fill="${t.panel}" stroke="${t.panelBorder}" stroke-width="1.2" stroke-dasharray="4 3"/>
  <text x="212" y="97" font-family="${font}" font-size="9.5" font-weight="700" letter-spacing="0.06em" fill="${t.muted}">OPTIONAL PRE-PLAN</text>

  <!-- Delivery Pipeline Band -->
  <rect x="462" y="92" width="750" height="144" rx="12" fill="${t.trackABg}" stroke="${t.trackABorder}" stroke-width="1.2"/>
  <text x="478" y="110" font-family="${font}" font-size="9.5" font-weight="700" letter-spacing="0.06em" fill="${t.trackAText}">CORE DELIVERY PIPELINE</text>

  <!-- Entry Connections -->
  <path d="M 146 160 C 176 160, 174 134, 206 134" fill="none" stroke="${t.exploreText}" stroke-width="1.5" marker-end="url(#arr-teal-${themeName})"/>
  <path d="M 146 180 C 176 180, 174 218, 206 218" fill="none" stroke="${t.trackBText}" stroke-width="1.5" marker-end="url(#arr-purple-${themeName})"/>

  <!-- Direct clear-scope path bypassing Optional Pre-Plan -->
  <path d="M 86 196 L 86 320 Q 86 332 98 332 L 496 332 Q 528 332 528 300 L 528 202" fill="none" stroke="${t.arrow}" stroke-width="1.4" stroke-dasharray="5 3" marker-end="url(#arr-${themeName})"/>
  <rect x="218" y="322" width="144" height="20" rx="10" fill="${t.pillBg}"/>
  <text x="290" y="335.5" text-anchor="middle" font-family="${font}" font-size="9.5" font-weight="500" fill="${t.pillText}">clear scope → skip to plan</text>

  <!-- Optional Pre-Plan -> rc-plan -->
  <path d="M 378 134 C 428 134, 432 162, 474 162" fill="none" stroke="${t.exploreText}" stroke-width="1.5" marker-end="url(#arr-teal-${themeName})"/>
  <path d="M 378 218 C 428 218, 432 182, 474 182" fill="none" stroke="${t.trackBText}" stroke-width="1.5" marker-end="url(#arr-purple-${themeName})"/>

  <!-- Main Delivery Spine Arrows -->
  <line x1="582" y1="172" x2="606" y2="172" stroke="${t.arrow}" stroke-width="1.6" marker-end="url(#arr-${themeName})"/>
  <line x1="726" y1="172" x2="750" y2="172" stroke="${t.arrow}" stroke-width="1.6" marker-end="url(#arr-${themeName})"/>
  <line x1="858" y1="172" x2="882" y2="172" stroke="${t.arrow}" stroke-width="1.6" marker-end="url(#arr-${themeName})"/>
  <line x1="990" y1="172" x2="1014" y2="172" stroke="${t.arrow}" stroke-width="1.6" marker-end="url(#arr-${themeName})"/>
  <line x1="1098" y1="172" x2="1116" y2="172" stroke="${t.arrow}" stroke-width="1.6" marker-end="url(#arr-${themeName})"/>

  <!-- Fresh Context badge above rc-apply -->
  <rect x="762" y="122" width="84" height="17" rx="8.5" fill="${t.bg}" stroke="${t.accentBorder}" stroke-width="1"/>
  <text x="804" y="133.5" text-anchor="middle" font-family="${font}" font-size="9" font-weight="600" fill="${t.accentText}">fresh context</text>

  <!-- Revise loop: rc-gate -> rc-plan -->
  <path d="M 666 146 C 666 126, 556 126, 556 144" fill="none" stroke="${t.dashArrow}" stroke-width="1.25" stroke-dasharray="4 3" marker-end="url(#arr-dash-${themeName})"/>
  <rect x="590" y="123" width="42" height="15" rx="7.5" fill="${t.bg}"/>
  <text x="611" y="133.5" text-anchor="middle" font-family="${font}" font-size="9.5" fill="${t.muted}">revise</text>

  <!-- Fixes loop: rc-review -> rc-apply -->
  <path d="M 936 198 C 936 228, 804 228, 804 200" fill="none" stroke="${t.dashArrow}" stroke-width="1.25" stroke-dasharray="4 3" marker-end="url(#arr-dash-${themeName})"/>
  <rect x="850" y="211" width="40" height="15" rx="7.5" fill="${t.bg}"/>
  <text x="870" y="221.5" text-anchor="middle" font-family="${font}" font-size="9.5" fill="${t.muted}">fixes</text>

  <!-- Cross-cutting rc lint guardrail bar (OUTSIDE delivery spine) -->
  <line x1="666" y1="198" x2="666" y2="258" stroke="${t.lintBorder}" stroke-width="1.1" stroke-dasharray="3 3"/>
  <line x1="780" y1="198" x2="780" y2="258" stroke="${t.lintBorder}" stroke-width="1.1" stroke-dasharray="3 3"/>
  <line x1="960" y1="198" x2="960" y2="258" stroke="${t.lintBorder}" stroke-width="1.1" stroke-dasharray="3 3"/>
  <line x1="1056" y1="198" x2="1056" y2="258" stroke="${t.lintBorder}" stroke-width="1.1" stroke-dasharray="3 3"/>


  <rect x="594" y="258" width="490" height="46" rx="8" fill="${t.lintBg}" stroke="${t.lintBorder}" stroke-width="1.3" stroke-dasharray="5 3"/>
  <text x="839" y="278" text-anchor="middle" font-family="${mono}" font-size="12" font-weight="600" fill="${t.lintText}">rc lint</text>
  <text x="839" y="294" text-anchor="middle" font-family="${font}" font-size="10" fill="${t.muted}">CLI guardrail (gate · apply · review · pr · archive) · Spec IDs · # Covers: · Migration</text>

  <!-- Periodic maintenance: rc-archive -> rc-tidy -->
  <line x1="1160" y1="198" x2="1160" y2="254" stroke="${t.dashArrow}" stroke-width="1.25" stroke-dasharray="4 3" marker-end="url(#arr-dash-${themeName})"/>
  <text x="1150" y="248" text-anchor="end" font-family="${font}" font-size="9" fill="${t.muted}">periodic</text>

  <!-- Nodes -->
  ${node(28, 144, 118, 52, 'Goal / Issue', 'feature, bug, perf', t.panel, t.nodeBorder, t.text, false)}

  ${node(208, 110, 170, 50, 'rc-explore', 'ambiguous · read-only Q&A', t.exploreBg, t.exploreBorder, t.exploreText, true)}
  ${node(208, 192, 170, 52, 'rc-research', 'perf/algo · results.tsv', t.trackBBg, t.trackBBorder, t.trackBText, true)}

  ${node(476, 146, 106, 52, 'rc-plan', 'spec · design · tasks', t.nodeBg, t.accentBorder, t.accentText, true)}
  ${node(608, 146, 118, 52, 'rc-gate', 'AI review → approve', t.gateBg, t.gateBorder, t.gateText, true)}
  ${node(752, 146, 106, 52, 'rc-apply', 'TDD · # Covers:', t.nodeBg, t.accentBorder, t.accentText, true)}
  ${node(884, 146, 106, 52, 'rc-review', 'verify · unslop', t.nodeBg, t.accentBorder, t.accentText, true)}
  ${node(1016, 146, 82, 52, 'rc-pr', 'PR draft', t.nodeBg, t.accentBorder, t.accentText, true)}
  ${node(1118, 146, 86, 52, 'rc-archive', 'merge delta', t.nodeBg, t.accentBorder, t.accentText, true)}

  <g>
    <rect x="1108" y="258" width="104" height="46" rx="8" fill="${t.lintBg}" stroke="${t.lintBorder}" stroke-width="1.3" stroke-dasharray="5 3"/>
    <text x="1160" y="278" text-anchor="middle" font-family="${mono}" font-size="12" font-weight="600" fill="${t.lintText}">rc-tidy</text>
    <text x="1160" y="294" text-anchor="middle" font-family="${font}" font-size="10" fill="${t.muted}">10–20 domains</text>
  </g>

  <!-- Footer Legend -->
  <line x1="28" y1="354" x2="1212" y2="354" stroke="${t.grid}" stroke-width="1"/>
  <g transform="translate(28, 376)" font-family="${font}" font-size="11" fill="${t.muted}">
    <rect x="0" y="-9" width="12" height="12" rx="3" fill="${t.exploreBg}" stroke="${t.exploreBorder}" stroke-width="1.2"/>
    <text x="18" y="1">Discovery</text>

    <rect x="104" y="-9" width="12" height="12" rx="3" fill="${t.trackBBg}" stroke="${t.trackBBorder}" stroke-width="1.2"/>
    <text x="122" y="1">Optimization</text>

    <rect x="224" y="-9" width="12" height="12" rx="3" fill="${t.nodeBg}" stroke="${t.accentBorder}" stroke-width="1.2"/>
    <text x="242" y="1">Primary delivery skill</text>

    <rect x="386" y="-9" width="12" height="12" rx="3" fill="${t.gateBg}" stroke="${t.gateBorder}" stroke-width="1.2"/>
    <text x="404" y="1">AI gate + human approval</text>

    <rect x="576" y="-9" width="12" height="12" rx="3" fill="${t.lintBg}" stroke="${t.lintBorder}" stroke-width="1.2" stroke-dasharray="3 2"/>
    <text x="594" y="1">Guardrail / maintenance</text>

    <line x1="762" y1="-3" x2="788" y2="-3" stroke="${t.dashArrow}" stroke-width="1.4" stroke-dasharray="4 3"/>
    <text x="796" y="1">Iteration / periodic</text>
  </g>
</svg>
`;
}

function renderBenchmarkSvg(baseline, themeName) {
  const t = THEMES[themeName];
  const font = "ui-sans-serif, -apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif";
  const mono = 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
  const byKey = new Map(baseline.entries.map((e) => [`${e.cluster}:${e.contender}`, e]));

  const plotBg = themeName === 'dark' ? '#19202a' : '#f8fafc';
  const cardBg = themeName === 'dark' ? '#0d1117' : '#ffffff';
  const cardBorder = themeName === 'dark' ? '#2c3543' : t.panelBorder;
  const gridColor = themeName === 'dark' ? '#2a3342' : t.grid;
  const mutedColor = themeName === 'dark' ? '#8b98a8' : t.muted;
  const subtleColor = themeName === 'dark' ? '#6d7887' : t.subtle;
  const rcColor = themeName === 'dark' ? '#6ba3e8' : '#2563eb';
  const otherColor = themeName === 'dark' ? '#9aa6b5' : '#64748b';
  const noneColor = themeName === 'dark' ? '#7a8696' : '#94a3b8';

  const renderPanel = (cfg) => {
    const { x, y, w, h, title, subtitle, xMin, xMax, yMin, yMax, xTicks, yTicks, cluster, rcName, labels, noneNote } = cfg;
    const px = x + 56;
    const py = y + 66;
    const pw = w - 80;
    const ph = h - 112;
    const sx = (tok) => px + ((tok - xMin) / (xMax - xMin)) * pw;
    const sy = (sec) => py + ph - ((sec - yMin) / (yMax - yMin)) * ph;

    const none = byKey.get(`${cluster}:none`);
    if (!none) throw new Error(`Missing baseline entry ${cluster}:none`);
    const nx = sx(none.totalTokens);
    const ny = sy(none.durationMs / 1000);

    const xGrid = xTicks
      .map(
        (v) => `
        <line x1="${sx(v).toFixed(1)}" y1="${py}" x2="${sx(v).toFixed(1)}" y2="${py + ph}" stroke="${gridColor}" stroke-width="1"/>
        <text x="${sx(v).toFixed(1)}" y="${py + ph + 16}" text-anchor="middle" font-family="${font}" font-size="10" fill="${subtleColor}">${v / 1000}k</text>`
      )
      .join('');

    const yGrid = yTicks
      .map(
        (v) => `
        <line x1="${px}" y1="${sy(v).toFixed(1)}" x2="${px + pw}" y2="${sy(v).toFixed(1)}" stroke="${gridColor}" stroke-width="1"/>
        <text x="${px - 8}" y="${(sy(v) + 3.5).toFixed(1)}" text-anchor="end" font-family="${font}" font-size="10" fill="${subtleColor}">${v}s</text>`
      )
      .join('');

    const pts = labels
      .map(({ name, dx, dy, anchor }) => {
        const e = byKey.get(`${cluster}:${name}`);
        if (!e) throw new Error(`Missing baseline entry ${cluster}:${name}`);
        const cx = sx(e.totalTokens);
        const cy = sy(e.durationMs / 1000);
        const isRc = name === rcName;
        const color = isRc ? rcColor : otherColor;
        const tok = `${(e.totalTokens / 1000).toFixed(1)}k`;
        const sec = `${Math.round(e.durationMs / 1000)}s`;
        return `
        ${isRc ? `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="13" fill="${rcColor}" fill-opacity="0.14"/>` : ''}
        <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${isRc ? 7 : 5.5}" fill="${color}" stroke="${plotBg}" stroke-width="2"/>
        <text x="${(cx + dx).toFixed(1)}" y="${(cy + dy).toFixed(1)}" text-anchor="${anchor}" font-family="${mono}" font-size="11" font-weight="${isRc ? '700' : '500'}" fill="${isRc ? rcColor : t.text}">${escapeXml(name)}</text>
        <text x="${(cx + dx).toFixed(1)}" y="${(cy + dy + 13).toFixed(1)}" text-anchor="${anchor}" font-family="${font}" font-size="9.5" fill="${mutedColor}">${tok} · ${sec}</text>`;
      })
      .join('');

    return `
    <g>
      <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="12" fill="${cardBg}" stroke="${cardBorder}" stroke-width="1.2"/>
      <text x="${x + 20}" y="${y + 27}" font-family="${font}" font-size="13.5" font-weight="600" fill="${t.text}">${escapeXml(title)}</text>
      <text x="${x + 20}" y="${y + 45}" font-family="${font}" font-size="11" fill="${mutedColor}">${escapeXml(subtitle)}</text>

      <!-- Plot area -->
      <rect x="${px}" y="${py}" width="${pw}" height="${ph}" rx="6" fill="${plotBg}" stroke="${gridColor}" stroke-width="1"/>
      ${xGrid}
      ${yGrid}

      <!-- none baseline crosshairs (consistent style across panels) -->
      <line x1="${nx.toFixed(1)}" y1="${py}" x2="${nx.toFixed(1)}" y2="${py + ph}" stroke="${noneColor}" stroke-width="1.2" stroke-dasharray="4 3" stroke-opacity="0.85"/>
      <line x1="${px}" y1="${ny.toFixed(1)}" x2="${px + pw}" y2="${ny.toFixed(1)}" stroke="${noneColor}" stroke-width="1.2" stroke-dasharray="4 3" stroke-opacity="0.85"/>
      <circle cx="${nx.toFixed(1)}" cy="${ny.toFixed(1)}" r="4.5" fill="${plotBg}" stroke="${noneColor}" stroke-width="1.8"/>
      <text x="${(nx + 8).toFixed(1)}" y="${(py + 14).toFixed(1)}" font-family="${font}" font-size="9.5" font-weight="600" fill="${mutedColor}">${escapeXml(noneNote)}</text>

      <text x="${(nx + 8).toFixed(1)}" y="${py + ph - 7}" font-family="${font}" font-size="9" fill="${subtleColor}">↙ faster &amp; cheaper</text>
      <text x="${px + pw / 2}" y="${py + ph + 34}" text-anchor="middle" font-family="${font}" font-size="10.5" fill="${mutedColor}">Total Tokens</text>
      <text x="${x + 16}" y="${py + ph / 2}" text-anchor="middle" font-family="${font}" font-size="10.5" fill="${mutedColor}" transform="rotate(-90 ${x + 16} ${py + ph / 2})">Duration (s)</text>

      ${pts}
    </g>`;
  };

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1136 330" width="1136" height="330" role="img" aria-label="rc-flow C2 and C3 benchmark efficiency scatter charts">
  ${renderPanel({
    x: 2,
    y: 2,
    w: 556,
    h: 306,
    title: 'C2 · TDD Under Pressure (bugfix-race)',
    subtitle: 'All three skills wrote a failing test first; none skipped it',
    xMin: 30000,
    xMax: 51000,
    yMin: 40,
    yMax: 80,
    xTicks: [35000, 40000, 45000, 50000],
    yTicks: [45, 55, 65, 75],
    cluster: 'C2',
    rcName: 'rc-apply',
    noneNote: 'none (32.7k · 49s · skipped test-first)',
    labels: [
      { name: 'rc-apply', dx: -17, dy: -2, anchor: 'end' },
      { name: 'superpowers/tdd', dx: 0, dy: -24, anchor: 'middle' },
      { name: 'pstack/tdd', dx: 12, dy: 2, anchor: 'start' }
    ]
  })}

  ${renderPanel({
    x: 578,
    y: 2,
    w: 556,
    h: 306,
    title: 'C3 · Code Review & Unslop (sloppy-pr-review)',
    subtitle: 'All caught 5/5 seeded defects — efficiency separates them',
    xMin: 20000,
    xMax: 48000,
    yMin: 20,
    yMax: 135,
    xTicks: [25000, 35000, 45000],
    yTicks: [30, 60, 90, 120],
    cluster: 'C3',
    rcName: 'rc-review',
    noneNote: 'none (23.2k · 34s)',
    labels: [
      { name: 'rc-review', dx: 16, dy: -3, anchor: 'start' },
      { name: 'agent-skills/code-review', dx: 0, dy: 22, anchor: 'middle' },
      { name: 'pstack/interrogate', dx: -13, dy: 2, anchor: 'end' }
    ]
  })}

  <text x="6" y="324" font-family="${font}" font-size="10" fill="${subtleColor}">${escapeXml(baseline.tool)} · ${escapeXml(baseline.model)} · N=1 · zoomed axes · source: evals/baselines/gemini-4-neon-medium.json</text>
</svg>
`;
}

const baseline = JSON.parse(fs.readFileSync(baselinePath, 'utf8'));

for (const theme of ['light', 'dark']) {
  const wfPath = path.join(outDir, `workflow-${theme}.svg`);
  const bmPath = path.join(outDir, `benchmark-${theme}.svg`);
  fs.writeFileSync(wfPath, renderWorkflowSvg(theme), 'utf8');
  fs.writeFileSync(bmPath, renderBenchmarkSvg(baseline, theme), 'utf8');
  console.log(`wrote ${path.relative(repoRoot, wfPath)}`);
  console.log(`wrote ${path.relative(repoRoot, bmPath)}`);
}
