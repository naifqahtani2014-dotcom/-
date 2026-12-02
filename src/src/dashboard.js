'use strict';
// داشبورد التذاكر: خادم HTTP بدون مكتبات إضافية، يشتغل داخل نفس عملية البوت
const http = require('http');
const crypto = require('crypto');
const { PermissionFlagsBits, ChannelType } = require('discord.js');
const db = require('./db');
const ticket = require('./handlers/ticket');

const PORT = Number(process.env.SERVER_PORT || process.env.PORT || 3000);
const BASE_URL = (process.env.BASE_URL || '').trim().replace(/\/auth\/callback\/?$/, '').replace(/\/+$/, '');
const CLIENT_SECRET = (process.env.CLIENT_SECRET || '').trim();
const SECURE = BASE_URL.startsWith('https://');
const SECRET =
  process.env.SESSION_SECRET ||
  crypto.createHash('sha256').update('dashboard:' + (process.env.TOKEN || '')).digest('hex');
const API = 'https://discord.com/api/v10';
const SESSION_MS = 7 * 24 * 60 * 60 * 1000;

const PAGE = `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>لوحة تحكم سند</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Arabic:wght@400;500;600;700&display=swap" rel="stylesheet">
<style>
:root {
  --paper: #f5f9f6;
  --surface: #ffffff;
  --ink: #10261a;
  --muted: #5d7266;
  --line: #dce8e0;
  --green: #1c9c55;
  --green-deep: #137a41;
  --green-tint: #e4f4ea;
  --rail: #0e2a1b;
  --rail-ink: #d9eee0;
  --rail-dim: #8fb09c;
  --danger: #c43d3d;
  --danger-tint: #fbeaea;
}
@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) {
    --paper: #0b1711; --surface: #12241a; --ink: #e5f2ea; --muted: #8fab9b; --line: #223a2c;
    --green: #35c477; --green-deep: #5fd693; --green-tint: #173826; --rail: #08120d;
    --danger: #ef7676; --danger-tint: #35191a;
  }
}
* { box-sizing: border-box; }
html { background: var(--paper); }
body {
  margin: 0; color: var(--ink); background: var(--paper);
  font-family: "IBM Plex Sans Arabic", system-ui, "Segoe UI", Tahoma, sans-serif;
  font-size: 15px; line-height: 1.7;
}
button, input, select { font: inherit; color: inherit; }
:focus-visible { outline: 3px solid var(--green); outline-offset: 2px; }
[hidden] { display: none !important; }

/* ---------- الدخول ---------- */
.gate { min-height: 100vh; display: grid; place-items: center; padding: 24px 16px; }
.gate-box { width: min(420px, 100%); text-align: center; }
.mark {
  width: 64px; height: 64px; margin: 0 auto 20px; border-radius: 18px; background: var(--rail);
  display: grid; place-items: center;
}
.mark svg { width: 32px; height: 32px; stroke: #6fe3a2; }
.gate h1 { font-size: 28px; line-height: 1.3; margin: 0 0 8px; font-weight: 700; }
.gate p { color: var(--muted); margin: 0 0 28px; }
.gate .hint { margin-top: 20px; font-size: 13px; }

/* ---------- الأزرار ---------- */
.btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 8px; min-height: 42px;
  padding: 8px 20px; border: 0; border-radius: 10px; cursor: pointer; font-weight: 600;
  background: var(--green); color: #fff; text-decoration: none; transition: background .15s;
}
.btn:hover { background: var(--green-deep); }
.btn:disabled { opacity: .55; cursor: default; }
.btn.ghost { background: transparent; color: var(--ink); border: 1px solid var(--line); }
.btn.ghost:hover { background: var(--green-tint); }
.btn.danger { background: transparent; color: var(--danger); border: 1px solid var(--line); }
.btn.danger:hover { background: var(--danger-tint); }
.btn.small { min-height: 34px; padding: 4px 14px; font-size: 14px; }

/* ---------- الهيكل ---------- */
.shell { display: grid; grid-template-columns: 252px 1fr; min-height: 100vh; }
.rail {
  background: var(--rail); color: var(--rail-ink); padding: 22px 14px;
  position: sticky; top: 0; height: 100vh; display: flex; flex-direction: column; gap: 22px;
}
.brand { display: flex; align-items: center; gap: 10px; padding: 0 8px; font-weight: 700; font-size: 18px; color: #fff; }
.brand svg { width: 26px; height: 26px; stroke: #6fe3a2; flex: none; }
.picker { position: relative; }
.picker select {
  width: 100%; appearance: none; background: rgba(255,255,255,.07); border: 1px solid rgba(255,255,255,.12);
  color: #fff; border-radius: 10px; padding: 10px 12px; cursor: pointer;
}
.picker select option { color: #10261a; }
.nav { display: flex; flex-direction: column; gap: 2px; }
.nav button {
  display: flex; align-items: center; gap: 12px; width: 100%; text-align: start; padding: 10px 12px;
  background: none; border: 0; border-radius: 10px; color: var(--rail-dim); cursor: pointer; font-weight: 500;
}
.nav button svg { width: 20px; height: 20px; stroke: currentColor; flex: none; }
.nav button:hover { color: #fff; background: rgba(255,255,255,.06); }
.nav button[aria-current="page"] { color: #fff; background: rgba(111,227,162,.16); }
.nav button[aria-current="page"] svg { stroke: #6fe3a2; }
.me { margin-top: auto; display: flex; align-items: center; gap: 10px; padding: 8px; font-size: 14px; }
.me img { width: 34px; height: 34px; border-radius: 50%; background: #1f4531; }
.me a { color: var(--rail-dim); font-size: 13px; }
.me .who { min-width: 0; }
.me .who b { display: block; color: #fff; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

main { min-width: 0; padding: 36px clamp(16px, 4vw, 56px) 80px; max-width: 1100px; width: 100%; }
.top { display: flex; align-items: center; gap: 14px; margin-bottom: 28px; }
.top img { width: 46px; height: 46px; border-radius: 14px; background: var(--green-tint); }
.top h1 { margin: 0; font-size: 26px; line-height: 1.3; font-weight: 700; }
.top span { color: var(--muted); font-size: 14px; }

.block { border-top: 1px solid var(--line); padding: 26px 0 8px; }
.block:first-of-type { border-top: 0; padding-top: 0; }
.block h2 { margin: 0 0 4px; font-size: 18px; font-weight: 600; }
.block > p { margin: 0 0 18px; color: var(--muted); max-width: 62ch; }

/* ---------- شريط الأرقام (تذكرة بخط تمزيق) ---------- */
.stub {
  display: grid; grid-template-columns: repeat(4, 1fr); background: var(--surface);
  border: 1px solid var(--line); border-radius: 16px; margin-bottom: 34px; position: relative;
}
.stub > div { padding: 22px 24px; position: relative; }
.stub > div + div { border-inline-start: 2px dashed var(--line); }
.stub > div + div::before, .stub > div + div::after {
  content: ""; position: absolute; inset-inline-start: -11px; width: 20px; height: 20px; border-radius: 50%;
  background: var(--paper); border: 1px solid var(--line);
}
.stub > div + div::before { top: -11px; clip-path: inset(50% 0 0 0); }
.stub > div + div::after { bottom: -11px; clip-path: inset(0 0 50% 0); }
.stub b { display: block; font-size: 34px; line-height: 1.2; font-weight: 700; color: var(--green-deep); font-variant-numeric: tabular-nums; }
.stub span { color: var(--muted); font-size: 14px; }

/* ---------- جداول وقوائم ---------- */
.table { width: 100%; border-collapse: collapse; }
.table th { text-align: start; color: var(--muted); font-weight: 500; font-size: 13px; padding: 8px 12px; border-bottom: 1px solid var(--line); }
.table td { padding: 12px; border-bottom: 1px solid var(--line); vertical-align: middle; }
.table tr:last-child td { border-bottom: 0; }
.who-cell { display: flex; align-items: center; gap: 8px; }
.who-cell img { width: 26px; height: 26px; border-radius: 50%; background: var(--green-tint); }
.pill { display: inline-block; padding: 2px 10px; border-radius: 99px; background: var(--green-tint); color: var(--green-deep); font-size: 13px; font-weight: 500; }
.pill.warn { background: #fdf0d5; color: #8a5a00; }
@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) .pill.warn { background: #3a2e12; color: #f1c260; } }
.empty { padding: 28px 0; color: var(--muted); }

.row { display: flex; flex-wrap: wrap; gap: 10px; align-items: end; margin-bottom: 14px; }
.field { display: flex; flex-direction: column; gap: 4px; min-width: 200px; flex: 1 1 220px; max-width: 360px; }
.field.narrow { flex: 0 1 140px; min-width: 110px; }
.field label { font-size: 13px; color: var(--muted); font-weight: 500; }
input, select.in {
  min-height: 42px; padding: 8px 12px; border: 1px solid var(--line); border-radius: 10px; background: var(--surface); width: 100%;
}
input:hover, select.in:hover { border-color: var(--green); }

.chips { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 14px; }
.chip {
  display: inline-flex; align-items: center; gap: 8px; padding: 4px 6px 4px 12px; border: 1px solid var(--line);
  border-radius: 99px; background: var(--surface); font-size: 14px;
}
.chip i { width: 10px; height: 10px; border-radius: 50%; flex: none; background: #99aab5; }
.chip button {
  width: 24px; height: 24px; border-radius: 50%; border: 0; background: transparent; color: var(--muted); cursor: pointer; line-height: 1;
}
.chip button:hover { background: var(--danger-tint); color: var(--danger); }

.type {
  display: grid; grid-template-columns: 56px 1fr auto; gap: 16px; align-items: start; padding: 18px 0; border-bottom: 1px solid var(--line);
}
.type:last-child { border-bottom: 0; }
.type .em { width: 56px; height: 56px; border-radius: 16px; background: var(--green-tint); display: grid; place-items: center; font-size: 28px; }
.type h3 { margin: 0 0 8px; font-size: 16px; font-weight: 600; }
.type .chips { margin-bottom: 8px; }
.type .add { display: flex; gap: 8px; flex-wrap: wrap; }
.type .add select { max-width: 240px; min-height: 34px; padding: 2px 10px; }
.quick { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 4px; }
.quick button { width: 36px; height: 36px; border: 1px solid var(--line); border-radius: 10px; background: var(--surface); cursor: pointer; font-size: 18px; }
.quick button:hover { background: var(--green-tint); }

.rank { display: grid; grid-template-columns: 44px 1fr auto; gap: 14px; align-items: center; padding: 14px 0; border-bottom: 1px solid var(--line); }
.rank:last-child { border-bottom: 0; }
.rank .n { font-size: 22px; font-weight: 700; color: var(--green-deep); text-align: center; font-variant-numeric: tabular-nums; }

.ranks .rank:nth-child(-n+3) .n { font-size: 26px; }
.rank .nums { text-align: end; }
.rank .nums b { font-size: 18px; }
.rank small { color: var(--muted); display: block; }

.toasts { position: fixed; bottom: 20px; inset-inline-start: 20px; display: grid; gap: 8px; z-index: 50; }
.toast { background: var(--rail); color: #fff; padding: 10px 16px; border-radius: 10px; font-weight: 500; max-width: 340px; border-inline-start: 4px solid #6fe3a2; }
.toast.err { border-inline-start-color: #ff8a8a; }

@media (max-width: 860px) {
  .shell { grid-template-columns: minmax(0, 1fr); }
  .rail { position: static; height: auto; padding: 14px 12px; gap: 12px; }
  .nav { flex-direction: row; overflow-x: auto; padding-bottom: 4px; }
  .nav button { width: auto; white-space: nowrap; padding: 8px 12px; }
  .me { margin-top: 0; }
  main { padding-top: 24px; }
  .stub { grid-template-columns: 1fr 1fr; }
  .stub > div:nth-child(3) { border-inline-start: 0; border-top: 2px dashed var(--line); }
  .stub > div:nth-child(4) { border-top: 2px dashed var(--line); }
  .stub > div:nth-child(3)::before, .stub > div:nth-child(3)::after { display: none; }
  .type { grid-template-columns: 48px 1fr; }
  .type .em { width: 48px; height: 48px; font-size: 24px; }
  .type > .btn { grid-column: 1 / -1; justify-self: start; }
  .table { display: block; overflow-x: auto; }
}
@media (prefers-reduced-motion: reduce) { * { transition: none !important; } }
</style>
</head>
<body>
<div id="app"></div>
<div class="toasts" id="toasts" role="status" aria-live="polite"></div>

<script>
const ICONS = {
  logo: '<path d="M4 8a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-2a2 2 0 0 0 0-4z"/><path d="M14 6v12" stroke-dasharray="2 2.4"/>',
  overview: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  settings: '<path d="M4 7h9m4 0h3M4 17h3m4 0h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  types: '<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1.2"/>',
  points: '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.5 2.9 1-6.1L3.2 9.5l6.1-.9z"/>',
  board: '<path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H4v2a3 3 0 0 0 4 2.8M16 6h4v2a3 3 0 0 1-4 2.8M12 13v4M8 21h8M10 17h4"/>',
  panel: '<path d="M21 3 3 10l7 3 3 7z"/><path d="M10 13 21 3"/>',
};
const icon = (n) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('fill', 'none'); s.setAttribute('stroke-width', '1.8'); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round'); s.setAttribute('aria-hidden', 'true'); s.innerHTML = ICONS[n]; return s; };

const TABS = [
  ['overview', 'نظرة عامة'], ['settings', 'الإعدادات'], ['types', 'خيارات التذاكر'],
  ['points', 'النقاط'], ['board', 'لوحة الصدارة'], ['panel', 'لوحة فتح التذاكر'],
];
const EMOJIS = ['📢', '❓', '🤝', '🛠️', '🎁', '⚠️', '💬', '📝'];

function store(k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch {} return null; }
const S = { user: null, guilds: [], gid: store('gid'), data: null, tab: 'overview', loading: true };

function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v === true) e.setAttribute(k, '');
    else if (v !== false && v != null) e.setAttribute(k, v);
  }
  for (const c of kids.flat(Infinity)) {
    if (c == null || c === false) continue;
    e.append(c.nodeType ? c : document.createTextNode(String(c)));
  }
  return e;
}

function toast(msg, err) {
  const t = h('div', { class: 'toast' + (err ? ' err' : '') }, msg);
  document.getElementById('toasts').append(t);
  setTimeout(() => t.remove(), 3500);
}

async function api(path, opts = {}) {
  const r = await fetch('/api' + path, {
    method: opts.method || 'GET',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'dashboard' },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  if (r.status === 401) { S.user = null; render(); throw new Error('انتهت الجلسة، سجّل الدخول من جديد.'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'صار خطأ.');
  return j;
}

async function load() {
  S.data = await api('/guilds/' + S.gid);
}

async function act(fn, okMsg) {
  try {
    await fn();
    await load();
    if (okMsg) toast(okMsg);
  } catch (e) { toast(e.message, true); }
  const y = scrollY; render(); scrollTo(0, y);
}

const ago = (ts) => {
  const m = Math.max(0, Math.round((Date.now() - ts) / 60000));
  const rtf = new Intl.RelativeTimeFormat('ar', { numeric: 'always' });
  if (m < 60) return rtf.format(-m, 'minute');
  if (m < 1440) return rtf.format(-Math.round(m / 60), 'hour');
  return rtf.format(-Math.round(m / 1440), 'day');
};
const num = (n) => new Intl.NumberFormat('ar-EG-u-nu-latn').format(n);

/* ---------- العناصر المشتركة ---------- */

function select(options, value, placeholder, onchange, id) {
  const sel = h('select', { class: 'in', id, onchange: (e) => onchange && onchange(e.target.value) },
    h('option', { value: '' }, placeholder),
    options.map((o) => h('option', { value: o.id, selected: o.id === value }, o.name)));
  return sel;
}

function who(id) {
  const p = (S.data.people || {})[id] || { name: 'عضو غير معروف', avatar: null };
  return h('span', { class: 'who-cell' }, p.avatar ? h('img', { src: p.avatar, alt: '', loading: 'lazy' }) : null, p.name);
}

function roleChip(id, onremove) {
  const r = S.data.options.roles.find((x) => x.id === id);
  const color = r && /^#[0-9a-f]{6}$/i.test(r.color) && r.color !== '#000000' ? r.color : '';
  const dot = h('i'); if (color) dot.style.background = color;
  return h('span', { class: 'chip' }, dot, r ? r.name : 'رتبة محذوفة',
    onremove ? h('button', { 'aria-label': 'إزالة ' + (r ? r.name : 'الرتبة'), onclick: onremove }, '✕') : null);
}

/* ---------- الصفحات ---------- */

function viewOverview() {
  const d = S.data, st = d.stats;
  const stub = h('div', { class: 'stub' },
    h('div', {}, h('b', {}, num(st.open)), h('span', {}, 'تذاكر مفتوحة')),
    h('div', {}, h('b', {}, num(st.unclaimed)), h('span', {}, 'تنتظر استلام')),
    h('div', {}, h('b', {}, num(st.total)), h('span', {}, 'تذاكر منذ البداية')),
    h('div', {}, h('b', {}, st.avgRating == null ? '—' : st.avgRating), h('span', {}, 'متوسط التقييم من 5')));
  const list = d.tickets.length
    ? h('table', { class: 'table' },
        h('thead', {}, h('tr', {}, ['التذكرة', 'النوع', 'صاحبها', 'المستلم', 'منذ'].map((t) => h('th', {}, t)))),
        h('tbody', {}, d.tickets.map((t) => h('tr', {},
          h('td', {}, '#' + t.number),
          h('td', {}, t.type ? h('span', { class: 'pill' }, t.type) : '—'),
          h('td', {}, who(t.ownerId)),
          h('td', {}, t.claimedBy ? who(t.claimedBy) : h('span', { class: 'pill warn' }, 'بدون استلام')),
          h('td', {}, ago(t.createdAt))))))
    : h('p', { class: 'empty' }, 'ما فيه تذاكر مفتوحة الحين.');
  return [stub, h('section', { class: 'block' }, h('h2', {}, 'التذاكر المفتوحة'), list)];
}

function viewSettings() {
  const d = S.data, o = d.options;
  const draft = { ...d.settings };
  const fields = [
    ['categoryId', 'كاتيجوري التذاكر', 'التذاكر الجديدة تنفتح داخلها.', o.categories, 'بدون كاتيجوري'],
    ['ratingChannelId', 'روم التقييمات', 'يوصل فيه تقييم الأعضاء للإداريين.', o.textChannels, 'بدون روم'],
    ['pointsChannelId', 'روم النقاط', 'أمر /points يشتغل فيه فقط. اتركه فاضي ليشتغل في أي روم.', o.textChannels, 'أي روم'],
  ];
  const unused = o.roles.filter((r) => !d.staffRoles.includes(r.id));
  let newRole = '';
  return [
    h('section', { class: 'block' }, h('h2', {}, 'الرومات'),
      h('p', {}, 'اختر مكان التذاكر والتقييمات والنقاط.'),
      h('div', { class: 'row' }, fields.map(([k, label, hint, opts, empty]) =>
        h('div', { class: 'field' }, h('label', { for: k }, label), select(opts, draft[k], empty, (v) => (draft[k] = v), k)))),
      h('p', {}, fields.map((f) => f[2]).join(' ')),
      h('button', { class: 'btn', onclick: () => act(() => api('/guilds/' + S.gid + '/settings', { method: 'PUT', body: draft }), 'تم حفظ الرومات') }, 'حفظ الرومات')),
    h('section', { class: 'block' }, h('h2', {}, 'رتب الإدارة'),
      h('p', {}, 'هذي الرتب ترى التذاكر وتستلمها وتكسب نقاط.'),
      d.staffRoles.length
        ? h('div', { class: 'chips' }, d.staffRoles.map((id) => roleChip(id, () => act(() => api('/guilds/' + S.gid + '/staff-roles', { method: 'POST', body: { roleId: id, action: 'remove' } }), 'تمت إزالة الرتبة'))))
        : h('p', { class: 'empty' }, 'ما أضفت رتب إدارة. بدونها ما تنفتح تذاكر.'),
      h('div', { class: 'row' },
        h('div', { class: 'field' }, h('label', { for: 'newRole' }, 'إضافة رتبة'), select(unused, '', 'اختر رتبة', (v) => (newRole = v), 'newRole')),
        h('button', { class: 'btn', onclick: () => newRole ? act(() => api('/guilds/' + S.gid + '/staff-roles', { method: 'POST', body: { roleId: newRole, action: 'add' } }), 'تمت إضافة الرتبة') : toast('اختر رتبة أول.', true) }, 'إضافة رتبة'))),
  ];
}

function viewTypes() {
  const d = S.data;
  const draft = { name: '', emoji: '' };
  const emojiInput = h('input', { id: 'tEmoji', maxlength: '60', placeholder: '📢', oninput: (e) => (draft.emoji = e.target.value) });
  const types = d.types.length
    ? d.types.map((t) => {
        let pick = '';
        const free = d.staffRoles.filter((id) => !t.roles.includes(id)).map((id) => d.options.roles.find((r) => r.id === id)).filter(Boolean);
        return h('div', { class: 'type' },
          h('div', { class: 'em', 'aria-hidden': 'true' }, t.emoji.startsWith('<') ? '🏷️' : t.emoji),
          h('div', {},
            h('h3', {}, t.name),
            t.roles.length
              ? h('div', { class: 'chips' }, t.roles.map((id) => roleChip(id, () => act(() => api('/guilds/' + S.gid + '/types/role', { method: 'POST', body: { name: t.name, roleId: id, action: 'remove' } }), 'تمت إزالة الرتبة'))))
              : h('p', { class: 'empty', style: 'padding:0 0 8px' }, 'يمنشن كل رتب الإدارة.'),
            free.length ? h('div', { class: 'add' },
              select(free, '', 'رتبة للمنشن', (v) => (pick = v)),
              h('button', { class: 'btn ghost small', onclick: () => pick ? act(() => api('/guilds/' + S.gid + '/types/role', { method: 'POST', body: { name: t.name, roleId: pick, action: 'add' } }), 'تمت إضافة الرتبة') : toast('اختر رتبة أول.', true) }, 'إضافة للمنشن')) : null),
          h('button', { class: 'btn danger small', onclick: () => confirm('حذف الخيار «' + t.name + '»؟') && act(() => api('/guilds/' + S.gid + '/types/remove', { method: 'POST', body: { name: t.name } }), 'تم حذف الخيار') }, 'حذف'));
      })
    : h('p', { class: 'empty' }, 'ما فيه خيارات. العضو يفتح التذكرة مباشرة بدون قائمة.');
  return [
    h('section', { class: 'block' }, h('h2', {}, 'الخيارات الحالية'),
      h('p', {}, 'تظهر للعضو في قائمة قبل فتح التذكرة. كل خيار يقدر يمنشن رتب محددة بدل كل الإدارة.'),
      types),
    h('section', { class: 'block' }, h('h2', {}, 'إضافة خيار'),
      h('div', { class: 'row' },
        h('div', { class: 'field' }, h('label', { for: 'tName' }, 'الاسم'), h('input', { id: 'tName', maxlength: '80', placeholder: 'شكوى', oninput: (e) => (draft.name = e.target.value) })),
        h('div', { class: 'field narrow' }, h('label', { for: 'tEmoji' }, 'الإيموجي'), emojiInput),
        h('button', { class: 'btn', onclick: () => act(() => api('/guilds/' + S.gid + '/types', { method: 'POST', body: draft }), 'تمت إضافة الخيار') }, 'إضافة خيار')),
      h('div', { class: 'quick', 'aria-label': 'إيموجي سريع' }, EMOJIS.map((e) => h('button', { type: 'button', 'aria-label': e, onclick: () => { emojiInput.value = e; draft.emoji = e; } }, e)))),
  ];
}

function viewPoints() {
  const d = S.data, cfg = d.pointsConfig;
  const draft = { perClaim: cfg.perClaim }, ms = { tickets: '', points: '' };
  return [
    h('section', { class: 'block' }, h('h2', {}, 'نقاط الاستلام'),
      h('p', {}, 'كم نقطة يحصل الإداري عن كل تذكرة يستلمها.'),
      h('div', { class: 'row' },
        h('div', { class: 'field narrow' }, h('label', { for: 'pc' }, 'نقاط التذكرة'), h('input', { id: 'pc', type: 'number', min: '0', max: '1000', value: cfg.perClaim, oninput: (e) => (draft.perClaim = e.target.value) })),
        h('button', { class: 'btn', onclick: () => act(() => api('/guilds/' + S.gid + '/points', { method: 'PUT', body: draft }), 'تم حفظ النقاط') }, 'حفظ'))),
    h('section', { class: 'block' }, h('h2', {}, 'المكافآت'),
      h('p', {}, 'مكافأة إضافية عند وصول الإداري لعدد معين من التذاكر المستلمة.'),
      cfg.milestones.length
        ? h('div', { class: 'chips' }, cfg.milestones.map((m) => h('span', { class: 'chip' }, \`عند \${num(m.tickets)} تذكرة: +\${num(m.points)} نقطة\`,
            h('button', { 'aria-label': 'حذف المكافأة', onclick: () => act(() => api('/guilds/' + S.gid + '/milestones', { method: 'POST', body: { tickets: m.tickets, action: 'remove' } }), 'تم حذف المكافأة') }, '✕'))))
        : h('p', { class: 'empty' }, 'ما فيه مكافآت.'),
      h('div', { class: 'row' },
        h('div', { class: 'field narrow' }, h('label', { for: 'mt' }, 'عدد التذاكر'), h('input', { id: 'mt', type: 'number', min: '1', oninput: (e) => (ms.tickets = e.target.value) })),
        h('div', { class: 'field narrow' }, h('label', { for: 'mp' }, 'نقاط المكافأة'), h('input', { id: 'mp', type: 'number', min: '0', oninput: (e) => (ms.points = e.target.value) })),
        h('button', { class: 'btn', onclick: () => act(() => api('/guilds/' + S.gid + '/milestones', { method: 'POST', body: { ...ms, action: 'set' } }), 'تم حفظ المكافأة') }, 'حفظ مكافأة'))),
  ];
}

function viewBoard() {
  const d = S.data;
  return [h('section', { class: 'block' }, h('h2', {}, 'الأعلى نقاطاً'),
    h('p', {}, 'ترتيب الإداريين حسب النقاط.'),
    d.leaderboard.length
      ? h('div', { class: 'ranks' }, d.leaderboard.map((r, i) => h('div', { class: 'rank' },
          h('div', { class: 'n' }, num(i + 1)),
          h('div', {}, who(r.id), h('small', {}, r.avg == null ? 'بدون تقييمات' : \`\${r.avg} من 5 (\${num(r.ratingCount)} تقييم)\`)),
          h('div', { class: 'nums' }, h('b', {}, num(r.points) + ' نقطة'), h('small', {}, num(r.claimed) + ' تذكرة')))))
      : h('p', { class: 'empty' }, 'ما فيه بيانات للحين. تظهر بعد ما يستلم الإداريون تذاكر.')),
  ];
}

function viewPanel() {
  const d = S.data;
  let ch = '';
  return [h('section', { class: 'block' }, h('h2', {}, 'إرسال اللوحة'),
    h('p', {}, 'ترسل رسالة فيها زر «فتح تذكرة» في الروم اللي تختاره. الأعضاء يضغطونه لفتح تذكرة.'),
    h('div', { class: 'row' },
      h('div', { class: 'field' }, h('label', { for: 'pch' }, 'الروم'), select(d.options.textChannels, '', 'اختر روم', (v) => (ch = v), 'pch')),
      h('button', { class: 'btn', onclick: () => ch ? act(() => api('/guilds/' + S.gid + '/panel', { method: 'POST', body: { channelId: ch } }), 'تم إرسال اللوحة') : toast('اختر روم أول.', true) }, 'إرسال اللوحة')))];
}

const VIEWS = { overview: viewOverview, settings: viewSettings, types: viewTypes, points: viewPoints, board: viewBoard, panel: viewPanel };

/* ---------- الهيكل ---------- */

function gate() {
  return h('div', { class: 'gate' }, h('div', { class: 'gate-box' },
    h('div', { class: 'mark' }, icon('logo')),
    h('h1', {}, 'لوحة تحكم سند'),
    h('p', {}, 'أدر التذاكر والرتب والنقاط من مكان واحد. الدخول للإداريين فقط.'),
    h('a', { class: 'btn', href: '/auth/login' }, 'تسجيل الدخول بديسكورد'),
    S.error ? h('p', { class: 'hint' }, S.error) : null));
}

function shell() {
  const rail = h('aside', { class: 'rail' },
    h('div', { class: 'brand' }, icon('logo'), 'سند'),
    S.guilds.length > 1
      ? h('div', { class: 'picker' }, h('select', { 'aria-label': 'السيرفر', onchange: async (e) => { S.gid = e.target.value; store('gid', S.gid); S.data = null; render(); await refresh(); } },
          S.guilds.map((g) => h('option', { value: g.id, selected: g.id === S.gid }, g.name))))
      : null,
    h('nav', { class: 'nav', 'aria-label': 'الأقسام' }, TABS.map(([k, label]) =>
      h('button', { 'aria-current': S.tab === k ? 'page' : null, onclick: () => { S.tab = k; render(); scrollTo(0, 0); } }, icon(k), label))),
    h('div', { class: 'me' }, h('img', { src: S.user.avatar, alt: '' }), h('div', { class: 'who' }, h('b', {}, S.user.name), h('a', { href: '/auth/logout' }, 'تسجيل الخروج'))));

  let content;
  if (!S.guilds.length) content = h('p', { class: 'empty' }, 'ما لقيت سيرفر عندك فيه صلاحية Administrator والبوت موجود فيه.');
  else if (!S.data) content = h('p', { class: 'empty' }, 'جاري التحميل…');
  else content = [
    h('div', { class: 'top' }, S.data.guild.icon ? h('img', { src: S.data.guild.icon, alt: '' }) : null,
      h('div', {}, h('h1', {}, TABS.find((t) => t[0] === S.tab)[1]), h('span', {}, S.data.guild.name))),
    VIEWS[S.tab](),
  ];
  return h('div', { class: 'shell' }, rail, h('main', {}, content));
}

function render() {
  const app = document.getElementById('app');
  app.replaceChildren(S.loading ? h('div', { class: 'gate' }, 'جاري التحميل…') : S.user ? shell() : gate());
}

async function refresh() {
  try {
    if (!S.guilds.some((g) => g.id === S.gid)) S.gid = S.guilds[0] && S.guilds[0].id;
    if (S.gid) { store('gid', S.gid); await load(); }
  } catch (e) { toast(e.message, true); }
  render();
}

(async () => {
  try {
    S.user = (await api('/me')).user;
    S.guilds = (await api('/guilds')).guilds;
  } catch (e) { S.user = null; }
  S.loading = false;
  render();
  if (S.user) await refresh();
})();
</script>
</body>
</html>
`;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/* ---------- جلسات موقعة (بدون تخزين على السيرفر) ---------- */

