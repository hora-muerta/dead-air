// Markup and CSS example tests for the Radio_UI (haunted-radio-ui task 12.3). `index.html` and `style.css` are read as
// text and scanned with a small tag parser and a small rule parser (no browser, no DOM library), so attribute order,
// quoting style and whitespace do not matter. Every check is a pure function that returns a list of problems. Each one
// runs on the real file (expect none) and on broken copies (expect some), so a check that can never fail is caught.
// The Radio_UI source scanner lives in test/radio-ui-scanner.ts (task 16.1); its examples and Property 22 (its property
// test, task 16.2) are at the end of this file.
import { existsSync, readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { CREDITS_BACKGROUND_IDS } from '../src/player/inert.ts';
import { BROWSER_ADAPTERS, REPOSITORY_LINK, blankComments, commentSpans, radioUiFiles, scanRadioUi } from './radio-ui-scanner.ts';

const read = (path: string): string => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').replace(/\r\n?/g, '\n');
const HTML = read('index.html');
const CSS = read('src/player/style.css');
const STATIONS: readonly string[] = ['tower', 'maze', 'booth'];

// ---------------------------------------------------------------------------------------------------------------------
// HTML: a tag scanner that builds an element tree with source offsets.

interface El {
  tag: string;
  attrs: Map<string, string>;
  parent: El | null;
  children: El[];
  start: number; // offset of the start tag's '<'
  openEnd: number; // offset just after the start tag
  end: number; // offset just after the end tag (openEnd for void elements)
}
interface Doc { all: El[]; src: string }

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const RAW_TEXT = new Set(['script', 'style', 'textarea', 'title']);
const TAG = /<(\/?)([A-Za-z][\w-]*)((?:\s+[^\s"'>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*\/?>/g;
const ATTR = /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;

function parseHtml(input: string): Doc {
  const src = input.replace(/<!--[\s\S]*?-->/g, (c) => ' '.repeat(c.length)); // blank comments, keep offsets
  const root: El = { tag: '#root', attrs: new Map(), parent: null, children: [], start: 0, openEnd: 0, end: src.length };
  const all: El[] = [];
  let cur = root;
  const re = new RegExp(TAG.source, 'g');
  for (let m = re.exec(src); m !== null; m = re.exec(src)) {
    const [raw, slash = '', name = '', attrText = ''] = m;
    const tag = name.toLowerCase();
    if (slash === '/') {
      let open: El | null = cur;
      while (open !== null && open !== root && open.tag !== tag) open = open.parent;
      if (open === null || open === root) throw new Error(`stray </${tag}> at offset ${m.index}`);
      for (let k: El | null = cur; k !== null && k !== open; k = k.parent) k.end = m.index; // implicitly closed
      open.end = m.index + raw.length;
      cur = open.parent ?? root;
      continue;
    }
    const attrs = new Map<string, string>();
    const ar = new RegExp(ATTR.source, 'g');
    for (let a = ar.exec(attrText); a !== null; a = ar.exec(attrText)) {
      const key = (a[1] ?? '').toLowerCase();
      if (!attrs.has(key)) attrs.set(key, a[2] ?? a[3] ?? a[4] ?? '');
    }
    const el: El = { tag, attrs, parent: cur, children: [], start: m.index, openEnd: m.index + raw.length, end: m.index + raw.length };
    cur.children.push(el);
    all.push(el);
    if (VOID.has(tag)) continue;
    cur = el;
    if (RAW_TEXT.has(tag)) {
      const close = src.toLowerCase().indexOf(`</${tag}`, re.lastIndex);
      if (close === -1) throw new Error(`<${tag}> is never closed`);
      re.lastIndex = close;
    }
  }
  if (cur !== root) throw new Error(`<${cur.tag}> is never closed`);
  return { all, src };
}

const attr = (e: El, name: string): string | undefined => e.attrs.get(name);
const has = (e: El, name: string): boolean => e.attrs.has(name);
const lower = (v: string | undefined): string => (v ?? '').trim().toLowerCase();
const classes = (e: El): string[] => (attr(e, 'class') ?? '').split(/\s+/).filter((c) => c !== '');
const byId = (d: Doc, id: string): El | undefined => d.all.find((e) => attr(e, 'id') === id);
const label = (e: El): string => `<${e.tag}${has(e, 'id') ? `#${attr(e, 'id')}` : ''}${classes(e).map((c) => `.${c}`).join('')}>`;
function within(e: El, ancestor: El): boolean {
  for (let p = e.parent; p !== null; p = p.parent) if (p === ancestor) return true;
  return false;
}
const descendants = (d: Doc, ancestor: El): El[] => d.all.filter((e) => within(e, ancestor));

/** Focusable at all (by Tab or by script), following the HTML focusable-area rules for the elements used here. */
function focusable(e: El): boolean {
  if (has(e, 'disabled')) return false;
  if (/^\s*-?\d+\s*$/.test(attr(e, 'tabindex') ?? '')) return true;
  switch (e.tag) {
    case 'a': case 'area': return has(e, 'href');
    case 'button': case 'select': case 'textarea': case 'iframe': return true;
    case 'input': return lower(attr(e, 'type')) !== 'hidden';
    case 'summary': return e.parent?.tag === 'details';
    default: return has(e, 'contenteditable');
  }
}

/** Skip link is the first focusable element and points at an element id; no positive tabindex reorders Tab (R8.7). */
function skipLinkFirst(d: Doc): string[] {
  const bad: string[] = [];
  const first = d.all.find(focusable);
  if (first === undefined || first.tag !== 'a' || attr(first, 'id') !== 'skip') {
    bad.push(`first focusable element is ${first === undefined ? 'missing' : label(first)}, not a#skip`);
  }
  const skip = byId(d, 'skip');
  const href = skip === undefined ? '' : attr(skip, 'href') ?? '';
  if (!/^#./.test(href) || byId(d, href.slice(1)) === undefined) bad.push(`a#skip href "${href}" does not point at an element id`);
  for (const e of d.all) if (Number(attr(e, 'tabindex')) > 0) bad.push(`${label(e)} has a positive tabindex`);
  return bad;
}

/** One polite live region, #status; no assertive region, no role=alert; #caption is not live (R8.2). */
function singleLiveRegion(d: Doc): string[] {
  const bad: string[] = [];
  const live = d.all.filter((e) => has(e, 'aria-live'));
  if (live.length !== 1) bad.push(`expected exactly one aria-live element, found ${live.length}: ${live.map(label).join(', ')}`);
  for (const e of live) {
    if (attr(e, 'id') !== 'status' || lower(attr(e, 'aria-live')) !== 'polite') bad.push(`${label(e)} has aria-live="${attr(e, 'aria-live')}"; only #status, polite`);
  }
  if (byId(d, 'status') === undefined) bad.push('#status is missing');
  for (const e of d.all) {
    if (lower(attr(e, 'aria-live')) === 'assertive') bad.push(`${label(e)} is aria-live="assertive"`);
    if (lower(attr(e, 'role')).split(/\s+/).includes('alert')) bad.push(`${label(e)} has role="alert"`);
  }
  const caption = byId(d, 'caption');
  if (caption === undefined) bad.push('#caption is missing');
  else if (has(caption, 'aria-live')) bad.push('#caption has aria-live');
  return bad;
}

/** Dial: a fieldset with a legend first and three native radios named station, in frequency order (R2.1, R2.2). */
function dialMarkup(d: Doc): string[] {
  const bad: string[] = [];
  const dials = d.all.filter((e) => classes(e).includes('dial'));
  const dial = dials[0];
  if (dials.length !== 1 || dial === undefined) return [`expected one .dial element, found ${dials.length}`];
  if (dial.tag !== 'fieldset') bad.push(`.dial is <${dial.tag}>, not <fieldset>`);
  if (!STATIONS.includes(attr(dial, 'data-station') ?? '')) bad.push(`.dial data-station="${attr(dial, 'data-station')}" is not a Station id`);
  const legend = dial.children[0];
  if (legend === undefined || legend.tag !== 'legend') bad.push('the first child of the Dial is not a <legend>');
  else if (attr(legend, 'id') !== 'dial-label') bad.push(`the Dial legend id is "${attr(legend, 'id')}", not dial-label`);
  const radios = descendants(d, dial).filter((e) => e.tag === 'input' && lower(attr(e, 'type')) === 'radio');
  const values = radios.map((r) => attr(r, 'value') ?? '');
  if (values.join() !== STATIONS.join()) bad.push(`Dial radios are [${values.join(', ')}], expected [${STATIONS.join(', ')}]`);
  for (const r of radios) {
    if (attr(r, 'name') !== 'station') bad.push(`${label(r)} name="${attr(r, 'name')}", expected station`);
    if (attr(r, 'id') !== `dial-${attr(r, 'value')}`) bad.push(`${label(r)} id does not match value "${attr(r, 'value')}"`);
    const labelled = r.parent?.tag === 'label' || d.all.some((l) => l.tag === 'label' && attr(l, 'for') === attr(r, 'id'));
    if (!labelled) bad.push(`${label(r)} has no <label>`);
  }
  const checked = radios.filter((r) => has(r, 'checked'));
  const on = checked[0];
  if (checked.length !== 1 || on === undefined || attr(on, 'value') !== attr(dial, 'data-station')) {
    bad.push('exactly one Dial radio must be checked, matching the Dial data-station');
  }
  const strays = d.all.filter((e) => e.tag === 'input' && attr(e, 'name') === 'station' && !radios.includes(e));
  if (strays.length > 0) bad.push(`inputs named station outside the Dial: ${strays.map(label).join(', ')}`);
  return bad;
}

/** Needle and visualizer canvas are hidden from assistive technology and out of the Tab order (R2.14, R5.4). */
function decorativeHidden(d: Doc): string[] {
  const bad: string[] = [];
  const needles = d.all.filter((e) => classes(e).includes('needle'));
  if (needles.length !== 1) bad.push(`expected one .needle, found ${needles.length}`);
  for (const n of needles) {
    if (attr(n, 'aria-hidden') !== 'true') bad.push(`${label(n)} is not aria-hidden="true"`);
    if (focusable(n) || descendants(d, n).some(focusable)) bad.push(`${label(n)} is or holds a focusable element`);
  }
  const canvases = d.all.filter((e) => e.tag === 'canvas');
  const canvas = canvases[0];
  if (canvases.length !== 1 || canvas === undefined || !classes(canvas).includes('radar')) bad.push('expected one canvas.radar');
  for (const c of canvases) {
    if (attr(c, 'aria-hidden') !== 'true') bad.push(`${label(c)} is not aria-hidden="true"`);
    if (lower(attr(c, 'tabindex')) !== '-1') bad.push(`${label(c)} tabindex is "${attr(c, 'tabindex')}", expected -1`);
  }
  return bad;
}

/** The speech recognition privacy line comes before both start buttons in the Notice_Screen (R10.4). */
function privacyBeforeStart(d: Doc): string[] {
  const notice = byId(d, 'notice');
  const voice = byId(d, 'notice-voice');
  if (notice === undefined || voice === undefined) return ['#notice or #notice-voice is missing'];
  const bad: string[] = [];
  if (!within(voice, notice)) bad.push('#notice-voice is outside #notice');
  for (const id of ['start-binaural', 'start-stereo']) {
    const b = byId(d, id);
    if (b === undefined || b.tag !== 'button') bad.push(`button#${id} is missing`);
    else if (!within(b, notice)) bad.push(`#${id} is outside #notice`);
    else if (voice.start > b.start) bad.push(`#notice-voice comes after #${id}`);
  }
  return bad;
}

/** The Notice_Screen has exactly two form fields, name and city, text inputs with maxlength 40 and a label (R10.5). */
function profileFields(d: Doc): string[] {
  const notice = byId(d, 'notice');
  if (notice === undefined) return ['#notice is missing'];
  const bad: string[] = [];
  const fields = descendants(d, notice).filter((e) => ['input', 'textarea', 'select'].includes(e.tag));
  const ids = fields.map((f) => attr(f, 'id') ?? '?');
  if (ids.join() !== 'p-name,p-city') bad.push(`Notice_Screen fields are [${ids.join(', ')}], expected [p-name, p-city]`);
  for (const f of fields) {
    if (f.tag !== 'input' || lower(attr(f, 'type') ?? 'text') !== 'text') bad.push(`${label(f)} is not a text input`);
    if (attr(f, 'maxlength')?.trim() !== '40') bad.push(`${label(f)} maxlength is "${attr(f, 'maxlength')}", expected 40`);
    if (!descendants(d, notice).some((l) => l.tag === 'label' && attr(l, 'for') === attr(f, 'id'))) bad.push(`${label(f)} has no label`);
  }
  return bad;
}

/** Credits_Screen: dialog named by its heading, Credit_Line paragraph directly followed by the Repository_Link, close button (R13.4, R13.7). */
function creditsScreen(d: Doc): string[] {
  const c = byId(d, 'credits');
  if (c === undefined) return ['#credits is missing'];
  const bad: string[] = [];
  if (c.tag !== 'section') bad.push(`#credits is <${c.tag}>, not <section>`);
  if (lower(attr(c, 'role')) !== 'dialog') bad.push(`#credits role is "${attr(c, 'role')}", expected dialog`);
  if (attr(c, 'aria-labelledby') !== 'credits-title') bad.push(`#credits aria-labelledby is "${attr(c, 'aria-labelledby')}", expected credits-title`);
  const title = byId(d, 'credits-title');
  if (title === undefined || !/^h[1-6]$/.test(title.tag) || !within(title, c)) bad.push('#credits-title is not a heading inside #credits');
  const line = byId(d, 'credits-line');
  const repo = byId(d, 'credits-repo');
  if (line === undefined || line.tag !== 'p' || !within(line, c)) bad.push('p#credits-line is not inside #credits');
  if (repo === undefined || repo.tag !== 'a' || !within(repo, c)) bad.push('a#credits-repo is not inside #credits');
  if (line !== undefined && repo !== undefined) {
    const siblings = line.parent?.children ?? [];
    if (siblings[siblings.indexOf(line) + 1] !== repo) bad.push('#credits-repo is not the next element after #credits-line');
    else if (d.src.slice(line.end, repo.start).trim() !== '') bad.push('text sits between #credits-line and #credits-repo');
  }
  const close = byId(d, 'credits-close');
  if (close === undefined || close.tag !== 'button' || !within(close, c)) bad.push('button#credits-close is not inside #credits');
  else if (lower(attr(close, 'type')) !== 'button') bad.push('#credits-close is not type="button"');
  return bad;
}

/** The Credits_Screen opens from a native button on the Notice_Screen and on the radio (R13.12). */
function creditsOpeners(d: Doc): string[] {
  const bad: string[] = [];
  for (const [id, home] of [['btn-credits-notice', 'notice'], ['btn-credits-radio', 'radio']] as const) {
    const b = byId(d, id);
    const h = byId(d, home);
    if (b === undefined || b.tag !== 'button') bad.push(`button#${id} is missing`);
    else if (h === undefined || !within(b, h)) bad.push(`#${id} is outside #${home}`);
    else if (lower(attr(b, 'type')) !== 'button') bad.push(`#${id} is not type="button"`);
  }
  return bad;
}

/** Elements that render nothing, so they need no inert while the Credits_Screen is open. */
const NOT_RENDERED = new Set(['head', 'script', 'template']);

/**
 * The ids main.ts makes inert while the Credits_Screen is open (Open Question 9) all exist, none is #credits, inside
 * it or one of its ancestors, and together they cover every rendered sibling of #credits and of its ancestors.
 */
function creditsBackground(d: Doc, ids: readonly string[] = CREDITS_BACKGROUND_IDS): string[] {
  const c = byId(d, 'credits');
  if (c === undefined) return ['#credits is missing'];
  const bad: string[] = [];
  for (const id of ids) {
    const e = byId(d, id);
    if (e === undefined) bad.push(`#${id} is listed but missing`);
    else if (e === c) bad.push('#credits itself is listed');
    else if (within(c, e)) bad.push(`#${id} is an ancestor of #credits`);
    else if (within(e, c)) bad.push(`#${id} is inside #credits`);
  }
  for (let on: El | null = c; on?.parent; on = on.parent) {
    for (const sib of on.parent.children) {
      if (sib === on || NOT_RENDERED.has(sib.tag)) continue;
      if (!ids.includes(attr(sib, 'id') ?? '')) bad.push(`${label(sib)} beside #credits or an ancestor is not made inert`);
    }
  }
  return bad;
}

/** No inline <style>, no style attribute, no on… handler attribute: the CSP allows only 'self' (R12.4). */
function noInlineCode(d: Doc): string[] {
  const bad: string[] = [];
  for (const e of d.all) {
    if (e.tag === 'style') bad.push('inline <style> element');
    for (const key of e.attrs.keys()) {
      if (key === 'style') bad.push(`${label(e)} has a style attribute`);
      if (key.startsWith('on')) bad.push(`${label(e)} has a ${key} handler attribute`);
    }
    const tagText = d.src.slice(e.start, e.openEnd);
    if (/\sstyle\s*=/i.test(tagText) && !has(e, 'style')) bad.push(`${label(e)} start tag holds style=`);
    if (/\son[a-z]+\s*=/i.test(tagText) && ![...e.attrs.keys()].some((k) => k.startsWith('on'))) bad.push(`${label(e)} start tag holds on…=`);
  }
  return bad;
}

/** No progress element and no progressbar role: the Static_Cue is the only loading indicator (R3.2). */
function noProgressMarkup(d: Doc): string[] {
  return d.all
    .filter((e) => e.tag === 'progress' || lower(attr(e, 'role')).split(/\s+/).includes('progressbar'))
    .map((e) => `${label(e)} is a progress indicator`);
}

// ---------------------------------------------------------------------------------------------------------------------
// CSS: a rule scanner (comments removed, @media and @keyframes kept apart).

interface Rule { selectors: string[]; decls: Map<string, string>; media: string | null }
interface Sheet { rules: Rule[]; keyframes: Map<string, string>; media: string[] }

/** Top-level `prelude { body }` blocks of a CSS text, with nested braces kept inside the body. */
function blocks(css: string): { prelude: string; body: string }[] {
  const out: { prelude: string; body: string }[] = [];
  let start = 0;
  for (let i = 0; i < css.length; i++) {
    if (css[i] === ';') start = i + 1; // a block-less statement such as @import
    if (css[i] !== '{') continue;
    let depth = 1;
    let j = i + 1;
    for (; j < css.length && depth > 0; j++) depth += css[j] === '{' ? 1 : css[j] === '}' ? -1 : 0;
    if (depth !== 0) throw new Error(`unbalanced braces after "${css.slice(start, i).trim()}"`);
    out.push({ prelude: css.slice(start, i).trim(), body: css.slice(i + 1, j - 1) });
    i = j - 1;
    start = j;
  }
  return out;
}

/** Splits on `sep` outside parentheses and brackets. */
function splitTop(text: string, sep: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '(' || ch === '[') depth++;
    else if (ch === ')' || ch === ']') depth--;
    else if (ch === sep && depth === 0) { parts.push(text.slice(from, i)); from = i + 1; }
  }
  parts.push(text.slice(from));
  return parts.map((p) => p.trim()).filter((p) => p !== '');
}

function declarations(body: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const part of splitTop(body, ';')) {
    const colon = part.indexOf(':');
    if (colon > 0) map.set(part.slice(0, colon).trim().toLowerCase(), part.slice(colon + 1).trim().replace(/\s+/g, ' '));
  }
  return map;
}

/** One spelling per selector: single spaces, spaced child combinator, attribute values in double quotes. */
const normSelector = (s: string): string =>
  s.trim().replace(/\s+/g, ' ').replace(/\s*>\s*/g, ' > ')
    .replace(/\[\s*([\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\]\s]*))\s*\]/g, (_m, n: string, a?: string, b?: string, c?: string) => `[${n}="${a ?? b ?? c ?? ''}"]`);

