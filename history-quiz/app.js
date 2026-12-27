'use strict';

const PLACES = {
  zh: { name: 'Zurich', blurb: 'Lake villages, guilds, Zwingli, railways and banks.',
        anchors: [-4500, -100, 800, 1300, 1500, 1800, 1900, 2026] },
  nl: { name: 'Netherlands', blurb: 'Water and dikes, the Revolt, the VOC and the Golden Age.',
        anchors: [-8000, -100, 900, 1500, 1650, 1800, 1945, 2026] },
  br: { name: 'Brazil', blurb: 'First peoples, sugar and gold, empire and republic.',
        anchors: [-50000, -1000, 1500, 1700, 1822, 1889, 1964, 2026] },
};

const ROUND = 8;
const PASS = 6;
const LEVELS = [
  { name: 'Visitor', about: 'The big moments. Dates far apart.', maxImp: 1, gap: 90, tol: 60,
    kinds: ['what', 'when', 'earlier', 'earlier', 'what', 'when', 'why', 'earlier'] },
  { name: 'Explorer', about: 'Adds the timeline slider and the map.', maxImp: 2, gap: 45, tol: 30,
    kinds: ['place', 'slider', 'when', 'map', 'earlier', 'map', 'what', 'slider'] },
  { name: 'Chronicler', about: 'Adds missing words and putting events in order.', maxImp: 2, gap: 20, tol: 18,
    kinds: ['cloze', 'order', 'map', 'slider', 'cloze', 'why', 'order', 'what'] },
  { name: 'Historian', about: 'Adds chapter detective and odd one out. Finer detail.', maxImp: 3, gap: 8, tol: 9,
    kinds: ['chapter', 'odd', 'cloze', 'order', 'slider', 'chapter', 'odd', 'map'] },
  { name: 'Grand Master', about: 'Obscure details, close dates, 40 seconds a question.', maxImp: 3, gap: 3, tol: 4,
    minImp: 2, seconds: 40,
    kinds: ['cloze', 'order', 'slider', 'odd', 'chapter', 'earlier', 'when', 'slider'] },
];
const KIND_NAMES = {
  what: 'What happened?', when: 'When was it?', earlier: 'Which came first?', why: 'Why it still matters',
  place: 'When was it?', slider: 'Pin it on the timeline', map: 'Where was it?', cloze: 'The missing word',
  order: 'Put them in order', chapter: 'Chapter detective', odd: 'Odd one out',
};

const app = document.getElementById('app');
const cache = {};
let save = { zh: {}, nl: {}, br: {} };
try {
  const stored = JSON.parse(localStorage.getItem('three-histories'));
  if (stored) save = Object.assign(save, stored);
} catch (e) { /* storage unavailable: progress lasts for this visit */ }

let key = null;   // chosen place
let data = null;  // its data file
let round = null;
let timerId = null;

function persist() {
  try { localStorage.setItem('three-histories', JSON.stringify(save)); } catch (e) { /* ignore */ }
}
function progress() {
  const p = save[key];
  p.stars = p.stars || [0, 0, 0, 0, 0];
  p.seen = p.seen || {};
  p.got = p.got || {};
  return p;
}

/* ---------- helpers ---------- */
function el(tag, attrs, ...kids) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) node.setAttribute(k, v === true ? '' : v);
  }
  node.append(...kids.flat().filter(c => c != null && c !== false));
  return node;
}
function svg(tag, attrs, ...kids) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs || {})) node.setAttribute(k, v);
  node.append(...kids);
  return node;
}
function shuffle(list) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
const yearText = y => y < 0 ? `${(-y).toLocaleString('en')} BC` : y < 1000 ? `AD ${y}` : String(y);
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August',
                'September', 'October', 'November', 'December'];
function dateText(e) {
  if (e.p === 'range' && e.y2 != null) return `${yearText(e.y)} – ${yearText(e.y2)}`;
  if (e.p === 'decade') return `the ${e.y}s`;
  if (e.p === 'ago') return `around ${yearText(e.y)}`;
  const m = e.m ? MONTHS[e.m - 1] + ' ' : '';
  return `${e.d && e.m ? e.d + ' ' : ''}${m}${yearText(e.y)}`;
}
const exact = e => e.p === 'year' || e.p === 'month' || e.p === 'day';
const hasYear = s => /\d{3,4}|\b(BC|AD)\b|centur/i.test(s);
/* Older events get wider spacing, so that the choices stay fair. */
const spread = (year, gap) => Math.max(gap, Math.round(gap * Math.max(0, 1700 - year) / 250));