const sign = (v) => crypto.createHmac('sha256', SECRET).update(v).digest('base64url');

function pack(obj) {
  const b = Buffer.from(JSON.stringify(obj)).toString('base64url');
  return b + '.' + sign(b);
}

function unpack(s) {
  if (!s) return null;
  const [b, m] = s.split('.');
  if (!b || !m) return null;
  const a = Buffer.from(m);
  const e = Buffer.from(sign(b));
  if (a.length !== e.length || !crypto.timingSafeEqual(a, e)) return null;
  try {
    const o = JSON.parse(Buffer.from(b, 'base64url').toString());
    return o.exp > Date.now() ? o : null;
  } catch {
    return null;
  }
}

function readCookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}

function setCookie(res, name, value, maxAgeSec) {
  const parts = [`${name}=${value}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${maxAgeSec}`];
  if (SECURE) parts.push('Secure');
  const prev = res.getHeader('Set-Cookie') || [];
  res.setHeader('Set-Cookie', [...prev, parts.join('; ')]);
}

/* ---------- أدوات ---------- */

function send(res, status, body, type = 'application/json; charset=utf-8') {
  res.writeHead(status, { 'Content-Type': type });
  res.end(type.startsWith('application/json') ? JSON.stringify(body) : body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > 100_000) {
        reject(new HttpError(413, 'الطلب كبير.'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString()));
      } catch {
        reject(new HttpError(400, 'بيانات غير صالحة.'));
      }
    });
    req.on('error', reject);
  });
}

