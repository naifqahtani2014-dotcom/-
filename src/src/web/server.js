'use strict';
// داشبورد التذاكر: خادم HTTP بدون مكتبات إضافية، يشتغل داخل نفس عملية البوت
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { PermissionFlagsBits, ChannelType } = require('discord.js');
const db = require('../db');
const ticket = require('../handlers/ticket');

const PORT = Number(process.env.SERVER_PORT || process.env.PORT || 3000);
const BASE_URL = (process.env.BASE_URL || '').trim().replace(/\/+$/, '');
const SECURE = BASE_URL.startsWith('https://');
const SECRET =
  process.env.SESSION_SECRET ||
  crypto.createHash('sha256').update('dashboard:' + (process.env.TOKEN || '')).digest('hex');
const API = 'https://discord.com/api/v10';
const SESSION_MS = 7 * 24 * 60 * 60 * 1000;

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
      prompt: 'none',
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
        client_secret: process.env.CLIENT_SECRET,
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
  if (!process.env.CLIENT_SECRET || !BASE_URL) {
    console.log('ℹ️ الداشبورد غير مفعّل: أضف CLIENT_SECRET و BASE_URL في Environment.');
    return;
  }
  let page;
  try {
    page = fs.readFileSync(path.join(__dirname, 'index.html'));
  } catch (e) {
    console.error('الداشبورد: ملف index.html مفقود في src/web:', e.message);
    return;
  }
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