/* ---------- timeline scale: equal space between anchor years ---------- */
function toPos(year) {
  const a = PLACES[key].anchors;
  const step = 1000 / (a.length - 1);
  for (let i = 1; i < a.length; i++) {
    if (year <= a[i] || i === a.length - 1) {
      return Math.min(1000, Math.max(0, step * (i - 1 + (year - a[i - 1]) / (a[i] - a[i - 1]))));
    }
  }
  return 0;
}
function toYear(pos) {
  const a = PLACES[key].anchors;
  const step = 1000 / (a.length - 1);
  const i = Math.min(a.length - 2, Math.floor(pos / step));
  return Math.round(a[i] + (pos / step - i) * (a[i + 1] - a[i]));
}

/* ---------- question building ---------- */
function pool(level, filter) {
  const all = data.events.filter(e => e.imp <= level.maxImp && !round.used.has(e.id) && filter(e));
  const strict = all.filter(e => e.imp >= (level.minImp || 1));
  return strict.length >= 4 ? strict : all;
}
/* Prefer events that have not been asked before. */
function pick(level, filter) {
  const list = pool(level, filter);
  const seen = progress().seen;
  const fresh = list.filter(e => !seen[e.id]);
  return shuffle(fresh.length ? fresh : list)[0];
}
function take(list, count, ok) {
  const chosen = [];
  for (const item of shuffle(list)) {
    if (chosen.length === count) break;
    if (ok(item, chosen)) chosen.push(item);
  }
  return chosen.length === count ? chosen : null;
}
const apart = (e, others, gap) => others.every(o =>
  o.t !== e.t && Math.abs(o.y - e.y) >= spread(Math.max(o.y, e.y), gap));

function yearChoices(answer, gap) {
  const out = [answer];
  const step = Math.max(1, spread(answer, gap));
  for (let tries = 0; out.length < 4 && tries < 300; tries++) {
    const y = answer + Math.round((Math.random() < .5 ? -1 : 1) * step * (1 + Math.random() * 2.5));
    if (y <= 2026 && out.every(o => Math.abs(o - y) >= Math.max(1, step * .6))) out.push(y);
  }
  return out.length === 4 ? shuffle(out) : null;
}

const STOP = new Set(('The A An And But In On Of At For From With When Then After Before Their His Her Its They He She It This That ' +
  'These Those January February March April May June July August September October November December Monday Tuesday ' +
  'Wednesday Thursday Friday Saturday Sunday City Council First Second New One Two Three Four Five Six Seven Eight Nine Ten ' +
  'Zurich Swiss Switzerland Dutch Netherlands Brazil Brazilian Brazilians').split(' '));