function int(v, min, max, label) {
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw new HttpError(400, `${label}: رقم بين ${min} و ${max}.`);
  return n;
}

const adminCache = new Map();
async function isAdminIn(guild, userId) {
  if (guild.ownerId === userId) return true;
  const key = guild.id + ':' + userId;
  const hit = adminCache.get(key);
  if (hit && Date.now() - hit.at < 30_000) return hit.ok;
  let ok = false;
  try {
    const member = await guild.members.fetch(userId);
    ok = member.permissions.has(PermissionFlagsBits.Administrator);
  } catch {}
  adminCache.set(key, { ok, at: Date.now() });
  return ok;
}

async function people(guild, ids) {
  const need = ids.filter((id) => !guild.members.cache.has(id)).slice(0, 100);
  if (need.length) {
    try {
      await guild.members.fetch({ user: need });
    } catch {}
  }
  const out = {};
  for (const id of ids) {
    const m = guild.members.cache.get(id);
    out[id] = m
      ? { name: m.displayName, avatar: m.displayAvatarURL({ size: 64, extension: 'png' }) }
      : { name: 'عضو غير معروف', avatar: null };
  }
  return out;
}

/* ---------- حالة السيرفر الكاملة ---------- */

async function fullState(guild, g) {
  const tickets = Object.values(g.tickets).sort((a, b) => a.number - b.number);
  const board = Object.entries(g.staff)
    .filter(([, s]) => s.points !== 0 || s.claimed > 0)
    .sort((a, b) => b[1].points - a[1].points)
    .slice(0, 50);

  const ids = new Set();
  tickets.forEach((t) => {
    ids.add(t.ownerId);
    if (t.claimedBy) ids.add(t.claimedBy);
  });
  board.forEach(([id]) => ids.add(id));
  const who = await people(guild, [...ids]);

  let ratingSum = 0;
  let ratingCount = 0;
  let claimedTotal = 0;
  for (const s of Object.values(g.staff)) {
    ratingSum += s.ratingSum || 0;
    ratingCount += s.ratingCount || 0;
    claimedTotal += s.claimed || 0;
  }

  return {
    guild: { id: guild.id, name: guild.name, icon: guild.iconURL({ size: 128, extension: 'png' }) },
    settings: {
      categoryId: g.categoryId,
      ratingChannelId: g.ratingChannelId,
      pointsChannelId: g.pointsChannelId,
    },
    staffRoles: g.staffRoles,
    types: g.types.map((t) => ({ name: t.name, emoji: t.emoji, roles: t.roles || [] })),
    pointsConfig: {
      perClaim: g.pointsConfig.perClaim,
      milestones: Object.entries(g.pointsConfig.milestones)
        .map(([t, p]) => ({ tickets: Number(t), points: p }))
        .sort((a, b) => a.tickets - b.tickets),
    },
    tickets: tickets.map((t) => ({
      id: t.id,
      number: t.number,
      type: t.type || null,
      ownerId: t.ownerId,
      claimedBy: t.claimedBy || null,
      status: t.status,
      createdAt: t.createdAt,
    })),
    leaderboard: board.map(([id, s]) => ({
      id,
      points: s.points,
      claimed: s.claimed,
      ratingCount: s.ratingCount,
      avg: s.ratingCount ? Number((s.ratingSum / s.ratingCount).toFixed(2)) : null,
    })),
    people: who,
    options: {
      roles: guild.roles.cache
        .filter((r) => r.id !== guild.id && !r.managed)
        .sort((a, b) => b.position - a.position)
        .map((r) => ({ id: r.id, name: r.name, color: r.hexColor })),
      categories: guild.channels.cache
        .filter((c) => c.type === ChannelType.GuildCategory)
        .map((c) => ({ id: c.id, name: c.name })),
      textChannels: guild.channels.cache
        .filter((c) => c.type === ChannelType.GuildText)
        .map((c) => ({ id: c.id, name: c.name })),
    },
    stats: {
      open: tickets.length,
      unclaimed: tickets.filter((t) => !t.claimedBy).length,
      total: g.counter,
      claimedTotal,
      avgRating: ratingCount ? Number((ratingSum / ratingCount).toFixed(2)) : null,
    },
  };
}

