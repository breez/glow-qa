#!/usr/bin/env node
/**
 * Fonts in Glow's code, against the list the tester approved (docs/runbook.md,
 * "The font check"). Reads glow-web on GitHub (never a local clone) and
 * the font files glow-app.co serves. No browser, no AI.
 *
 *   node scripts/font-check.mjs record              record the list from main (only on the tester's OK)
 *   node scripts/font-check.mjs check [--results F] compare main with the list
 *   node scripts/font-check.mjs check --ref <sha>   compare another commit (no live files then)
 *
 * On GitHub the list lives in a folder of the reports repo, not in this one:
 *
 *   node scripts/font-check.mjs check --dir D [--out F]   compare main with D/approved.json
 *   node scripts/font-check.mjs approve --dir D           the changes the last check found become the list
 *
 * A check that finds changes leaves them in D/waiting.json, with the list as it
 * would be once approved. --out writes what it found for the run's report.
 *
 * check exits 0 when nothing changed, 1 when something did (printed, one line
 * each), 2 when it could not check. --results writes the run's result for the
 * morning canvas, like a test's.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const QA = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [cmd, ...args] = process.argv.slice(2);
const opt = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : null);
const DIR = opt('--dir');
const FIRST_LIST = path.join(QA, 'docs', 'font-reference.json'); // what a new folder starts from
const LIST = DIR ? path.join(DIR, 'approved.json') : process.env.FONT_LIST || FIRST_LIST; // FONT_LIST: a copy, for trying the check out
const WAITING = DIR && path.join(DIR, 'waiting.json');
const REPO = 'breez/glow-web';
const SITE = 'https://glow-app.co';

function token() {
  // In GitHub Actions the run's own token; on a laptop, git's saved credential.
  if (process.env.GH_TOKEN) return process.env.GH_TOKEN;
  const out = execFileSync('git', ['credential', 'fill'], {
    input: 'protocol=https\nhost=github.com\n\n',
    env: { ...process.env, SSH_ASKPASS: '', GIT_ASKPASS: '', GIT_TERMINAL_PROMPT: '0' },
  }).toString();
  const line = out.split('\n').find((l) => l.startsWith('password='));
  if (!line) throw new Error('No GitHub credential from git credential fill');
  return line.slice('password='.length);
}
let auth;
const headers = () => (auth ??= { Authorization: `Bearer ${token()}`, 'X-GitHub-Api-Version': '2022-11-28' });

async function gh(url) {
  const res = await fetch(`https://api.github.com${url}`, { headers: { ...headers(), Accept: 'application/vnd.github+json' } });
  if (!res.ok) throw new Error(`GitHub answered ${res.status} for ${url}`);
  return res.json();
}

/** The text of many files at one commit, twenty-five to a request (fifty drew 502s). */
async function files(sha, paths) {
  const out = {};
  for (let i = 0; i < paths.length; i += 25) {
    const part = paths.slice(i, i + 25);
    const fields = part.map((p, j) => `f${j}: object(expression: ${JSON.stringify(`${sha}:${p}`)}) { ... on Blob { text } }`);
    const [owner, name] = REPO.split('/');
    const query = `{ repository(owner: "${owner}", name: "${name}") { ${fields.join(' ')} } }`;
    const res = await fetch('https://api.github.com/graphql', {
      method: 'POST',
      headers: { ...headers(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ query }),
    });
    if (!res.ok) throw new Error(`GitHub answered ${res.status} reading files`);
    const body = await res.json();
    if (body.errors) throw new Error(`GitHub: ${body.errors[0].message}`);
    part.forEach((p, j) => (out[p] = body.data.repository[`f${j}`]?.text ?? ''));
  }
  return out;
}

// --- What counts as a font setting --------------------------------------------

// Tailwind classes that set the font, its weight, its size or how numbers are drawn.
// A prefix (sm:, rtl:, hover:) stays part of the class.
const FONT_CLASS = new RegExp(
  '^(font-(mono|sans|display|serif|thin|extralight|light|normal|medium|semibold|bold|extrabold|black|\\[[^\\]]+\\])' +
    '|text-(xs|sm|base|lg|[0-9]?xl|display-[a-z]+|\\[[0-9.]+(px|rem|em)\\])' +
    '|tabular-nums|proportional-nums|lining-nums|oldstyle-nums|slashed-zero|normal-nums)$'
);
const FONT_DECL = /^(font-family|font-weight|font-size|font-style|font-variant-numeric|font-feature-settings|src|unicode-range)$/;