/* Capitalised words that sit inside a sentence are usually names. */
function names(text) {
  const found = [];
  const re = /(?<=[\p{Ll},;] )\p{Lu}[\p{L}’'-]{3,}/gu;
  for (const m of text.matchAll(re)) if (!STOP.has(m[0].replace(/[’']s$/, ''))) found.push(m[0].replace(/[’']s$/, ''));
  return found;
}
/* How often each name appears, which names are places, and which are people. */
let nameCount = new Map();
let placeWords = new Set();
function indexNames() {
  nameCount = new Map();
  for (const e of data.events) for (const w of names(e.x)) nameCount.set(w, (nameCount.get(w) || 0) + 1);
  placeWords = new Set(Object.values(data.places).flatMap(p => p[0].split(/[^\p{L}’'-]+/u)));
}
/* A name is worth asking about when the headline uses it or the book keeps returning to it. */
const notable = (w, e) => (nameCount.get(w) || 0) >= 3 || (e.t.includes(w) && (nameCount.get(w) || 0) >= 2);
/* "Rudolf Brun": a capital before or after it marks a person, so wrong answers are people too. */
function isPerson(word) {
  if (placeWords.has(word)) return false;
  const w = escapeRe(word);
  const first = new RegExp(`(?<=[\\p{Ll},;] )\\p{Lu}\\p{Ll}+ (?:(?:de|van|von|da) )?${w}(?!\\p{L})`, 'u');
  return data.events.some(e => first.test(e.x));
}
const kindOf = w => placeWords.has(w) ? 'place' : isPerson(w) ? 'person' : /(an|ans|ant|ants|ist|ists)$/.test(w) ? 'group' : 'thing';
const escapeRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const blank = (text, word) => text.replace(new RegExp(`(?<!\\p{L})${escapeRe(word)}(?!\\p{L})`, 'giu'), '_____');

const BUILD = {
  what(level) {
    const usable = e => exact(e) && !hasYear(e.t);
    const e = pick(level, usable);
    const others = e && take(data.events.filter(x => usable(x) && x.imp <= level.maxImp), 3,
      (x, c) => apart(x, [e, ...c], level.gap));
    if (!others) return null;
    return choice(e, `Which of these happened in ${dateText(e)}?`,
      shuffle([e, ...others]).map(x => ({ label: x.t, ok: x === e })));
  },
  when(level) {
    const e = pick(level, x => exact(x) && !hasYear(x.t));
    const years = e && yearChoices(e.y, level.gap / 2);
    return years && choice(e, `When was this? “${e.t}”`, years.map(y => ({ label: yearText(y), ok: y === e.y })));
  },
  place(level) { return BUILD.when(level); },
  earlier(level) {
    const usable = e => exact(e) && !hasYear(e.t);
    const a = pick(level, usable);
    if (!a) return null;
    const range = spread(a.y, level.gap);
    const b = shuffle(pool(level, usable)).find(x => x !== a && x.t !== a.t &&
      Math.abs(x.y - a.y) >= Math.max(2, range * .5) && Math.abs(x.y - a.y) <= range * 5);
    if (!b) return null;
    const first = a.y < b.y ? a : b;
    round.used.add(b.id);
    const q = choice(first, 'Which of these happened first?',
      shuffle([a, b]).map(x => ({ label: x.t, ok: x === first })));
    q.note = `${a.t}: ${dateText(a)}. ${b.t}: ${dateText(b)}.`;
    return q;
  },
  why(level) {
    const reds = data.events.filter(e => e.why);
    const unused = reds.filter(e => !round.used.has(e.id));
    const seen = progress().seen;
    const e = shuffle(unused.filter(x => !seen[x.id]))[0] || shuffle(unused)[0];
    if (!e) return null;
    const others = take(reds, 3, (x, c) => x !== e && c.every(o => o.short !== x.short) && x.short !== e.short);
    let why = e.why.replace(/\b1\d{3}\b|\b20\d{2}\b/g, '____');
    for (const word of e.short.split(/[^\p{L}]+/u)) {
      if (word.length > 3 && !STOP.has(word)) why = blank(why, word);
    }
    return others && choice(e, 'Which turning point is being described?',
      shuffle([e, ...others]).map(x => ({ label: x.short, ok: x === e })), why);
  },
  cloze(level) {
    const usable = x => names(x.x).some(w => notable(w, x));
    const e = pick(level, usable);
    if (!e) return null;
    const answers = names(e.x).filter(w => notable(w, e))
      .sort((a, b) => e.t.includes(b) - e.t.includes(a) || b.length - a.length);
    const word = answers[0];
    const lower = e.x.toLowerCase();
    const type = kindOf(word);
    const bank = [...nameCount].filter(([w, n]) => n >= 3 && w !== word && !lower.includes(w.toLowerCase())).map(([w]) => w);
    const others = take(shuffle(bank), 3, (w, c) => kindOf(w) === type && !c.includes(w)) ||
      take(bank, 3, (w, c) => !c.includes(w));
    return others && choice(e, 'Which word is missing from the book?',
      shuffle([word, ...others]).map(w => ({ label: w, ok: w === word })), blank(e.x, word));
  },
  chapter(level) {
    const e = pick(level, x => x.part > 0 && !hasYear(x.x));
    if (!e) return null;
    const near = data.parts.map((n, i) => i).filter(i => i > 0 && i !== e.part);
    const opts = shuffle([e.part, ...shuffle(near).slice(0, 3)]).sort((a, b) => a - b);
    return choice(e, 'Which chapter is this passage from?',
      opts.map(i => ({ label: `${i}. ${data.parts[i]}`, ok: i === e.part })), e.x);
  },
  odd(level) {
    const usable = x => exact(x) && !hasYear(x.t) && x.y > 1000;
    const odd = pick(level, usable);
    if (!odd) return null;
    const window = Math.max(8, level.gap * 2);
    for (const anchor of shuffle(data.events.filter(usable)).slice(0, 60)) {
      if (Math.abs(anchor.y - odd.y) < window * 5) continue;
      const group = take(data.events.filter(x => usable(x) && x.imp <= level.maxImp &&
        Math.abs(x.y - anchor.y) <= window), 3, (x, c) => c.every(o => o.t !== x.t));
      if (!group) continue;
      const q = choice(odd, 'Three of these belong to the same period. Which one does not?',
        shuffle([odd, ...group]).map(x => ({ label: x.t, ok: x === odd })));
      q.note = [...group, odd].map(x => `${x.t}: ${dateText(x)}`).join('. ') + '.';
      return q;
    }
    return null;
  },
  slider(level) {
    const e = pick(level, x => exact(x) && !hasYear(x.t));
    return e && { type: 'slider', event: e, prompt: e.t,
      tol: Math.max(level.tol, Math.round(level.tol * Math.max(0, 1800 - e.y) / 200)) };
  },
  map(level) {
    const places = data.places;
    const box = data.map.box;
    const min = Math.max(box[2], box[3]) * .085;
    const far = (a, b) => Math.hypot(places[a][1] - places[b][1], places[a][2] - places[b][2]) >= min;
    const e = pick(level, x => places[x.pl]);
    if (!e) return null;
    const others = take(Object.keys(places), 3, (p, c) => [e.pl, ...c].every(o => far(o, p)));
    if (!others) return null;
    let text = e.t;
    for (const word of places[e.pl][0].split(/[^\p{L}]+/u)) if (word.length > 2) text = blank(text, word);
    return { type: 'map', event: e, prompt: `${text} (${dateText(e)})`,
      pins: shuffle([e.pl, ...others]).map(p => ({ code: p, ok: p === e.pl })) };
  },
  order(level) {
    const usable = x => exact(x) && !hasYear(x.t);
    const seed = pick(level, usable);
    if (!seed) return null;
    const range = spread(seed.y, level.gap);
    const rest = take(pool(level, usable).filter(x => Math.abs(x.y - seed.y) <= range * 8), 3,
      (x, c) => [seed, ...c].every(o => o.t !== x.t && Math.abs(o.y - x.y) >= Math.max(1, range / 3)));
    if (!rest) return null;
    rest.forEach(x => round.used.add(x.id));
    return { type: 'order', event: seed, prompt: 'Tap these from earliest to latest.', items: shuffle([seed, ...rest]) };
  },
};
function choice(event, prompt, options, quote) {
  return { type: 'choice', event, prompt, options, quote };
}

function makeRound(levelIndex) {
  const level = LEVELS[levelIndex];
  round = { level: levelIndex, used: new Set(), questions: [], at: 0, results: [] };
  for (const kind of shuffle(level.kinds)) {
    for (const attempt of [kind, kind, kind, 'when', 'what', 'slider']) {
      const q = BUILD[attempt](level);
      if (!q) continue;
      q.kind = attempt;
      round.used.add(q.event.id);
      round.questions.push(q);
      break;
    }
  }
}

/* ---------- screens ---------- */
function show(...nodes) {
  clearInterval(timerId);
  app.replaceChildren(...nodes.filter(Boolean));
  window.scrollTo(0, 0);
}

function home() {
  key = data = round = null;
  delete document.body.dataset.place;
  show(
    el('h1', {}, 'Three Histories Quiz'),
    el('p', { class: 'mut' }, 'Choose a place. Pass a round to unlock the next, harder level.'),
    el('div', { class: 'places' }, Object.entries(PLACES).map(([k, p]) => {
      const stars = (save[k].stars || []).reduce((a, b) => a + b, 0);
      return el('button', { class: 'place', 'data-place': k, onclick: () => choose(k) },
        el('strong', {}, p.name), p.blurb, el('br'), el('span', { class: 'stars' }, `★ ${stars} of 15`));
    })),
  );
}

async function choose(k) {
  key = k;
  document.body.dataset.place = k;
  show(el('p', { class: 'loading' }, 'Loading the book…'));
  try {
    if (!cache[k]) {
      const response = await fetch(`data/${k}.json`);
      if (!response.ok) throw new Error(response.status);
      cache[k] = await response.json();
    }
  } catch (e) {
    show(el('p', {}, 'The book could not be loaded. Check the connection and try again.'),
      el('button', { class: 'btn', onclick: () => choose(k) }, 'Try again'),
      el('button', { class: 'btn alt', onclick: home }, 'Back'));
    return;
  }
  if (key !== k) return;
  data = cache[k];
  indexNames();
  menu();
}

function menu() {
  const p = progress();
  const got = data.events.filter(e => p.got[e.id]);
  show(
    el('button', { class: 'back', onclick: home }, '← All places'),
    el('h1', {}, PLACES[key].name),
    el('p', { class: 'mut' }, `${ROUND} questions a round. Get ${PASS} right to pass.`),
    el('div', { class: 'levels' }, LEVELS.map((level, i) => {
      const open = i === 0 || p.stars[i - 1] > 0;
      return el('button', { class: 'level', disabled: !open, onclick: () => start(i) },
        el('span', { class: 'n' }, open ? String(i + 1) : '🔒'),
        el('span', {}, el('strong', {}, level.name),
          el('small', {}, open ? level.about : `Pass level ${i} to unlock`)),
        el('span', { class: 'stars', 'aria-label': `${p.stars[i]} of 3 stars` },
          '★'.repeat(p.stars[i]) + '☆'.repeat(3 - p.stars[i])));
    })),
    el('div', { class: 'card' },
      el('h3', { style: 'margin-top:0' }, 'Your timeline'),
      el('p', { class: 'mut' }, got.length
        ? `${got.length} of ${data.events.length} moments answered correctly.`
        : 'Each correct answer leaves a mark here.'),
      strip(got),
      ticks()),
    el('p', { class: 'src' }, `Questions come from “${data.book}” and its timeline. `,
      el('a', { href: data.doc, target: '_blank', rel: 'noopener' }, 'Open the book'), ' · ',
      el('a', { href: data.timeline, target: '_blank', rel: 'noopener' }, 'Open the timeline')),
  );
}

function strip(events, big) {
  return el('div', { class: 'strip' },
    events.map(e => el('i', { style: `left:${toPos(e.y) / 10}%` })),
    big ? el('i', { class: 'big', style: `left:${toPos(big.y) / 10}%` }) : null);
}
function ticks() {
  const a = PLACES[key].anchors;
  return el('div', { class: 'ticks', 'aria-hidden': 'true' },
    a.map((y, i) => el('span', { style: `left:${100 * i / (a.length - 1)}%` }, yearText(y))));
}

function start(levelIndex) {
  makeRound(levelIndex);
  ask();
}

function ask() {
  const q = round.questions[round.at];
  const level = LEVELS[round.level];
  const clock = level.seconds ? el('span', { class: 'timer' }) : null;
  const body = el('div', {});
  show(
    el('button', { class: 'back', onclick: menu }, '← Leave round'),
    el('div', { class: 'progress', 'aria-label': `Question ${round.at + 1} of ${round.questions.length}` },
      round.questions.map((_, i) => el('i', { class: i < round.results.length
        ? (round.results[i] ? 'ok' : 'no') : i === round.at ? 'now' : '' }))),
    el('div', {}, clock, el('span', { class: 'kind' }, `Level ${round.level + 1} · ${KIND_NAMES[q.kind]}`)),
    el('h2', {}, q.prompt),
    q.quote ? el('p', { class: 'quote' }, q.quote) : null,
    body,
  );

  let done = false;
  let giveUp = () => {};
  const finish = ok => {
    if (done) return;
    done = true;
    clearInterval(timerId);
    reveal(q, ok, body);
  };

  if (q.type === 'choice') {
    const buttons = q.options.map(o => el('button', { class: 'opt', onclick: () => answer(o) }, o.label));
    const answer = chosen => {
      q.options.forEach((o, i) => {
        buttons[i].disabled = true;
        if (o.ok) buttons[i].classList.add('right');
        else if (o === chosen) buttons[i].classList.add('wrong');
      });
      finish(Boolean(chosen && chosen.ok));
    };
    giveUp = () => answer(null);
    body.append(el('div', { class: 'opts' }, buttons));
  }

  if (q.type === 'slider') {
    const out = el('div', { class: 'guess', 'aria-live': 'polite' });
    let year = toYear(500);
    const range = el('input', { type: 'range', min: 0, max: 1000, value: 500, 'aria-label': 'Year on the timeline' });
    const paint = () => { out.textContent = yearText(year); };
    range.addEventListener('input', () => { year = toYear(Number(range.value)); paint(); });
    const nudge = n => el('button', { class: 'btn alt', onclick: () => {
      year = Math.min(2026, year + n);
      range.value = toPos(year);
      paint();
    } }, (n > 0 ? '+' : '−') + Math.abs(n));
    const lock = el('button', { class: 'btn', onclick: () => giveUp() }, 'Lock it in');
    const controls = el('div', { class: 'row' }, nudge(-10), nudge(-1), nudge(1), nudge(10), lock);
    giveUp = () => {
      range.disabled = true;
      controls.querySelectorAll('button').forEach(b => { b.disabled = true; });
      const off = Math.abs(year - q.event.y);
      q.note = `You said ${yearText(year)}; it was ${dateText(q.event)}. ` +
        (off === 0 ? 'Spot on!' : `${off.toLocaleString('en')} years off (allowed: ${q.tol}).`);
      finish(off <= q.tol);
    };
    paint();
    body.append(out, range, ticks(), el('p', { class: 'mut' }, `Within ${q.tol} years counts.`), controls);
  }

  if (q.type === 'map') {
    const box = data.map.box;
    const r = Math.max(box[2], box[3]) * .032;
    const letters = 'ABCD';
    const map = svg('svg', { class: 'map', viewBox: box.join(' '), role: 'group', 'aria-label': 'Map with four places' });
    data.map.layers.forEach(([cls, d]) => map.append(svg('path', { class: cls, d })));
    const pins = q.pins.map((pin, i) => {
      const [, x, y] = data.places[pin.code];
      const label = svg('text', { x, y, 'font-size': r * 1.15 });
      label.textContent = letters[i];
      const g = svg('g', { class: 'pin' }, svg('circle', { cx: x, cy: y, r }), label);
      g.addEventListener('click', () => answer(i));
      map.append(g);
      return g;
    });
    const buttons = q.pins.map((pin, i) => el('button', { class: 'opt', onclick: () => answer(i) },
      el('strong', {}, letters[i] + '  '), data.places[pin.code][0]));
    let answered = false;
    const answer = chosen => {
      if (answered) return;
      answered = true;
      q.pins.forEach((pin, i) => {
        const cls = pin.ok ? 'right' : i === chosen ? 'wrong' : null;
        if (cls) { pins[i].classList.add(cls); buttons[i].classList.add(cls); }
        buttons[i].disabled = true;
      });
      finish(chosen != null && q.pins[chosen].ok);
    };
    giveUp = () => answer(null);
    body.append(map, el('div', { class: 'opts' }, buttons));
  }

  if (q.type === 'order') {
    const chosen = [];
    const buttons = q.items.map(item => el('button', { class: 'opt', onclick: () => tap(item) }, item.t));
    const check = el('button', { class: 'btn', disabled: true, onclick: () => giveUp() }, 'Check order');
    const paint = () => {
      buttons.forEach((b, i) => {
        const n = chosen.indexOf(q.items[i]);
        b.classList.toggle('picked', n >= 0);
        b.querySelector('.badge')?.remove();
        if (n >= 0) b.prepend(el('span', { class: 'badge' }, String(n + 1)));
      });
      check.disabled = chosen.length < q.items.length;
    };
    const tap = item => {
      const n = chosen.indexOf(item);
      if (n >= 0) chosen.splice(n, 1); else chosen.push(item);
      paint();
    };
    giveUp = () => {
      const right = q.items.slice().sort((a, b) => a.y - b.y);
      const ok = chosen.length === right.length && right.every((x, i) => chosen[i] === x);
      buttons.forEach(b => { b.disabled = true; });
      check.disabled = true;
      q.note = 'Correct order: ' + right.map(x => `${x.t} (${yearText(x.y)})`).join(' → ');
      finish(ok);
    };
    body.append(el('div', { class: 'opts' }, buttons), el('div', { class: 'row' }, check));
  }

  if (clock) {
    const end = Date.now() + level.seconds * 1000;
    const tick = () => {
      const left = Math.max(0, Math.ceil((end - Date.now()) / 1000));
      clock.textContent = `⏱ ${left}s`;
      if (left === 0) { clearInterval(timerId); giveUp(); }
    };
    timerId = setInterval(tick, 250);
    tick();
  }
}

function sourceBlock(e) {
  const tabs = data.tabs;
  const tab = tabs[e.part];
  const chapter = e.part > 0 ? `Chapter ${e.part}: ${data.parts[e.part]}` : data.parts[0];
  return [
    el('p', { class: 'quote' }, e.x),
    el('p', { class: 'src' }, `${data.book} · ${chapter}${e.sec ? ` · “${e.sec}”` : ''}`),
    el('p', { class: 'links' },
      el('a', { href: data.doc + (tab ? '#' + tab : ''), target: '_blank', rel: 'noopener' }, 'Read the chapter'),
      el('a', { href: `${data.timeline}#e-${e.id}`, target: '_blank', rel: 'noopener' }, 'See it on the timeline')),
  ];
}

function reveal(q, ok, body) {
  const e = q.event;
  const p = progress();
  round.results.push(ok);
  p.seen[e.id] = 1;
  if (ok) p.got[e.id] = 1;
  persist();
  app.querySelectorAll('.progress i')[round.at].className = ok ? 'ok' : 'no';
  const last = round.at === round.questions.length - 1;
  const next = el('button', { class: 'btn', onclick: () => {
    if (last) summary(); else { round.at++; ask(); }
  } }, last ? 'See the result' : 'Next question');
  const card = el('div', { class: 'card', 'aria-live': 'polite' },
    el('p', { class: 'verdict ' + (ok ? 'ok' : 'no') }, ok ? '✓ Correct' : '✗ Not quite'),
    q.note ? el('p', {}, q.note) : null,
    el('strong', {}, `${dateText(e)} · ${e.t}`),
    strip([], e), ticks(),
    sourceBlock(e),
    el('div', { class: 'row' }, next));
  body.append(card);
  card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function summary() {
  const right = round.results.filter(Boolean).length;
  const total = round.questions.length;
  const passed = right >= PASS;
  const stars = passed ? Math.min(3, right - PASS + 1) : 0;
  const p = progress();
  p.stars[round.level] = Math.max(p.stars[round.level], stars);
  persist();
  const nextLevel = round.level + 1;
  const missed = round.questions.filter((_, i) => !round.results[i]);
  const headline = !passed ? 'Almost there'
    : nextLevel < LEVELS.length ? 'Round passed!' : `Grand Master of ${PLACES[key].name}!`;
  show(
    el('h1', {}, headline),
    el('div', { class: 'card' },
      el('p', { class: 'guess' }, `${right} / ${total}`),
      el('p', { class: 'guess stars' }, '★'.repeat(stars) + '☆'.repeat(3 - stars)),
      el('p', {}, passed
        ? (nextLevel < LEVELS.length ? `Level ${nextLevel + 1}, ${LEVELS[nextLevel].name}, is open.` : 'You have passed the hardest level.')
        : `You need ${PASS} to pass. Read what you missed and try again.`),
      el('div', { class: 'row' },
        passed && nextLevel < LEVELS.length
          ? el('button', { class: 'btn', onclick: () => start(nextLevel) }, `Play level ${nextLevel + 1}`) : null,
        el('button', { class: passed ? 'btn alt' : 'btn', onclick: () => start(round.level) },
          passed ? 'Play this level again' : 'Try again'),
        el('button', { class: 'btn alt', onclick: menu }, 'Levels'))),
    missed.length ? el('h3', {}, 'Worth another read') : null,
    ...missed.map(q => el('details', { class: 'card' },
      el('summary', {}, `${dateText(q.event)} · ${q.event.t}`), sourceBlock(q.event))),
  );
}

home();