/* ---------- تعديلات الإعدادات ---------- */

function channelOf(guild, id, type, label) {
  const c = guild.channels.cache.get(String(id));
  if (!c || c.type !== type) throw new HttpError(400, `${label} غير موجود.`);
  return c;
}

function roleOf(guild, id) {
  const r = guild.roles.cache.get(String(id));
  if (!r || r.id === guild.id) throw new HttpError(400, 'الرتبة غير موجودة.');
  return r;
}

async function mutate(client, guild, g, method, rest, body) {
  if (method === 'PUT' && rest === 'settings') {
    const map = [
      ['categoryId', ChannelType.GuildCategory, 'الكاتيجوري'],
      ['ratingChannelId', ChannelType.GuildText, 'روم التقييمات'],
      ['pointsChannelId', ChannelType.GuildText, 'روم النقاط'],
    ];
    for (const [key, type, label] of map) {
      if (!(key in body)) continue;
      g[key] = body[key] ? channelOf(guild, body[key], type, label).id : null;
    }
    db.save();
    return;
  }

  if (method === 'POST' && rest === 'staff-roles') {
    const role = roleOf(guild, body.roleId);
    if (body.action === 'remove') {
      g.staffRoles = g.staffRoles.filter((r) => r !== role.id);
      // نشيلها من منشن الخيارات أيضاً
      g.types.forEach((t) => (t.roles = (t.roles || []).filter((r) => r !== role.id)));
    } else {
      if (g.staffRoles.includes(role.id)) throw new HttpError(400, 'الرتبة مضافة من قبل.');
      g.staffRoles.push(role.id);
    }
    db.save();
    return;
  }

  if (method === 'POST' && rest === 'types') {
    const name = String(body.name || '').trim();
    const emoji = String(body.emoji || '').trim();
    if (!name || name.length > 80) throw new HttpError(400, 'اسم الخيار من 1 إلى 80 حرف.');
    if (!ticket.isValidEmoji(client, emoji)) throw new HttpError(400, 'حط إيموجي واحد صحيح.');
    if (g.types.some((t) => t.name === name)) throw new HttpError(400, 'الخيار مضاف من قبل.');
    if (g.types.length >= 25) throw new HttpError(400, 'الحد الأقصى 25 خيار.');
    g.types.push({ name, emoji });
    db.save();
    return;
  }

  if (method === 'POST' && rest === 'types/remove') {
    const name = String(body.name || '');
    if (!g.types.some((t) => t.name === name)) throw new HttpError(404, 'الخيار غير موجود.');
    g.types = g.types.filter((t) => t.name !== name);
    db.save();
    return;
  }

  if (method === 'POST' && rest === 'types/role') {
    const type = g.types.find((t) => t.name === String(body.name || ''));
    if (!type) throw new HttpError(404, 'الخيار غير موجود.');
    const role = roleOf(guild, body.roleId);
    type.roles = type.roles || [];
    if (body.action === 'remove') {
      type.roles = type.roles.filter((r) => r !== role.id);
    } else {
      if (!g.staffRoles.includes(role.id)) throw new HttpError(400, 'الرتبة لازم تكون من رتب الإدارة أول.');
      if (type.roles.includes(role.id)) throw new HttpError(400, 'الرتبة مضافة لهذا الخيار.');
      type.roles.push(role.id);
    }
    db.save();
    return;
  }

  if (method === 'PUT' && rest === 'points') {
    g.pointsConfig.perClaim = int(body.perClaim, 0, 1000, 'نقاط التذكرة');
    db.save();
    return;
  }

  if (method === 'POST' && rest === 'milestones') {
    const tickets = int(body.tickets, 1, 100000, 'عدد التذاكر');
    if (body.action === 'remove') {
      if (g.pointsConfig.milestones[tickets] === undefined) throw new HttpError(404, 'ما فيه مكافأة بهذا العدد.');
      delete g.pointsConfig.milestones[tickets];
    } else {
      g.pointsConfig.milestones[tickets] = int(body.points, 0, 100000, 'نقاط المكافأة');
    }
    db.save();
    return;
  }

  if (method === 'POST' && rest === 'panel') {
    const ch = channelOf(guild, body.channelId, ChannelType.GuildText, 'الروم');
    try {
      await ch.send(ticket.panelPayload());
    } catch {
      throw new HttpError(400, 'ما قدرت أرسل في هذا الروم. تأكد من صلاحيات البوت (إرسال الرسائل وإرفاق الروابط).');
    }
    return;
  }

  throw new HttpError(404, 'غير موجود.');
}