/** Every string in a component that sets a font, with the element it sits on. */
function spotsIn(code) {
  const spots = [];
  const literal = /(["'`])((?:\\.|(?!\1)[^\\])*?)\1/gs;
  for (let m; (m = literal.exec(code)); ) {
    const tokens = m[2]
      .split(/\s+/)
      .map((t) => t.replace(/^!/, ''))
      .filter((t) => t && FONT_CLASS.test(t.split(':').pop()));
    if (!tokens.length) continue;
    // The element: the opening tag the string sits in, if any ("-" for styles kept in code).
    const before = code.slice(Math.max(0, m.index - 800), m.index);
    const open = before.match(/<([A-Za-z][\w.]*)\b[^<>]*$/);
    spots.push({ tag: open ? open[1] : '-', style: [...new Set(tokens)].sort().join(' ') });
  }
  const inline = /\b(fontFamily|fontWeight|fontSize|fontVariantNumeric)\s*:\s*([^,}\n]+)/g;
  for (let m; (m = inline.exec(code)); ) {
    const before = code.slice(Math.max(0, m.index - 800), m.index);
    const open = before.match(/<([A-Za-z][\w.]*)\b[^<>]*$/);
    spots.push({ tag: open ? open[1] : '-', style: `style:${m[1]}=${m[2].trim()}` });
  }
  return spots;
}

/** The stylesheet's font settings: each rule (inside @media, @theme…) with its font lines. */
function stylesheet(css) {
  css = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = {};
  const vars = {};
  const faces = [];
  // One level per open block: its selector and the font lines read so far. Lines
  // can sit before a nested block (@keyframes inside @theme), so they are read
  // whenever a block opens or closes.
  const stack = [{ sel: '', decls: {} }];
  const take = (text, level) => {
    for (const d of text.split(';')) {
      const i = d.indexOf(':');
      if (i < 0) continue;
      const prop = d.slice(0, i).trim();
      const value = d.slice(i + 1).trim().replace(/\s+/g, ' ');
      if (/^--(font|text)-/.test(prop)) vars[prop] = value;
      else if (FONT_DECL.test(prop)) level.decls[prop] = value;
    }
  };
  let buf = '';
  for (const ch of css) {
    if (ch === '{') {
      const cut = buf.lastIndexOf(';');
      take(buf.slice(0, cut + 1), stack[stack.length - 1]);
      stack.push({ sel: buf.slice(cut + 1).trim().replace(/\s+/g, ' '), decls: {} });
      buf = '';
    } else if (ch === '}') {
      const level = stack.pop();
      take(buf, level);
      const decls = level.decls;
      if (level.sel === '@font-face') {
        // The file without the package's folders; the hash Vite adds is not in the code.
        decls.src = (decls.src || '').replace(/url\(['"]?[^'")]*\/([^/'")]+)['"]?\)/g, '$1');
        faces.push(decls);
      } else {
        delete decls.src;
        delete decls['unicode-range'];
        const where = [...stack.slice(1).map((s) => s.sel), level.sel].join(' > ');
        if (Object.keys(decls).length) rules[where] = { ...(rules[where] || {}), ...decls };
      }
      buf = '';
    } else buf += ch;
  }
  return { rules, vars, faces };
}

/** The font files glow-app.co serves, and whether each one loads. */
async function liveFiles() {
  const page = await (await fetch(SITE)).text();
  const sheets = [...new Set(page.match(/\/?assets\/[^"']+\.css/g) || [])];
  if (!sheets.length) throw new Error(`${SITE} served no stylesheet`);
  const out = {};
  for (const s of sheets) {
    const css = await (await fetch(`${SITE}/${s.replace(/^\//, '')}`)).text();
    for (const [, u] of css.matchAll(/url\(["']?([^"')]+\.woff2)["']?\)/g)) {
      const full = u.startsWith('http') ? u : `${SITE}${u.startsWith('/') ? '' : '/assets/'}${u}`;
      const res = await fetch(full, { method: 'HEAD' });
      out[path.basename(u).replace(/-[\w-]{8}\.woff2$/, '').replace(/\.woff2$/, '')] = res.status;
    }
  }
  return out;
}

async function read(ref) {
  const commit = await gh(`/repos/${REPO}/commits/${ref}`);
  const sha = commit.sha;
  const tree = await gh(`/repos/${REPO}/git/trees/${sha}?recursive=1`);
  const paths = tree.tree
    .filter((t) => t.type === 'blob' && /^src\/.*\.(tsx|ts|css)$/.test(t.path) && !/\.test\.|\.spec\.|__tests__/.test(t.path))
    .map((t) => t.path);
  const text = await files(sha, [...paths, 'package.json']);
  const packages = Object.fromEntries(
    Object.entries({ ...JSON.parse(text['package.json']).dependencies, ...JSON.parse(text['package.json']).devDependencies })
      .filter(([n]) => /fontsource|font/.test(n))
  );
  const css = { rules: {}, vars: {}, faces: [] };
  const spots = {};
  for (const p of paths) {
    if (p.endsWith('.css')) {
      const s = stylesheet(text[p]);
      for (const [k, v] of Object.entries(s.rules)) css.rules[`${p} ${k}`] = v;
      Object.assign(css.vars, s.vars);
      css.faces.push(...s.faces.map((f) => ({ file: p, ...f })));
    } else {
      const found = spotsIn(text[p]);
      if (found.length) spots[p] = found;
    }
  }
  return { commit: sha.slice(0, 7), date: commit.commit.committer.date, packages, css, spots };
}

// --- Comparing ------------------------------------------------------------------

const SIZES = { xs: 12, sm: 14, base: 16, lg: 18, xl: 20, '2xl': 24, '3xl': 30, '4xl': 36, '5xl': 48, '6xl': 60, '7xl': 72, '8xl': 96, '9xl': 128 };
const FONTS = { mono: 'JetBrains Mono', sans: 'Plus Jakarta Sans', display: 'Plus Jakarta Sans' };
/** A style in words: "font-bold font-mono text-sm" is "JetBrains Mono, bold, 14px". */
function styleWords(style) {
  if (style.startsWith('style:')) return style.slice(6).replace('=', ' ');
  const word = (cls) => {
    const parts = cls.split(':');
    const [, group, value] = parts.pop().match(/^(font|text)-(.+)$/) || [];
    const said = !group ? cls.split(':').pop() : group === 'font' ? FONTS[value] || value : SIZES[value] ? `${SIZES[value]}px` : value.replace(/^\[(.+)\]$/, '$1');
    return !parts.length ? said : /^(sm|md|lg|xl|2xl)$/.test(parts.join(':')) ? `${said} on wider screens` : `${said} (${parts.join(' ')})`;
  };
  const rank = (w) => (Object.values(FONTS).some((f) => w.startsWith(f)) ? 0 : /^[0-9]/.test(w) ? 2 : 1);
  return [...new Set(style.split(' ').map(word))].sort((a, b) => rank(a) - rank(b)).join(', ');
}
/** The screen a file draws: "src/components/PaymentDetailsDialog.tsx" is "Payment details dialog". */
const screen = (file) =>
  path.basename(file).replace(/\.\w+$/, '').replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/ [A-Z](?=[a-z])/g, (c) => c.toLowerCase());
const element = (tag) =>
  /button/i.test(tag) ? 'button' : /^h\d$|header|title/i.test(tag) ? 'title' : tag === 'label' ? 'label' : 'text';
/** A rule's settings in words; with another version of it, only those that differ. */
const declWords = (d, other = {}) =>
  Object.entries(d).filter(([k, v]) => other[k] !== v).map(([k, v]) => `${k.replace(/-/g, ' ')} ${v}`).join(', ') || 'not set';
/** One line for the log, with the file a change is in. */
const line = (c) => (c.file ? `${c.text} (${c.file})` : c.text);

const kind = (tag) => (/button/i.test(tag) ? 'button' : 'text');
// A font file declaration is the same only when every setting of it is.
const faceKey = (f) => JSON.stringify(Object.keys(f).sort().map((k) => [k, f[k]]));
const faceWords = (f) =>
  `${(f['font-family'] || '?').replace(/['"]/g, '')}, weight ${(f['font-weight'] || '?').replace(' ', ' to ')}, file ${(f.src || '?').replace(/ format\([^)]*\)/g, '')}`;

function compare(list, now, live) {
  const changes = [];
  const out = { push: (text, file) => changes.push(file ? { text, file } : { text }) };
  // The font packages Glow installs
  for (const n of new Set([...Object.keys(list.packages), ...Object.keys(now.packages)]))
    if (list.packages[n] !== now.packages[n]) out.push(`Font package ${n}: ${list.packages[n] || 'not there'} → ${now.packages[n] || 'removed'}`);
  // The font files: declared, and served
  const a = new Map(list.css.faces.map((f) => [faceKey(f), f]));
  const b = new Map(now.css.faces.map((f) => [faceKey(f), f]));
  for (const [k, f] of a) if (!b.has(k)) out.push(`Font file removed: ${faceWords(f)}`);
  for (const [k, f] of b) if (!a.has(k)) out.push(`Font file added: ${faceWords(f)}`);
  if (live) {
    for (const [f, status] of Object.entries(live)) if (status !== 200) out.push(`Font file does not load on glow-app.co (${status}): ${f}`);
    for (const f of list.live || []) if (!(f in live)) out.push(`Font file no longer served on glow-app.co: ${f}`);
    for (const f of Object.keys(live)) if (!(list.live || []).includes(f)) out.push(`New font file served on glow-app.co: ${f}`);
  }
  // The theme's fonts and sizes
  for (const v of new Set([...Object.keys(list.css.vars), ...Object.keys(now.css.vars)]))
    if (list.css.vars[v] !== now.css.vars[v]) out.push(`Theme ${v}: ${list.css.vars[v] || 'not there'} → ${now.css.vars[v] || 'removed'}`);
  // Stylesheet rules
  for (const r of new Set([...Object.keys(list.css.rules), ...Object.keys(now.css.rules)])) {
    const x = JSON.stringify(list.css.rules[r] || null), y = JSON.stringify(now.css.rules[r] || null);
    if (x === y) continue;
    const [, file, rule] = r.match(/^(\S+) (.*)$/);
    if (!list.css.rules[r]) out.push(`Stylesheet, new rule ${rule}: ${declWords(now.css.rules[r])}`, file);
    else if (now.css.rules[r]) out.push(`Stylesheet, ${rule}: ${declWords(list.css.rules[r], now.css.rules[r])} → ${declWords(now.css.rules[r], list.css.rules[r])}`, file);
  }
  // Components: each file's font settings, element by element
  const known = { button: new Map(), text: new Map() };
  for (const s of Object.values(list.spots).flat()) known[kind(s.tag)].set(s.style, (known[kind(s.tag)].get(s.style) || 0) + 1);
  const common = (k) => [...known[k].entries()].sort((x, y) => y[1] - x[1]).slice(0, 3).map(([s]) => styleWords(s)).join('; ');
  for (const file of Object.keys(now.spots)) {
    const was = [...(list.spots[file] || [])];
    const added = [];
    for (const s of now.spots[file]) {
      const i = was.findIndex((w) => w.tag === s.tag && w.style === s.style);
      if (i >= 0) was.splice(i, 1);
      else added.push(s);
    }
    for (const s of added) {
      const i = was.findIndex((w) => w.tag === s.tag);
      if (i >= 0) {
        out.push(`${screen(file)}, ${element(s.tag)}: ${styleWords(was[i].style)} → ${styleWords(s.style)}`, file);
        was.splice(i, 1);
      } else if (known[kind(s.tag)].has(s.style)) {
        continue; // a new element styled like others of its kind
      } else if (known.button.has(s.style) || known.text.has(s.style)) {
        out.push(`${screen(file)}, new ${element(s.tag)}: ${styleWords(s.style)}. ${kind(s.tag) === 'button' ? 'Buttons' : 'Texts'} mostly use ${common(kind(s.tag))}`, file);
      } else {
        out.push(`${screen(file)}, new ${element(s.tag)}: ${styleWords(s.style)}, a style never used before`, file);
      }
    }
  }
  return changes;
}

// --- Commands -------------------------------------------------------------------

const today = () => new Date().toISOString().slice(0, 10);
const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));
const save = (file, data) => {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(data, null, 1) + '\n');
};
const forReport = (found) => opt('--out') && save(opt('--out'), found);

try {
  if (cmd === 'record') {
    const now = await read('main');
    const live = await liveFiles();
    const bad = Object.entries(live).filter(([, s]) => s !== 200);
    if (bad.length) throw new Error(`not recorded: font files that do not load on glow-app.co: ${bad.map(([f]) => f).join(', ')}`);
    writeFileSync(LIST, JSON.stringify({ recorded: new Date().toISOString().slice(0, 10), ...now, live: Object.keys(live).sort() }, null, 1) + '\n');
    const n = Object.values(now.spots).flat().length;
    console.log(`Recorded from glow-web ${now.commit}: ${now.css.faces.length} font files (${Object.keys(live).length} served), ` +
      `${Object.keys(now.css.vars).length} theme settings, ${Object.keys(now.css.rules).length} stylesheet rules, ` +
      `${n} places in ${Object.keys(now.spots).length} components.`);
  } else if (cmd === 'check') {
    const from = DIR && !existsSync(LIST) ? FIRST_LIST : LIST;
    if (!existsSync(from)) throw new Error('no approved list yet (docs/font-reference.json)');
    const list = readJson(from);
    const ref = opt('--ref') || 'main';
    const now = await read(ref);
    const live = ref === 'main' ? await liveFiles() : null;
    const changes = compare(list, now, live);
    console.log(`FONT CHECK: glow-web ${now.commit} (${now.date.slice(0, 10)}) against the list recorded ${list.recorded} (${list.commit})`);
    console.log(changes.length ? `${changes.length} change${changes.length === 1 ? '' : 's'}:\n${changes.map((c) => `- ${line(c)}`).join('\n')}` : 'No changes.');
    const results = opt('--results');
    if (results)
      writeFileSync(results, JSON.stringify([{ id: 'FONTS', title: "Fonts in Glow's code", group: 'Fonts', project: 'fonts',
        status: changes.length ? 'failed' : 'passed', ms: 0 }], null, 1) + '\n');
    if (DIR && ref === 'main') {
      // Each change keeps the day it was first seen, until it is approved or gone.
      const before = existsSync(WAITING) ? readJson(WAITING).changes : [];
      for (const c of changes) c.since = before.find((b) => line(b) === line(c))?.since ?? today();
      if (changes.length) {
        const broken = Object.keys(live).filter((f) => live[f] !== 200);
        save(WAITING, { changes, broken, list: { ...now, live: Object.keys(live).sort() } });
      } else rmSync(WAITING, { force: true });
    }
    forReport({ changes });
    // A morning with no changes brings the list up to date by itself (the tester,
    // 2026-11-26): new places that passed their kind's style join it, so a later
    // change to one of them is caught too. "recorded" stays the day the tester approved.
    if (!changes.length && ref === 'main') {
      const was = Object.values(list.spots).flat().length;
      const n = Object.values(now.spots).flat().length;
      save(LIST, { ...list, ...now, recorded: list.recorded, updated: today(), live: Object.keys(live).sort() });
      if (now.commit !== list.commit) console.log(`List brought up to date with glow-web ${now.commit}: ${n} places (was ${was}).`);
    }
    process.exitCode = changes.length ? 1 : 0;
  } else if (cmd === 'approve' && DIR) {
    if (!existsSync(WAITING)) console.log('No font change waits for approval.');
    else {
      const { changes, broken, list } = readJson(WAITING);
      if (broken.length) throw new Error(`font files that do not load on glow-app.co: ${broken.join(', ')}`);
      save(LIST, { recorded: today(), ...list });
      rmSync(WAITING);
      console.log(`Approved, as of glow-web ${list.commit}:\n${changes.map((c) => `- ${line(c)}`).join('\n')}`);
    }
  } else {
    console.log('Usage: node scripts/font-check.mjs record | check [--dir <folder>] [--out <file>] [--results <file>] [--ref <sha>] | approve --dir <folder>');
    process.exitCode = 2;
  }
} catch (e) {
  console.log(`FONT CHECK could not ${cmd === 'approve' ? 'approve' : 'run'}: ${e.message}`);
  if (cmd === 'check') forReport({ changes: [], error: e.message.split('\n')[0] });
  process.exitCode = 2;
}
