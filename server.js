const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DB = path.join(__dirname, 'data.json');
const PUBLIC = path.join(__dirname, 'public');
const GIFTS = ['chocolates', 'calcetines', 'gorrito'];
const db = fs.existsSync(DB) ? JSON.parse(fs.readFileSync(DB, 'utf8')) : {};
const save = () => fs.writeFileSync(DB, JSON.stringify(db));
const id = (n) => crypto.randomBytes(n).toString('hex');

// Mezcla hasta que nadie se quede consigo mismo
function draw(names) {
  const a = [...names];
  for (;;) {
    for (let i = a.length - 1; i > 0; i--) {
      const j = crypto.randomInt(i + 1);
      [a[i], a[j]] = [a[j], a[i]];
    }
    if (a.every((n, i) => n !== names[i])) return a;
  }
}

const send = (res, code, obj) => {
  res.writeHead(code, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(obj));
};
const body = (req) =>
  new Promise((ok) => {
    let s = '';
    req.on('data', (c) => (s += c));
    req.on('end', () => { try { ok(JSON.parse(s || '{}')); } catch { ok({}); } });
  });

// Vista pública: nunca expone resultados del sorteo
const view = (x) => ({
  id: x.id,
  title: x.title,
  drawn: x.drawn,
  people: x.people.map((p) => ({ name: p.name, gift: p.gift })),
});

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const m = url.pathname.match(/^\/api\/ex(?:\/([a-f0-9]+))?(?:\/(gift|draw|result))?$/);

  if (!m) {
    const f = path.join(PUBLIC, url.pathname === '/' ? 'index.html' : url.pathname);
    if (!f.startsWith(PUBLIC) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) {
      res.writeHead(404); return res.end('Not found');
    }
    res.writeHead(200, { 'Content-Type': f.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8' });
    return fs.createReadStream(f).pipe(res);
  }

  const [, exId, action] = m;

  if (!exId && req.method === 'POST') {
    const { title, names } = await body(req);
    const clean = [...new Set((names || []).map((n) => String(n).trim()).filter(Boolean))];
    if (clean.length < 2) return send(res, 400, { error: 'Mínimo 2 nombres distintos' });
    const x = { id: id(4), admin: id(8), title: String(title || 'Intercambio').slice(0, 80),
      people: clean.map((name) => ({ name, gift: null, target: null })), drawn: false };
    db[x.id] = x; save();
    return send(res, 200, { ...view(x), admin: x.admin });
  }

  const x = db[exId];
  if (!x) return send(res, 404, { error: 'No existe' });

  if (!action && req.method === 'GET') return send(res, 200, view(x));

  const b = req.method === 'POST' ? await body(req) : {};

  if (action === 'gift') {
    const p = x.people.find((p) => p.name === b.name);
    if (!p || !GIFTS.includes(b.gift)) return send(res, 400, { error: 'Datos inválidos' });
    if (x.drawn) return send(res, 400, { error: 'Ya se sorteó' });
    p.gift = b.gift; save();
    return send(res, 200, view(x));
  }

  if (action === 'draw') {
    if (b.admin !== x.admin) return send(res, 403, { error: 'Solo el organizador puede sortear' });
    if (x.drawn) return send(res, 400, { error: 'Ya se sorteó' });
    const names = x.people.map((p) => p.name);
    const t = draw(names);
    x.people.forEach((p, i) => (p.target = t[i]));
    x.drawn = true; save();
    return send(res, 200, view(x));
  }

  if (action === 'result') {
    const p = x.people.find((p) => p.name === url.searchParams.get('name'));
    if (!x.drawn || !p) return send(res, 400, { error: 'Aún no hay sorteo' });
    const t = x.people.find((q) => q.name === p.target);
    return send(res, 200, { target: t.name, gift: t.gift });
  }
  send(res, 404, { error: 'No existe' });
}).listen(process.env.PORT || 3000, () => console.log('http://localhost:' + (process.env.PORT || 3000)));