function parseCss(input: string): Sheet {
  const sheet: Sheet = { rules: [], keyframes: new Map(), media: [] };
  const walk = (text: string, media: string | null): void => {
    for (const b of blocks(text)) {
      const at = /^@([\w-]+)\s*([\s\S]*)$/.exec(b.prelude);
      if (at !== null) {
        const kind = (at[1] ?? '').toLowerCase();
        const rest = (at[2] ?? '').trim().replace(/\s+/g, ' ');
        if (kind === 'media') { sheet.media.push(rest); walk(b.body, rest); }
        else if (kind.endsWith('keyframes')) sheet.keyframes.set(rest, b.body);
        else if (kind === 'supports' || kind === 'layer') walk(b.body, media);
        continue;
      }
      sheet.rules.push({ selectors: splitTop(b.prelude, ',').map(normSelector), decls: declarations(b.body), media });
    }
  };
  walk(input.replace(/\/\*[\s\S]*?\*\//g, ' '), null);
  return sheet;
}

const bare = (v: string | undefined): string => (v ?? '').replace(/\s*!important\s*$/i, '').trim();
const isImportant = (v: string | undefined): boolean => /!important\s*$/i.test(v ?? '');
function timeMs(t: string): number | null {
  const m = /^(-?\d*\.?\d+)(ms|s)$/i.exec(t.trim());
  return m === null ? null : Number(m[1]) * (lower(m[2]) === 's' ? 1000 : 1);
}

/** Exactly one `prefers-reduced-motion: reduce` block, and it stops every animation and transition on every element (R7.1, R7.6). */
function reducedMotionBlock(s: Sheet): string[] {
  const queries = s.media.filter((q) => /prefers-reduced-motion\s*:\s*reduce/i.test(q));
  if (queries.length !== 1) return [`expected one prefers-reduced-motion: reduce block, found ${queries.length}`];
  const global = s.rules.find((r) => r.media === queries[0] && ['*', '*::before', '*::after'].every((x) => r.selectors.includes(x)));
  if (global === undefined) return ['the reduced-motion block has no rule for *, *::before, *::after'];
  const bad: string[] = [];
  const animOff = ['animation', 'animation-name'].some((k) => lower(bare(global.decls.get(k))) === 'none' && isImportant(global.decls.get(k)))
    || (timeMs(bare(global.decls.get('animation-duration'))) === 0 && isImportant(global.decls.get('animation-duration')));
  if (!animOff) bad.push('the global reduced-motion rule does not set animation: none !important');
  const tr = global.decls.get('transition-duration');
  const trOff = (timeMs(bare(tr)) === 0 && isImportant(tr))
    || (lower(bare(global.decls.get('transition'))) === 'none' && isImportant(global.decls.get('transition')));
  if (!trOff) bad.push('the global reduced-motion rule does not set transition-duration: 0s !important');
  return bad;
}

const ANIM_KEYWORDS = new Set(['ease', 'ease-in', 'ease-out', 'ease-in-out', 'linear', 'step-start', 'step-end', 'normal', 'reverse',
  'alternate', 'alternate-reverse', 'none', 'forwards', 'backwards', 'both', 'running', 'paused', 'initial', 'inherit', 'unset']);

/**
 * `.flourish` plays one animation once: one rise in opacity and one return to the resting opacity, ending within
 * 1000 ms (R7.5). The rule must use the `animation` shorthand so it resets the breathing animation's infinite count.
 */
function flourishOnce(s: Sheet): string[] {
  const rules = s.rules.filter((r) => r.media === null && r.selectors.some((x) => /\.flourish\b/.test(x)));
  if (rules.length === 0) return ['no .flourish rule'];
  if (!rules.some((r) => r.decls.has('animation'))) return ['the .flourish rule does not use the animation shorthand'];
  const anim = { name: 'none', duration: 0, delay: 0, count: 1 };
  const bad: string[] = [];
  for (const r of rules) {
    for (const [key, raw] of r.decls) {
      const value = bare(raw);
      if (key === 'animation') {
        if (splitTop(value, ',').length !== 1) bad.push('.flourish runs more than one animation');
        Object.assign(anim, { name: 'none', duration: 0, delay: 0, count: 1 });
        let times = 0;
        for (const tok of value.match(/[\w-]+\([^)]*\)|\S+/g) ?? []) {
          const ms = timeMs(tok);
          if (ms !== null) { if (times++ === 0) anim.duration = ms; else anim.delay = ms; }
          else if (/^\d*\.?\d+$/.test(tok)) anim.count = Number(tok);
          else if (lower(tok) === 'infinite') anim.count = Infinity;
          else if (!ANIM_KEYWORDS.has(lower(tok)) && !tok.includes('(') && anim.name === 'none') anim.name = tok;
        }
      } else if (key === 'animation-name') anim.name = value;
      else if (key === 'animation-duration') anim.duration = timeMs(value) ?? NaN;
      else if (key === 'animation-delay') anim.delay = timeMs(value) ?? NaN;
      else if (key === 'animation-iteration-count') anim.count = lower(value) === 'infinite' ? Infinity : Number(value);
    }
  }
  if (anim.count !== 1) bad.push(`.flourish iteration count is ${anim.count}, expected 1`);
  if (!(anim.duration > 0 && anim.delay >= 0 && anim.delay + anim.duration * anim.count <= 1000)) {
    bad.push(`.flourish ends after ${anim.delay} + ${anim.duration} x ${anim.count} ms, expected at most 1000 ms`);
  }
  const body = s.keyframes.get(anim.name);
  if (body === undefined) return [...bad, `no @keyframes ${anim.name}`];
  // Resting opacity: the rule for the same element without the .flourish class (for example .glow for .glow.flourish).
  const bases = rules.flatMap((r) => r.selectors).map((x) => x.replace(/\.flourish\b/, '')).filter((x) => x !== '');
  const restDecl = s.rules.filter((r) => r.media === null && r.selectors.some((x) => bases.includes(x)) && r.decls.has('opacity')).at(-1);
  const rest = restDecl === undefined ? 1 : Number(bare(restDecl.decls.get('opacity')));
  const stops = new Map<number, number>();
  for (const k of blocks(body)) {
    const decls = declarations(k.body);
    for (const prop of decls.keys()) if (prop !== 'opacity') bad.push(`@keyframes ${anim.name} animates ${prop}; only opacity is allowed`);
    for (const sel of splitTop(k.prelude, ',')) {
      const at = lower(sel) === 'from' ? 0 : lower(sel) === 'to' ? 100 : Number(/^(\d*\.?\d+)%$/.exec(sel.trim())?.[1] ?? NaN);
      if (decls.has('opacity')) stops.set(at, Number(bare(decls.get('opacity'))));
    }
  }
  if (!stops.has(0)) stops.set(0, rest);
  if (!stops.has(100)) stops.set(100, rest);
  const values = [...stops.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => v);
  if (values.some((v) => !Number.isFinite(v))) return [...bad, `@keyframes ${anim.name} has an unreadable stop`];
  if (values[0] !== rest || values.at(-1) !== rest) bad.push(`@keyframes ${anim.name} starts at ${values[0]} and ends at ${values.at(-1)}, resting opacity is ${rest}`);
  const signs = values.slice(1).map((v, i) => Math.sign(v - (values[i] ?? v))).filter((x) => x !== 0);
  const turns = signs.filter((x, i) => i > 0 && x !== signs[i - 1]).length;
  if (signs[0] !== 1 || signs.at(-1) !== -1 || turns !== 1) bad.push(`@keyframes ${anim.name} opacity [${values.join(', ')}] is not one rise and one return`);
  return bad;
}

/** The Needle position is keyed on the Dial data-station, one distinct position per Station (R2.14, R7.6). */
function needleByStation(s: Sheet): string[] {
  const bad: string[] = [];
  const positions = STATIONS.map((st) => {
    const sel = `.dial[data-station="${st}"] .needle`;
    const r = s.rules.filter((x) => x.media === null && x.selectors.includes(sel) && (x.decls.has('left') || x.decls.has('transform'))).at(-1);
    if (r === undefined) bad.push(`no ${sel} rule with a position`);
    return r === undefined ? '' : `${r.decls.get('left') ?? ''}|${r.decls.get('transform') ?? ''}`;
  });
  if (bad.length === 0 && new Set(positions).size !== STATIONS.length) bad.push(`Needle positions are not distinct: ${positions.join(' / ')}`);
  return bad;
}

/** The visualizer canvas ignores pointer input (R5.4). */
function radarIgnoresPointer(s: Sheet): string[] {
  const r = s.rules.filter((x) => x.selectors.some((sel) => /(?:^|[\s>])\.radar$/.test(sel) || sel === 'canvas.radar') && x.decls.has('pointer-events')).at(-1);
  return r !== undefined && lower(bare(r.decls.get('pointer-events'))) === 'none' ? [] : ['.radar does not set pointer-events: none'];
}

/** No spinner or progress keyframes: the Static_Cue is the only loading indicator (R3.2). */
function noSpinnerKeyframes(s: Sheet): string[] {
  const bad: string[] = [];
  for (const [name, body] of s.keyframes) {
    if (/spin|rotat|progress|load/i.test(name)) bad.push(`@keyframes ${name} looks like a loading indicator`);
    if (/rotate/i.test(body)) bad.push(`@keyframes ${name} rotates`);
  }
  return bad;
}

// ---------------------------------------------------------------------------------------------------------------------
// Fixture edits for the broken copies. Each edit throws when its anchor text is missing, so it cannot silently do nothing.

type Edit = (src: string) => string;
const swap = (from: string, to: string): Edit => (src) => {
  if (!src.includes(from)) throw new Error(`fixture edit: "${from}" not found`);
  return src.replace(from, () => to);
};
const append = (text: string): Edit => (src) => `${src}\n${text}\n`;
const both = (a: Edit, b: Edit): Edit => (src) => b(a(src));

interface Check<T> { name: string; req: string; run: (doc: T) => string[]; broken: Edit[] }

const VOICE_LINE = '<p id="notice-voice" class="status"></p>';
const HTML_CHECKS: Check<Doc>[] = [
  { name: 'skip link is the first focusable element', req: 'R8.7', run: skipLinkFirst, broken: [
    swap('<body>', '<body>\n    <button type="button">x</button>'),
    swap('href="#surface"', 'href="#nowhere"'),
    swap('<button id="btn-help" type="button">', '<button id="btn-help" type="button" tabindex="2">'),
  ] },
  { name: 'exactly one live region, #status, polite; #caption is not live', req: 'R8.2', run: singleLiveRegion, broken: [
    swap('<p id="caption">', '<p id="caption" aria-live="polite">'),
    swap('aria-live="polite"', 'aria-live="assertive"'),
    swap('<p id="status" class="status"', '<p id="status" role="alert" class="status"'),
  ] },
  { name: 'Dial is a fieldset with a legend and radios tower, maze, booth named station', req: 'R2.1, R2.2', run: dialMarkup, broken: [
    swap('<legend id="dial-label"></legend>', ''),
    swap('name="station" value="booth"', 'name="band" value="booth"'),
    swap('<label><input id="dial-booth" type="radio" name="station" value="booth" /><span id="dial-booth-text"></span></label>', ''),
  ] },
  { name: 'Needle and canvas are aria-hidden and out of the Tab order', req: 'R2.14, R5.4', run: decorativeHidden, broken: [
    swap('<canvas class="radar" aria-hidden="true"', '<canvas class="radar"'),
    swap('<div class="needle" aria-hidden="true">', '<div class="needle">'),
    swap('tabindex="-1"></canvas>', 'tabindex="0"></canvas>'),
  ] },
  { name: 'privacy line comes before both start buttons', req: 'R10.4', run: privacyBeforeStart, broken: [
    both(swap('<details>', `${VOICE_LINE}<details>`), swap(VOICE_LINE, '')),
  ] },
  { name: 'exactly two Notice_Screen text fields with maxlength 40', req: 'R10.5', run: profileFields, broken: [
    swap('id="p-city" type="text" maxlength="40"', 'id="p-city" type="text" maxlength="41"'),
    swap('<input id="p-city" type="text" maxlength="40" autocomplete="off" spellcheck="false" />',
      '<input id="p-city" type="text" maxlength="40" autocomplete="off" spellcheck="false" /><input id="p-mail" type="email" />'),
  ] },
  { name: 'Credits_Screen is a labelled dialog with Credit_Line, Repository_Link right after it, and a close button', req: 'R13.4, R13.7', run: creditsScreen, broken: [
    swap('<a id="credits-repo"', '<span>x</span><a id="credits-repo"'),
    swap('<a id="credits-repo"', 'x <a id="credits-repo"'),
    swap('aria-labelledby="credits-title"', 'aria-labelledby="credits-line"'),
    swap('<h2 id="credits-title" tabindex="-1"></h2>', '<p id="credits-title" tabindex="-1"></p>'),
    swap('<button id="credits-close" type="button"></button>', ''),
  ] },
  { name: 'credits opener buttons on the Notice_Screen and the radio', req: 'R13.12', run: creditsOpeners, broken: [
    swap('<button id="btn-credits-radio" type="button"></button>', ''),
    swap('<button id="btn-credits-notice" type="button"></button>', '<a id="btn-credits-notice" href="#credits"></a>'),
  ] },
  { name: 'the page parts made inert behind the Credits_Screen exist and cover every sibling, never #credits', req: 'R13.2, R13.8, OQ9', run: creditsBackground, broken: [
    swap('<a id="skip"', '<a id="skip-link"'),
    swap('<section id="credits"', '<aside id="extra"><a href="#x">x</a></aside>\n      <section id="credits"'),
    swap('</main>', '</main>\n    <footer><button type="button">x</button></footer>'),
  ] },
  { name: 'no inline style element, style attribute or on… handler', req: 'R12.4', run: noInlineCode, broken: [
    swap('<button id="btn-help" type="button">', '<button id="btn-help" type="button" onclick="go()">'),
    swap('<div class="glow" aria-hidden="true">', '<div class="glow" aria-hidden="true" style="opacity:1">'),
    swap('</head>', '<style>p { color: red; }</style></head>'),
  ] },
  { name: 'no progress element or progressbar role', req: 'R3.2', run: noProgressMarkup, broken: [
    swap('<p id="caption"></p>', '<p id="caption"></p><progress></progress>'),
    swap('<div class="glow" aria-hidden="true">', '<div class="glow" role="progressbar" aria-hidden="true">'),
  ] },
];

const RM_BLOCK = '@media (prefers-reduced-motion: reduce) { *, *::before, *::after { animation: none !important; transition-duration: 0s !important; } }';
const FLOURISH_RULE = '.glow.flourish { animation: flourish 800ms ease-in-out 0s 1 normal none; animation-iteration-count: 1; }';
const CSS_CHECKS: Check<Sheet>[] = [
  { name: 'one global reduced-motion block stops all animation and transition', req: 'R7.1, R7.6', run: reducedMotionBlock, broken: [
    swap('transition-duration: 0s !important;', 'transition-duration: .2s !important;'),
    swap(RM_BLOCK, RM_BLOCK.replace('*, *::before, *::after', '.glow')),
    swap(RM_BLOCK, RM_BLOCK.replace('animation: none !important', 'animation: none')),
    swap(RM_BLOCK, ''),
    append('@media (prefers-reduced-motion: reduce) { .needle { transition: none; } }'),
  ] },
  { name: '.flourish is one rise and one return, played once, within 1 s', req: 'R7.5', run: flourishOnce, broken: [
    swap(FLOURISH_RULE, FLOURISH_RULE.replace('800ms', '1200ms')),
    swap(FLOURISH_RULE, FLOURISH_RULE.replace('0s 1 normal', '400ms 1 normal')),
    swap(FLOURISH_RULE, FLOURISH_RULE.replace('animation-iteration-count: 1', 'animation-iteration-count: 2')),
    swap(FLOURISH_RULE, FLOURISH_RULE.replace('0s 1 normal none', '0s infinite normal none').replace(' animation-iteration-count: 1;', '')),
    swap(FLOURISH_RULE, '.glow.flourish { animation-name: flourish; animation-duration: 800ms; }'),
    swap('  50% { opacity: 1; }', '  25% { opacity: 1; }\n  50% { opacity: .6; }\n  75% { opacity: 1; }'),
    swap('  100% { opacity: .6; }', '  100% { opacity: .8; }'),
  ] },
  { name: 'Needle positions are keyed on data-station for all three Stations', req: 'R2.14, R7.6', run: needleByStation, broken: [
    swap('.dial[data-station="booth"] .needle { left: calc(100% - (100% - 1rem) / 6); }', ''),
    swap('.dial[data-station="maze"] .needle { left: 50%; }', '.dial[data-station="maze"] .needle { left: calc((100% - 1rem) / 6); }'),
  ] },
  { name: '.radar ignores pointer input', req: 'R5.4', run: radarIgnoresPointer, broken: [
    swap('height: 100%; pointer-events: none; }', 'height: 100%; pointer-events: auto; }'),
  ] },
  { name: 'no spinner or progress keyframes', req: 'R3.2', run: noSpinnerKeyframes, broken: [
    append('@keyframes spin { to { transform: rotate(360deg); } }'),
    append('@keyframes loading-bar { to { width: 100%; } }'),
  ] },
];

// ---------------------------------------------------------------------------------------------------------------------

describe('scanner robustness (examples)', () => {
  it('reads attributes in any order, any quoting and across line breaks', () => {
    const doc = parseHtml(`<!-- <button>commented</button> -->\n<A\n  HREF='#x'   class=skip\n  id="skip">x</A>\n<div\n id=x\n   aria-live = "polite" ></div>`);
    expect(skipLinkFirst(doc)).toEqual([]);
    expect(byId(doc, 'x')?.attrs.get('aria-live')).toBe('polite');
  });
  it('treats selector spacing and attribute quoting alike', () => {
    const sheet = parseCss(`.dial[data-station='tower']   .needle{left:1px}\n.dial[ data-station = maze ] .needle { left : 2px }\n.dial[data-station="booth"]\n.needle { left: 3px }`);
    expect(needleByStation(sheet)).toEqual([]);
  });
});

describe('index.html markup (examples)', () => {
  const doc = parseHtml(HTML);
  for (const c of HTML_CHECKS) {
    it(`${c.name} (${c.req})`, () => {
      expect(c.run(doc)).toEqual([]);
    });
    it(`${c.name}: broken copies are reported`, () => {
      c.broken.forEach((edit, i) => expect(c.run(parseHtml(edit(HTML))).length, `broken copy ${i + 1}`).toBeGreaterThan(0));
    });
  }
});

describe('inert list for the Credits_Screen (examples, Open Question 9)', () => {
  const doc = parseHtml(HTML);
  it('a list with #credits, an ancestor of it, or a missing sibling is reported', () => {
    expect(CREDITS_BACKGROUND_IDS).not.toContain('credits');
    for (const ids of [[...CREDITS_BACKGROUND_IDS, 'credits'], [...CREDITS_BACKGROUND_IDS, 'app'], CREDITS_BACKGROUND_IDS.filter((i) => i !== 'radio')]) {
      expect(creditsBackground(doc, ids).length, ids.join()).toBeGreaterThan(0);
    }
  });
});

describe('style.css rules (examples)', () => {
  const sheet = parseCss(CSS);
  for (const c of CSS_CHECKS) {
    it(`${c.name} (${c.req})`, () => {
      expect(c.run(sheet)).toEqual([]);
    });
    it(`${c.name}: broken copies are reported`, () => {
      c.broken.forEach((edit, i) => expect(c.run(parseCss(edit(CSS))).length, `broken copy ${i + 1}`).toBeGreaterThan(0));
    });
  }
});

// ---------------------------------------------------------------------------------------------------------------------
// The Radio_UI source scanner (test/radio-ui-scanner.ts, task 16.1): the real tree, planted copies of real files and
// look-alikes. Property 22 (task 16.2) follows.

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const MAIN = 'src/player/main.ts';
const STYLE = 'src/player/style.css';
const IMPORT_SPEC = /\b(?:import|export)\b[^;'"`]*?\bfrom\s*(['"])(\.{1,2}\/[^'"]+)\1|\bimport\s*\(?\s*(['"])(\.{1,2}\/[^'"]+)\3/g;

/** Every `.ts` file that `entry` reaches through relative imports, `entry` included. Type-only imports, re-exports,
 *  side-effect and dynamic imports count; imports inside comments do not. */
function importClosure(entry: string): string[] {
  const seen = new Set([entry]);
  for (const file of seen) {
    for (const m of blankComments(file, read(file)).matchAll(IMPORT_SPEC)) {
      const spec = m[2] ?? m[4] ?? '';
      if (spec.endsWith('.ts')) seen.add(posix.join(posix.dirname(file), spec));
    }
  }
  return [...seen];
}

/** One planted forbidden token per check: name, file, edit of the real file, text that one finding must hold. */
const PLANTED: readonly (readonly [string, string, Edit, string])[] = [
  ['innerHTML', MAIN, append("$('caption').innerHTML = s.lang;"), 'innerHTML (R12.2)'],
  ['outerHTML through a bracket string', MAIN, append("$('caption')['outerHTML'] = '';"), 'outerHTML (R12.2)'],
  ['insertAdjacentHTML', 'src/player/routing.ts', append("document.body.insertAdjacentHTML('beforeend', '<p></p>');"), 'insertAdjacentHTML (R12.2)'],
  ['document.write split over two lines', MAIN, append('document .\n  write(ui().ending);'), 'document.write (R12.2)'],
  ['document.writeln', MAIN, append('document.writeln(ui().ending);'), 'document.writeln (R12.2)'],
  ['eval with a space before the parenthesis', 'src/adapters/web-speech.ts', append('eval ("1 + 1");'), 'eval (R12.2)'],
  ['new Function', 'src/adapters/touch-keyboard.ts', append("export const f = new Function('return 1');"), 'new Function (R12.2)'],
  ['a string first argument to setTimeout', MAIN, append('window.setTimeout(\n  "boot()", 10);'), 'a string first argument to setTimeout (R12.2)'],
  ['a template string first argument to setInterval', 'src/adapters/live-llm-mapper.ts', append('setInterval(`tick()`, 1000);'), 'a string first argument to setInterval (R12.2)'],
  ['aria-live="assertive" with spaces and single quotes', 'index.html', swap('aria-live="polite"', "aria-live = 'assertive'"), 'aria-live="assertive" (R8.2)'],
  ['role="alert" unquoted and in upper case', 'index.html', swap('<p id="caption">', '<p id="caption" ROLE=alert>'), 'role="alert" (R8.2)'],
  ['a second aria-live', 'index.html', swap('<p id="caption">', '<p id="caption" aria-live="polite">'), 'a second aria-live'],
  ['aria-live set from a script', MAIN, append("$('caption').setAttribute('aria-live', 'polite');"), 'aria-live outside index.html'],
  ['role alert set from a script', MAIN, append('$("caption").setAttribute("role", "alert");'), 'role="alert" (R8.2)'],
  ['an https src', 'index.html', swap('src="/src/player/main.ts"', 'src="https://cdn.example.com/main.js"'), 'URL on another origin: https://cdn.example.com/main.js'],
  ['an http href in single quotes', 'index.html', swap('href="/src/player/style.css"', "href='http://cdn.example.com/x.css'"), 'URL on another origin: http://cdn.example.com/x.css'],
  ['a protocol-relative src', 'index.html', swap('src="/src/player/main.ts"', 'src="//cdn.example.com/main.js"'), 'URL on another origin: //cdn.example.com/main.js'],
  ['the Repository_Link as an image src', 'index.html', swap('<canvas class="radar"', `<img src="${REPOSITORY_LINK}" alt="" /><canvas class="radar"`), 'the Repository_Link loaded as a resource'],
  ['a CSS url()', STYLE, append('.glow { background: url( "https://cdn.example.com/x.png" ); }'), 'URL on another origin: https://cdn.example.com/x.png'],
  ['a CSS @import', STYLE, swap(':root {', '@import url(https://fonts.example.com/f.css);\n:root {'), 'URL on another origin: https://fonts.example.com/f.css'],
  ['an https string literal in a script', 'src/adapters/web-audio-mixer.ts', swap("'./audio/'", "'https://cdn.example.com/audio/'"), 'URL on another origin: https://cdn.example.com/audio/'],
  ['a WebSocket URL in a script', MAIN, append("const socket = new WebSocket('wss://live.example.com/socket');"), 'URL on another origin: wss://live.example.com/socket'],
  ['a URL pasted into script code, not taken for a comment', MAIN, append('const u = url(https://cdn.example.com/x.png);'), 'URL on another origin: https://cdn.example.com/x.png'],
  ['video: true', 'src/adapters/web-speech.ts', append("export const constraints = { audio: true, 'video' : true };"), 'camera: video: true (R9.8)'],
  ['getUserMedia with a video constraint over several lines', 'src/adapters/web-speech.ts',
    append("void navigator.mediaDevices.getUserMedia(\n  {\n    audio: true,\n    video: { facingMode: 'user' },\n  });"), 'camera: getUserMedia with a video constraint (R9.8)'],
];

describe('Radio_UI source scanner (examples, task 16.1)', () => {
  const files = radioUiFiles(ROOT);

  it('covers index.html, every file in src/player and each browser adapter, once each', () => {
    expect(files).toEqual(expect.arrayContaining(['index.html', MAIN, STYLE, 'src/player/credits.generated.ts', ...BROWSER_ADAPTERS]));
    expect(new Set(files).size).toBe(files.length);
    for (const f of files) expect(existsSync(join(ROOT, f)), f).toBe(true);
  });

  it('the browser adapters are exactly the src/adapters files that src/player/main.ts imports, directly or not', () => {
    const reached = importClosure(MAIN).filter((f) => f.startsWith('src/adapters/')).sort();
    expect(reached).toEqual([...BROWSER_ADAPTERS].sort());
  });

  it('the real tree has zero findings (R8.2, R9.8, R12.2, R12.3, R12.4, R12.7)', () => {
    expect(files.flatMap((f) => scanRadioUi(f, read(f)))).toEqual([]);
  });

  it('a finding names the path and the line', () => {
    expect(scanRadioUi('src/player/x.ts', 'const a = 1;\nel.innerHTML = a;\n')).toEqual(['src/player/x.ts:2: innerHTML (R12.2)']);
  });

  for (const [name, path, edit, expected] of PLANTED) {
    it(`reports ${name} in ${path}`, () => {
      const found = scanRadioUi(path, edit(read(path)));
      expect(found.some((f) => f.startsWith(`${path}:`) && f.includes(expected)), found.join('\n')).toBe(true);
    });
  }

  it('reports nothing for comments and safe look-alikes, but a // or /* inside a string opens no comment', () => {
    const ts = [
      "// el.innerHTML = x; eval(code); document.write(x); new Function('x'); setTimeout('go()', 1); video: true",
      '/* role="alert" aria-live="assertive" getUserMedia({ video: true })',
      '   src="https://cdn.example.com/x.js" url(//cdn.example.com/y.png) */',
      "const quoted = /'([^'\\n]+)'|\"([^\"\\n]+)\"/m; // innerHTML after a regular expression with quotes",
      'const half = x[i]! / 2; // innerHTML after a non-null assertion and a division',
      "const nested = `${a ? `${b}//` : '/*'}`; // innerHTML after nested template literals",
      'const secure = /^https:\\/\\//.test(url) && retrieval(x) && evaluate(x) && $eval(x);',
      'window.setTimeout(() => go(), 10); window.setInterval(tick, 1000); let t: ReturnType<typeof setTimeout>;',
      "el.setAttribute('role', 'alertdialog'); void navigator.mediaDevices.getUserMedia({ audio: true, video: false });",
      `export const repo = '${REPOSITORY_LINK}';`,
    ].join('\n');
    expect(scanRadioUi('src/player/x.ts', ts)).toEqual([]);
    const html = [
      '<!-- <script src="https://cdn.example.com/x.js"></script>',
      '     <p role="alert" aria-live="assertive" aria-live="polite"></p> -->',
      `<a id="credits-repo" href="${REPOSITORY_LINK}" rel="noopener">Source</a>`,
      '<div role="alertdialog" aria-roledescription="game"></div><p id="status" aria-live="polite"></p>',
    ].join('\n');
    expect(scanRadioUi('index.html', html)).toEqual([]);
    const css = [
      '/* @import url(https://cdn.example.com/x.css); .a { background: url(//cdn.example.com/y.png); } */',
      ".a { font: 1rem/1.5 Georgia, 'Times New Roman', serif; background: url(/img/x.png); }",
      '.b::before { content: "/*"; } /* innerHTML */',
    ].join('\n');
    expect(scanRadioUi(STYLE, css)).toEqual([]);
    expect(scanRadioUi('src/player/x.ts', "const s = 'a // b'; el.innerHTML = s;")).toHaveLength(1);
    expect(scanRadioUi('src/player/x.ts', 'const s = "a /* b"; el.outerHTML = s; // */')).toHaveLength(1);
    expect(scanRadioUi(STYLE, '.a { content: "/*"; background: url(https://cdn.example.com/x.png); }')).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Feature: haunted-radio-ui, Property 22: The source scanner catches forbidden code
// **Validates: Requirements 8.2, 12.2, 12.3, 12.4, 12.7, 9.8**
// The clean tree has no finding and one aria-live="polite". As a property, a copy of any covered real file with one
// generated forbidden token planted outside its comments is reported, with a finding of the token's kind on the token's
// own lines. Each covered file is read once, before the property runs.

describe('Property 22: The source scanner catches forbidden code', () => {
  interface Source { path: string; text: string; free: [number, number][]; size: number }
  /** A generated forbidden token and the text that one finding for it must hold. */
  interface Plant { family: string; token: string; want: string }

  /**
   * The offsets of `text` outside every comment, as inclusive ranges. A comment's first offset and the offset just after
   * it are free, because the planted text starts and ends with a line break (which also ends a line comment); the
   * offsets inside it are not. A comment left open runs to the end of the file.
   */
  function freeRanges(path: string, text: string): [number, number][] {
    const free: [number, number][] = [];
    let from = 0;
    for (const [start, end] of commentSpans(path, text)) {
      free.push([from, start]);
      const c = text.slice(start, end);
      const closed = c.startsWith('//') || (c.startsWith('/*') && c.length >= 4 && c.endsWith('*/'))
        || (c.startsWith('<!--') && c.length >= 7 && c.endsWith('-->'));
      if (!closed) return free;
      from = end;
    }
    free.push([from, text.length]);
    return free;
  }

  const SOURCES: Source[] = radioUiFiles(ROOT).map((path) => {
    const text = read(path);
    const free = freeRanges(path, text);
    return { path, text, free, size: free.reduce((n, [a, b]) => n + b - a + 1, 0) };
  });
  const BY_PATH = new Map(SOURCES.map((s) => [s.path, s] as const));
  function textOf(path: string): string {
    const src = BY_PATH.get(path);
    if (src === undefined) throw new Error(`${path} is not a covered file`);
    return src.text;
  }
  const breaks = (s: string): number => s.split('\n').length - 1;
  /** aria-live="polite" in any quoting, spacing and letter case. */
  const POLITE = /(?<![\w$-])aria-live\s*=\s*["'`]?\s*polite(?![\w$-])/gi;
  /** Offset of the one aria-live that index.html may hold (on #status), with comments blanked. */
  const LIVE_AT = blankComments('index.html', textOf('index.html')).search(/(?<![\w$-])aria-live(?![\w$-])/i);

  it('the clean tree has no finding and holds exactly one aria-live="polite", on #status in index.html', () => {
    for (const { path, text } of SOURCES) expect(scanRadioUi(path, text), path).toEqual([]);
    const polite = SOURCES.flatMap(({ path, text }) => [...blankComments(path, text).matchAll(POLITE)].map((m) => ({ path, at: m.index })));
    expect(polite.map((p) => p.path)).toEqual(['index.html']);
    const at = polite[0]?.at ?? -1;
    expect(at).toBe(LIVE_AT);
    const code = blankComments('index.html', textOf('index.html'));
    const startTag = code.slice(code.lastIndexOf('<', at), code.indexOf('>', at) + 1);
    expect(startTag).toMatch(/^<[a-z][\w-]*\s(?:[^>]*\s)?id\s*=\s*(["']?)status\1[\s/>]/i);
  });

  /** The k-th free offset of a source. */
  function freeOffset(src: Source, k: number): number {
    let rest = k;
    for (const [a, b] of src.free) {
      if (rest <= b - a) return a + rest;
      rest -= b - a + 1;
    }
    throw new Error(`${src.path} has no free offset ${k}`);
  }
  /** Where to plant: any covered file, at any free offset, or one time in four at a comment edge or an end of the file. */
  const site = fc.oneof(...SOURCES.map((src) => fc.oneof(
    { weight: 3, arbitrary: fc.integer({ min: 0, max: src.size - 1 }).map((k) => freeOffset(src, k)) },
    { weight: 1, arbitrary: fc.constantFrom(...new Set(src.free.flat())) },
  ).map((pos) => ({ path: src.path, pos }))));

  // Token parts. White space goes only where the rule allows it (line breaks included), letter case varies only where
  // the rule ignores case, and quotes vary as markup (double, single, none) or script (double, single, backtick) allows.
  const ws = fc.constantFrom('', ' ', '  ', '\t', '\n', '\n  ');
  const ws1 = fc.constantFrom(' ', '  ', '\t', '\n', '\n  ');
  const attrQuote = fc.constantFrom('"', "'", '');
  const jsQuote = fc.constantFrom('"', "'", '`');
  const target = fc.constantFrom('el', 'document.body', "$('caption')", 'list.children[0]');
  const html = fc.constantFrom("''", '"<b>x</b>"', 'text');
  /** As written, lower case, upper case, or mixed letter by letter. */
  const anyCase = (word: string): fc.Arbitrary<string> => fc.oneof(
    fc.constantFrom(word, word.toLowerCase(), word.toUpperCase()),
    fc.array(fc.boolean(), { minLength: word.length, maxLength: word.length })
      .map((up) => [...word].map((c, i) => (up[i] === true ? c.toUpperCase() : c.toLowerCase())).join('')),
  );

  // R12.2: APIs that parse HTML or run code from a string.
  const htmlProperty = (name: string): fc.Arbitrary<string> => fc.oneof(
    fc.tuple(target, anyCase(name), ws, ws, html).map(([t, n, s1, s2, v]) => `${t}.${n}${s1}=${s2}${v};`),
    fc.tuple(target, jsQuote, anyCase(name), html).map(([t, q, n, v]) => `${t}[${q}${n}${q}] = ${v};`),
    fc.tuple(target, anyCase(name)).map(([t, n]) => `const markup = ${t}.${n};`),
  );
  const insertAdjacent = fc.tuple(target, anyCase('insertAdjacentHTML'), ws, jsQuote, html)
    .map(([t, n, s, q, v]) => `${t}.${n}${s}(${q}beforeend${q}, ${v});`);
  const documentWrite = (method: string): fc.Arbitrary<string> => fc.tuple(
    fc.constantFrom('', 'window.', 'globalThis.'), anyCase('document'), ws, ws, anyCase(method),
    fc.constantFrom('(ui().ending);', ' (text);', ';', '.call(document, text);'),
  ).map(([p, d, s1, s2, m, rest]) => `${p}${d}${s1}.${s2}${m}${rest}`);
  const evalCall = fc.tuple(fc.constantFrom('', 'window.', 'globalThis.', 'const result = '), ws, fc.constantFrom('code', '"1 + 1"', "'x'"))
    .map(([p, s, arg]) => `${p}eval${s}(${arg});`);
  // No token starts with Function: `new\s+Function` spans line breaks, so a `new` just before the planted text (as in
  // `new Map`) would take that Function, and the finding would land on the line of the `new`.
  const newFunction = fc.oneof(
    fc.tuple(ws1, ws, jsQuote).map(([s1, s2, q]) => `const f = new${s1}Function${s2}(${q}a${q}, ${q}return a${q});`),
    fc.tuple(ws, jsQuote).map(([s, q]) => `const g = Function${s}(${q}return this${q})();`),
    ws1.map((s) => `export const F = new${s}Function;`),
  );
  const timerString = (name: string): fc.Arbitrary<string> => fc.tuple(
    fc.constantFrom('', 'window.', 'globalThis.', 'self.'), ws, fc.constantFrom('', '?.'), ws, ws, jsQuote,
    fc.constantFrom('go()', 'tick()', ''), fc.constantFrom('', ', 0', ', 1000'),
  ).map(([p, s1, call, s2, s3, q, code, delay]) => `${p}${name}${s1}${call}${s2}(${s3}${q}${code}${q}${delay});`);

  // R8.2: an assertive live region, an alert role, another aria-live.
  const assertiveAttr = fc.tuple(anyCase('aria-live'), ws, ws, attrQuote, anyCase('assertive'))
    .map(([n, s1, s2, q, v]) => `${n}${s1}=${s2}${q}${v}${q}`);
  const assertive = fc.oneof(assertiveAttr, assertiveAttr.map((a) => `<div ${a}></div>`), assertiveAttr.map((a) => `<p id="note" class="status" ${a}>`));
  const alertWord = anyCase('alert');
  /** A role value that holds alert, alone or in a role list; only a quoted value can be a list. */
  const roleList = fc.oneof(alertWord, alertWord.map((a) => `status ${a}`), alertWord.map((a) => `${a} log`));
  const roleAttr = fc.oneof(
    fc.tuple(anyCase('role'), ws, ws, fc.constantFrom('"', "'"), roleList).map(([r, s1, s2, q, v]) => `${r}${s1}=${s2}${q}${v}${q}`),
    fc.tuple(anyCase('role'), ws, ws, alertWord).map(([r, s1, s2, v]) => `${r}${s1}=${s2}${v}`),
  );
  const roleAlert = fc.oneof(
    roleAttr,
    roleAttr.map((a) => `<p id="note" ${a}></p>`),
    fc.tuple(target, jsQuote, anyCase('role'), ws, roleList).map(([t, q, r, s, v]) => `${t}.setAttribute(${q}${r}${q},${s}${q}${v}${q});`),
    fc.tuple(target, ws, ws, jsQuote, roleList).map(([t, s1, s2, q, v]) => `${t}.role${s1}=${s2}${q}${v}${q};`),
    fc.tuple(fc.constantFrom('', "'", '"'), roleList).map(([k, v]) => `const props = { ${k}role${k}: '${v}' };`),
  );
  const liveAttr = fc.tuple(anyCase('aria-live'), ws, ws, attrQuote, fc.constantFrom('polite', 'off', 'POLITE'))
    .map(([n, s1, s2, q, v]) => `${n}${s1}=${s2}${q}${v}${q}`);
  const anotherLive = fc.oneof(
    liveAttr,
    liveAttr.map((a) => `<p id="note" ${a}></p>`),
    anyCase('aria-live').map((n) => `<div ${n}></div>`),
    fc.tuple(target, jsQuote, anyCase('aria-live')).map(([t, q, n]) => `${t}.setAttribute(${q}${n}${q}, ${q}polite${q});`),
    fc.tuple(target, anyCase('ariaLive')).map(([t, n]) => `${t}.${n} = 'polite';`),
    fc.tuple(anyCase('aria-live'), ws, ws).map(([n, s1, s2]) => `[${n}${s1}=${s2}"polite"] { outline: none; }`),
  );

  // R12.3, R12.7: an http(s) URL on another origin (example domains, or the Repository_Link's path with more after it)
  // in a src, an href, a CSS url() or an @import.
  const url = fc.tuple(
    fc.oneof(anyCase('https'), anyCase('http')),
    fc.oneof(
      fc.tuple(fc.stringMatching(/^[a-z][a-z0-9]{0,7}$/), fc.constantFrom('example.com', 'example.net', 'example.org')).map(([sub, domain]) => `${sub}.${domain}`),
      fc.constant('github.com/hora-muerta/dead-air'),
    ),
    fc.stringMatching(/^[a-z0-9]{1,8}$/),
    fc.constantFrom('.js', '.css', '.png', '.woff2', '.mp3', ''),
  ).map(([scheme, host, name, ext]) => `${scheme}://${host}/${name}${ext}`);
  const urlIn = (quote: fc.Arbitrary<string>, form: (u: string, q: string, s: string) => string): fc.Arbitrary<Plant> =>
    fc.tuple(url, quote, ws).map(([u, q, s]) => ({ family: 'URL on another origin', token: form(u, q, s), want: `URL on another origin: ${u} (R12.3, R12.7)` }));
  const crossOrigin = fc.oneof(
    urlIn(attrQuote, (u, q, s) => `src${s}=${s}${q}${u}${q}`),
    urlIn(attrQuote, (u, q) => `<script type="module" src=${q}${u}${q}></script>`),
    urlIn(attrQuote, (u, q) => `<img src=${q}${u}${q} alt="" />`),
    urlIn(attrQuote, (u, q, s) => `href${s}=${s}${q}${u}${q}`),
    urlIn(attrQuote, (u, q) => `<link rel="stylesheet" href=${q}${u}${q} />`),
    urlIn(jsQuote, (u, q) => `img.src = ${q}${u}${q};`),
    urlIn(jsQuote, (u, q, s) => `link.setAttribute('href',${s}${q}${u}${q});`),
    urlIn(attrQuote, (u, q, s) => `.cabinet { background: url(${s}${q}${u}${q}${s}); }`),
    urlIn(fc.constantFrom('"', "'"), (u, q, s) => `@import${s || ' '}${q}${u}${q};`),
    urlIn(attrQuote, (u, q, s) => `@import${s || ' '}url(${q}${u}${q}) screen;`),
  );

  // R9.8: a camera constraint.
  const videoKey = fc.constantFrom('video', "'video'", '"video"');
  const videoTrue = fc.oneof(
    fc.tuple(videoKey, ws, ws).map(([k, s1, s2]) => `export const constraints = { audio: true, ${k}${s1}:${s2}true };`),
    fc.tuple(videoKey, ws).map(([k, s]) => `${k}:${s}true,`),
  );
  /** A video member of the getUserMedia constraints: any value but false, or the shorthand property. */
  const videoMember = fc.oneof(
    fc.tuple(videoKey, ws, fc.constantFrom('true', '{}', "{ facingMode: 'user' }", '1', 'constraints')).map(([k, s, v]) => `${k}${s}: ${v}`),
    fc.constant('video'),
  );
  const getUserMedia = fc.tuple(
    fc.constantFrom('', 'navigator.mediaDevices.', 'navigator.mediaDevices?.'), anyCase('getUserMedia'), ws, fc.constantFrom('', '?.'), ws,
    fc.constantFrom('', 'audio: true, '), videoMember, ws,
  ).map(([p, name, s1, call, s2, audio, member, s3]) => `void ${p}${name}${s1}${call}(${s2}{ ${audio}${member}${s3}});`);

  const SECOND_LIVE = 'a second aria-live';
  const family = (name: string, want: string, token: fc.Arbitrary<string>): fc.Arbitrary<Plant> =>
    token.map((t) => ({ family: name, token: t, want }));
  /** One forbidden token from the design list, every family equally likely. */
  const forbidden: fc.Arbitrary<Plant> = fc.oneof(
    family('innerHTML', 'innerHTML (R12.2)', htmlProperty('innerHTML')),
    family('outerHTML', 'outerHTML (R12.2)', htmlProperty('outerHTML')),
    family('insertAdjacentHTML', 'insertAdjacentHTML (R12.2)', insertAdjacent),
    family('document.write', 'document.write (R12.2)', documentWrite('write')),
    family('document.writeln', 'document.writeln (R12.2)', documentWrite('writeln')),
    family('eval(', 'eval (R12.2)', evalCall),
    family('new Function', 'new Function (R12.2)', newFunction),
    family('setTimeout string', 'a string first argument to setTimeout (R12.2)', timerString('setTimeout')),
    family('setInterval string', 'a string first argument to setInterval (R12.2)', timerString('setInterval')),
    family('aria-live="assertive"', 'aria-live="assertive" (R8.2)', assertive),
    family('role="alert"', 'role="alert" (R8.2)', roleAlert),
    family(SECOND_LIVE, 'aria-live outside index.html; #status is the only Live_Region (R8.2)', anotherLive),
    crossOrigin,
    family('video: true', 'camera: video: true (R9.8)', videoTrue),
    family('getUserMedia({ video', 'camera: getUserMedia with a video constraint (R9.8)', getUserMedia),
  );

  it('a forbidden token planted outside the comments of any covered file is reported on its own lines', () => {
    fc.assert(
      fc.property(site, forbidden, ({ path, pos }, plant) => {
        // index.html may hold one aria-live, so one planted there is a second one; elsewhere any aria-live is reported.
        const secondInMarkup = path === 'index.html' && plant.family === SECOND_LIVE;
        // Planted inside the name of that one aria-live, a token splits it, and the copy again holds only one.
        fc.pre(!(secondInMarkup && LIVE_AT < pos && pos < LIVE_AT + 'aria-live'.length));
        const text = textOf(path);
        const planted = `\n${plant.token}\n`;
        const copy = text.slice(0, pos) + planted + text.slice(pos);
        const first = breaks(text.slice(0, pos)) + 2;
        const lines = Array.from({ length: breaks(plant.token) + 1 }, (_, i) => first + i);
        // When the token comes first, the aria-live of #status is the second one, and its line is the one reported.
        if (secondInMarkup && LIVE_AT >= pos) lines.push(breaks(copy.slice(0, LIVE_AT + planted.length)) + 1);
        const want = secondInMarkup ? 'a second aria-live; #status is the only Live_Region (R8.2)' : plant.want;
        const found = scanRadioUi(path, copy);
        const hit = found.some((f) => f.includes(want) && lines.some((l) => f.startsWith(`${path}:${l}: `)));
        expect(hit, `${path} offset ${pos}, line ${first}: ${JSON.stringify(plant.token)} should give "${want}"; found:\n${found.join('\n')}`).toBe(true);
      }),
      { numRuns: 1000 },
    );
  });
});
