const fs = require('fs');
const path = require('path');

const DIR = path.join(__dirname, '..', 'data');
const FILE = path.join(DIR, 'db.json');

let data = { guilds: {} };

function load() {
  try {
    const parsed = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    if (parsed && typeof parsed === 'object') {
      data = parsed;
      if (!data.guilds || typeof data.guilds !== 'object') data.guilds = {};
    }
  } catch (e) {
    if (e.code !== 'ENOENT') {
      // لا نكتب فوق ملف تالف: ننسخه أول
      try {
        fs.copyFileSync(FILE, FILE + '.corrupt-' + Date.now());
        console.error('⚠️ db.json تالف، تم حفظ نسخة منه وبدء قاعدة جديدة:', e.message);
      } catch {}
    }
  }
}
load();

function writeNow() {
  try {
    fs.mkdirSync(DIR, { recursive: true });
    const tmp = FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
    fs.renameSync(tmp, FILE);
  } catch (e) {
    console.error('فشل حفظ البيانات:', e);
  }
}

let timer = null;
function save() {
  if (timer) return;
  timer = setTimeout(() => {
    timer = null;
    writeNow();
  }, 300);
}

function flush() {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  writeNow();
}
process.on('exit', flush);
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    flush();
    process.exit(0);
  });
}

function guild(id) {
  let g = data.guilds[id];
  if (!g) g = data.guilds[id] = {};
  // نكمل أي حقل ناقص بدون ما نلمس القيم الموجودة
  if (!Array.isArray(g.staffRoles)) g.staffRoles = [];
  if (!Array.isArray(g.types)) g.types = [];
  if (g.categoryId === undefined) g.categoryId = null;
  if (g.ratingChannelId === undefined) g.ratingChannelId = null;
  if (g.pointsChannelId === undefined) g.pointsChannelId = null;
  if (typeof g.counter !== 'number') g.counter = 0;
  if (!g.tickets || typeof g.tickets !== 'object') g.tickets = {};
  if (!g.staff || typeof g.staff !== 'object') g.staff = {};
  if (!g.pointsConfig || typeof g.pointsConfig !== 'object') g.pointsConfig = {};
  if (typeof g.pointsConfig.perClaim !== 'number') g.pointsConfig.perClaim = 1;
  if (!g.pointsConfig.milestones || typeof g.pointsConfig.milestones !== 'object') g.pointsConfig.milestones = {};
  return g;
}

function staffStats(g, userId) {
  let s = g.staff[userId];
  if (!s) s = g.staff[userId] = {};
  if (typeof s.points !== 'number') s.points = 0;
  if (typeof s.claimed !== 'number') s.claimed = 0;
  if (typeof s.ratingSum !== 'number') s.ratingSum = 0;
  if (typeof s.ratingCount !== 'number') s.ratingCount = 0;
  return s;
}

function ids() {
  return Object.keys(data.guilds);
}

module.exports = { guild, staffStats, ids, save };