/* ---------- المسارات ---------- */

async function handle(client, page, req, res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Cache-Control', 'no-store');

  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;
  const method = req.method;
  const cookies = readCookies(req);
  const appId = client.application?.id || client.user.id;

  if (method === 'GET' && p === '/') return send(res, 200, page, 'text/html; charset=utf-8');
  if (method === 'GET' && p === '/health') return send(res, 200, 'ok', 'text/plain; charset=utf-8');

  /* ----- تسجيل الدخول ----- */
  if (method === 'GET' && p === '/auth/login') {
    const state = crypto.randomBytes(16).toString('hex');
    setCookie(res, 'st', pack({ s: state, exp: Date.now() + 10 * 60_000 }), 600);
    const q = new URLSearchParams({
      client_id: appId,
      redirect_uri: BASE_URL + '/auth/callback',
      response_type: 'code',
      scope: 'identify',
      state,
    });
    res.writeHead(302, { Location: 'https://discord.com/oauth2/authorize?' + q });
    return res.end();
  }

  if (method === 'GET' && p === '/auth/callback') {
    const saved = unpack(cookies.st);
    const code = url.searchParams.get('code');
    if (!saved || !code || saved.s !== url.searchParams.get('state')) {
      return send(res, 400, 'تعذر تسجيل الدخول. ارجع للصفحة الرئيسية وجرب من جديد.', 'text/plain; charset=utf-8');
    }
    const tokenRes = await fetch(API + '/oauth2/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: appId,
        client_secret: CLIENT_SECRET,
        grant_type: 'authorization_code',
        code,
        redirect_uri: BASE_URL + '/auth/callback',
      }),
    });
    if (!tokenRes.ok) {
      console.error('الداشبورد: فشل تبادل الكود', tokenRes.status, await tokenRes.text().catch(() => ''));
      return send(res, 400, 'فشل تسجيل الدخول. تأكد من CLIENT_SECRET والـ Redirect في Developer Portal.', 'text/plain; charset=utf-8');
    }
    const { access_token } = await tokenRes.json();
    const meRes = await fetch(API + '/users/@me', { headers: { Authorization: 'Bearer ' + access_token } });
    if (!meRes.ok) return send(res, 400, 'تعذر قراءة حسابك.', 'text/plain; charset=utf-8');
    const me = await meRes.json();
    const avatar = me.avatar
      ? `https://cdn.discordapp.com/avatars/${me.id}/${me.avatar}.png?size=64`
      : `https://cdn.discordapp.com/embed/avatars/${Number((BigInt(me.id) >> 22n) % 6n)}.png`;
    setCookie(res, 'sid', pack({ u: { id: me.id, name: me.global_name || me.username, avatar }, exp: Date.now() + SESSION_MS }), SESSION_MS / 1000);
    setCookie(res, 'st', '', 0);
    res.writeHead(302, { Location: '/' });
    return res.end();
  }

  if (method === 'GET' && p === '/auth/logout') {
    setCookie(res, 'sid', '', 0);
    res.writeHead(302, { Location: '/' });
    return res.end();
  }

  /* ----- الـ API ----- */
  if (!p.startsWith('/api/')) throw new HttpError(404, 'غير موجود.');

  if (method !== 'GET') {
    const origin = req.headers.origin;
    if ((origin && origin !== new URL(BASE_URL).origin) || req.headers['x-requested-with'] !== 'dashboard') {
      throw new HttpError(403, 'طلب مرفوض.');
    }
  }

  const session = unpack(cookies.sid);
  if (!session) throw new HttpError(401, 'سجّل الدخول.');
  const user = session.u;

  if (method === 'GET' && p === '/api/me') return send(res, 200, { user });

  if (method === 'GET' && p === '/api/guilds') {
    const list = [];
    for (const guild of client.guilds.cache.values()) {
      if (await isAdminIn(guild, user.id)) {
        list.push({ id: guild.id, name: guild.name, icon: guild.iconURL({ size: 64, extension: 'png' }) });
      }
    }
    return send(res, 200, { guilds: list });
  }

  const m = p.match(/^\/api\/guilds\/(\d+)(?:\/(.*))?$/);
  if (!m) throw new HttpError(404, 'غير موجود.');
  const guild = client.guilds.cache.get(m[1]);
  if (!guild || !(await isAdminIn(guild, user.id))) throw new HttpError(403, 'ما عندك صلاحية على هذا السيرفر.');
  const g = db.guild(guild.id);
  const rest = m[2] || '';

  if (method === 'GET' && rest === '') return send(res, 200, await fullState(guild, g));

  const body = method === 'GET' ? {} : await readBody(req);
  await mutate(client, guild, g, method, rest, body);
  return send(res, 200, { ok: true });
}

function start(client) {
  if (!CLIENT_SECRET || !BASE_URL) {
    console.log('ℹ️ الداشبورد غير مفعّل: أضف CLIENT_SECRET و BASE_URL في Environment.');
    return;
  }
  if (typeof ticket.panelPayload !== 'function' || typeof ticket.isValidEmoji !== 'function') {
    console.error('❌ الداشبورد: ملف src/handlers/ticket.js قديم. استبدله بالنسخة الجديدة.');
    return;
  }
  const page = PAGE;
  const server = http.createServer((req, res) => {
    handle(client, page, req, res).catch((e) => {
      if (res.headersSent) return res.end();
      if (e instanceof HttpError) return send(res, e.status, { error: e.message });
      console.error('الداشبورد:', e);
      send(res, 500, { error: 'صار خطأ في السيرفر.' });
    });
  });
  server.on('error', (e) => console.error('الداشبورد: تعذر التشغيل:', e.message));
  server.listen(PORT, '0.0.0.0', () => console.log(`🌐 الداشبورد شغال على المنفذ ${PORT} (${BASE_URL})`));
}

module.exports = { start };
