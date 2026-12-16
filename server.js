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

const find = (token) => {
  for (const x of Object.values(db)) {
    const p = x.people.find((p) => p.token === token);
    if (p) return { x, p };
  }
};

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const m = url.pathname.match(/^\/api\/(ex|me)(?:\/([a-f0-9]+))?(?:\/(draw))?$/);

  if (!m) {
    const f = path.join(PUBLIC, url.pathname === '/' ? 'index.html' : url.pathname);
    if (!f.startsWith(PUBLIC) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) {
      res.writeHead(404); return res.end('Not found');
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return fs.createReadStream(f).pipe(res);
  }

  const [, kind, key, action] = m;
  const b = req.method === 'POST' ? await body(req) : {};

  if (kind === 'ex' && !key && req.method === 'POST') {
    const clean = [...new Set((b.names || []).map((n) => String(n).trim()).filter(Boolean))];
    if (clean.length < 2) return send(res, 400, { error: 'Mínimo 2 nombres distintos' });
    const x = { id: id(4), admin: id(8), title: String(b.title || 'Intercambio').slice(0, 80),
      people: clean.map((name) => ({ name, token: id(8), gift: null, target: null })), drawn: false };
    db[x.id] = x; save();
    return send(res, 200, { id: x.id, admin: x.admin });
  }

  if (kind === 'ex') {
    const x = db[key];
    if (!x || url.searchParams.get('admin') !== x.admin && b.admin !== x.admin) {
      return send(res, 403, { error: 'No autorizado' });
    }
    if (action === 'draw' && req.method === 'POST') {
      if (x.drawn) return send(res, 400, { error: 'Ya se sorteó' });
      const t = draw(x.people.map((p) => p.name));
      x.people.forEach((p, i) => (p.target = t[i]));
      x.drawn = true; save();
    }
    return send(res, 200, { title: x.title, drawn: x.drawn,
      people: x.people.map((p) => ({ name: p.name, token: p.token, chosen: !!p.gift })) });
  }

  // kind === 'me': solo lo propio de cada persona
  const f = key && find(key);
  if (!f) return send(res, 404, { error: 'Link inválido' });
  const { x, p } = f;
  if (req.method === 'POST') {
    if (x.drawn) return send(res, 400, { error: 'Ya se sorteó' });
    if (!GIFTS.includes(b.gift)) return send(res, 400, { error: 'Opción inválida' });
    p.gift = b.gift; save();
  }
  const out = { title: x.title, name: p.name, gift: p.gift, drawn: x.drawn };
  if (x.drawn) {
    const t = x.people.find((q) => q.name === p.target);
    out.target = t.name; out.targetGift = t.gift;
  }
  send(res, 200, out);
}).listen(process.env.PORT || 3000, () => console.log('http://localhost:' + (process.env.PORT || 3000)));
