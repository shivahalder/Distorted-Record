const http       = require('http');
const https      = require('https');
const fs         = require('fs');
const path       = require('path');
const crypto     = require('crypto');

const PORT       = process.env.PORT       || 3000;
const HTTPS_PORT = process.env.HTTPS_PORT || 3443;
const DIR        = __dirname;
const SITE_URL   = process.env.SITE_URL   || `http://localhost:${PORT}`;
const ADMIN_CODE = process.env.ADMIN_CODE || 'distorted2026';

// All data files flat in the same folder — no subfolders
const POSTS_FILE       = path.join(DIR, 'posts.json');
const LAYOUT_FILE      = path.join(DIR, 'layout.json');
const SUBSCRIBERS_FILE = path.join(DIR, 'subscribers.json');

// SSL cert paths (generate with: node gen-cert.js)
const CERT_FILE = path.join(DIR, 'cert.pem');
const KEY_FILE  = path.join(DIR, 'privkey.pem');

// ── Bootstrap data files ──────────────────────────────────────────────────────
if (!fs.existsSync(POSTS_FILE))       fs.writeFileSync(POSTS_FILE, '[]');
if (!fs.existsSync(SUBSCRIBERS_FILE)) fs.writeFileSync(SUBSCRIBERS_FILE, '[]');
if (!fs.existsSync(LAYOUT_FILE))      fs.writeFileSync(LAYOUT_FILE, JSON.stringify([
    { id: 'header',     type: 'Header',             visible: true },
    { id: 'marquee',    type: 'Trending Marquee',   visible: true },
    { id: 'hero',       type: 'Main Hero Image',    visible: true, url: '' },
    { id: 'news',       type: 'News Articles',      visible: true },
    { id: 'newsletter', type: 'Newsletter Sign-up', visible: true }
], null, 2));

// ── Helpers ───────────────────────────────────────────────────────────────────
function getJSON(file) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return []; } }
function saveJSON(file, data) { fs.writeFileSync(file, JSON.stringify(data, null, 2)); }

// ── Admin auth ────────────────────────────────────────────────────────────────
const sessions = new Set();

function mkToken()  { return crypto.randomBytes(32).toString('hex'); }

function parseCookies(req) {
    const out = {};
    (req.headers.cookie || '').split(';').forEach(c => {
        const [k, ...v] = c.trim().split('=');
        if (k) out[k.trim()] = decodeURIComponent(v.join('='));
    });
    return out;
}

function isAuthed(req) {
    return sessions.has(parseCookies(req).dr_session);
}

function loginPage(error) {
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Admin Login — Distorted Records</title>
<link href="https://fonts.googleapis.com/css2?family=Anton&family=Inter:wght@400;600;700&display=swap" rel="stylesheet">
<style>
  *{box-sizing:border-box;margin:0;padding:0}
  body{background:#060606;display:flex;align-items:center;justify-content:center;min-height:100vh;font-family:'Inter',sans-serif;}
  .box{width:100%;max-width:360px;}
  .box-logo{background:#E8002D;padding:22px 28px;position:relative;overflow:hidden;}
  .box-logo::after{content:'';position:absolute;inset:0;background:linear-gradient(135deg,transparent 55%,rgba(123,47,190,.5) 100%);pointer-events:none;}
  .box-logo h1{font-family:'Anton';font-size:2rem;color:#fff;line-height:.85;letter-spacing:-1px;position:relative;z-index:1;}
  .box-body{background:#111;padding:32px 28px;border:1px solid #222;border-top:none;}
  .box-label{font-size:.62rem;font-weight:700;letter-spacing:2px;text-transform:uppercase;color:#444;margin-bottom:10px;}
  .box-title{font-family:'Anton';font-size:1.7rem;letter-spacing:1px;text-transform:uppercase;color:#F0F0F0;margin-bottom:22px;}
  .err{background:rgba(239,68,68,.08);border-left:3px solid #EF4444;color:#FCA5A5;padding:10px 14px;font-size:.8rem;margin-bottom:16px;}
  input[type=password]{width:100%;padding:12px 14px;background:#0A0A0A;border:1.5px solid #2A2A2A;color:#F0F0F0;font-family:'Inter';font-size:1rem;letter-spacing:3px;margin-bottom:10px;outline:none;transition:border-color .15s;}
  input[type=password]:focus{border-color:#E8002D;}
  ::placeholder{letter-spacing:1px;color:#333;}
  .btn{width:100%;padding:13px;background:#E8002D;border:none;color:#fff;font-family:'Anton';font-size:1.3rem;letter-spacing:2px;cursor:pointer;transition:background .15s;}
  .btn:hover{background:#FF1744;}
  .hint{font-size:.7rem;color:#333;margin-top:12px;text-align:center;}
</style>
</head>
<body>
<div class="box">
  <div class="box-logo"><h1>DISTORTED<br>RECORDS</h1></div>
  <div class="box-body">
    <div class="box-label">Content Studio</div>
    <div class="box-title">Admin Access</div>
    ${error ? '<div class="err">Incorrect code. Try again.</div>' : ''}
    <form method="POST" action="/admin/login">
      <input type="password" name="code" placeholder="Enter access code" autofocus autocomplete="off">
      <button type="submit" class="btn">ENTER</button>
    </form>
    <p class="hint">Set your code in .env &rarr; ADMIN_CODE=yourcode</p>
  </div>
</div>
</body>
</html>`;
}


// ── Server ────────────────────────────────────────────────────────────────────
const server = http.createServer((req, res) => {
    const url      = new URL(req.url, `http://${req.headers.host}`);
    const pathname = url.pathname;

    try {

        // ── ADMIN LOGIN / LOGOUT ──────────────────────────────────────────────
        if (pathname === '/admin/login') {
            if (req.method === 'GET') {
                res.writeHead(200, { 'Content-Type': 'text/html' });
                return res.end(loginPage(false));
            }
            if (req.method === 'POST') {
                let body = '';
                req.on('data', c => body += c);
                req.on('end', () => {
                    const params = new URLSearchParams(body);
                    const code   = params.get('code') || '';
                    if (code === ADMIN_CODE) {
                        const token = mkToken();
                        sessions.add(token);
                        // expire token after 24 h
                        setTimeout(() => sessions.delete(token), 24 * 60 * 60 * 1000);
                        res.writeHead(302, {
                            'Set-Cookie': `dr_session=${token}; HttpOnly; Path=/; SameSite=Strict`,
                            'Location':   '/admin'
                        });
                        return res.end();
                    }
                    res.writeHead(200, { 'Content-Type': 'text/html' });
                    res.end(loginPage(true));
                });
                return;
            }
        }

        if (pathname === '/admin/logout') {
            const token = parseCookies(req).dr_session;
            if (token) sessions.delete(token);
            res.writeHead(302, {
                'Set-Cookie': 'dr_session=; HttpOnly; Path=/; Max-Age=0',
                'Location':   '/admin/login'
            });
            return res.end();
        }

        // ── PUBLIC SUBSCRIBE ENDPOINT ─────────────────────────────────────────
        if (pathname === '/api/subscribe' && req.method === 'POST') {
            let body = '';
            req.on('data', c => body += c);
            req.on('end', async () => {
                try {
                    const { email } = JSON.parse(body);
                    if (!email || !email.includes('@') || !email.includes('.')) {
                        res.writeHead(400, { 'Content-Type': 'application/json' });
                        return res.end(JSON.stringify({ error: 'Invalid email' }));
                    }
                    const subs = getJSON(SUBSCRIBERS_FILE);
                    const exists = subs.some(s => s.email.toLowerCase() === email.toLowerCase());
                    if (exists) {
                        res.writeHead(200, { 'Content-Type': 'application/json' });
                        return res.end(JSON.stringify({ ok: true, message: 'Already subscribed' }));
                    }
                    subs.push({ email, date: new Date().toISOString() });
                    saveJSON(SUBSCRIBERS_FILE, subs);

                    res.writeHead(200, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ ok: true, message: 'Subscribed!' }));
                } catch (e) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ error: 'Bad request' }));
                }
            });
            return;
        }

        // ── ADMIN API ROUTES ──────────────────────────────────────────────────
        if (pathname.startsWith('/admin/api/')) {
            let body = '';
            req.on('data', c => body += c);
            req.on('end', () => {
                if (pathname === '/admin/api/upload' && req.method === 'POST') {
                    // Images stored as base64 data URIs inside posts.json — no folder needed
                    const { data } = JSON.parse(body);
                    res.writeHead(200, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ url: data }));
                }
                else if (pathname === '/admin/api/posts' && req.method === 'POST') {
                    const posts = getJSON(POSTS_FILE);
                    posts.unshift(JSON.parse(body));
                    saveJSON(POSTS_FILE, posts);
                    res.writeHead(200); res.end('OK');
                }
                else if (pathname === '/admin/api/posts/update' && req.method === 'POST') {
                    const d = JSON.parse(body);
                    const posts = getJSON(POSTS_FILE);
                    const idx = d.index; delete d.index;
                    posts[idx] = d;
                    saveJSON(POSTS_FILE, posts);
                    res.writeHead(200); res.end('OK');
                }
                else if (pathname === '/admin/api/posts/delete' && req.method === 'POST') {
                    const { index } = JSON.parse(body);
                    const posts = getJSON(POSTS_FILE);
                    posts.splice(index, 1);
                    saveJSON(POSTS_FILE, posts);
                    res.writeHead(200); res.end('OK');
                }
                else if (pathname === '/admin/api/layout' && req.method === 'POST') {
                    saveJSON(LAYOUT_FILE, JSON.parse(body));
                    res.writeHead(200); res.end('OK');
                }
                else if (pathname === '/admin/api/save_code' && req.method === 'POST') {
                    const { file, content } = JSON.parse(body);
                    fs.writeFileSync(path.join(DIR, path.basename(file)), content);
                    res.writeHead(200); res.end('OK');
                }
                else if (pathname === '/admin/api/subscribers/delete' && req.method === 'POST') {
                    const { email } = JSON.parse(body);
                    const subs = getJSON(SUBSCRIBERS_FILE).filter(s => s.email !== email);
                    saveJSON(SUBSCRIBERS_FILE, subs);
                    res.writeHead(200); res.end('OK');
                }
                else if (pathname === '/admin/api/subscribers/export' && req.method === 'GET') {
                    const subs = getJSON(SUBSCRIBERS_FILE);
                    const csv  = 'Email,Date\n' + subs.map(s => `"${s.email}","${s.date}"`).join('\n');
                    res.writeHead(200, {
                        'Content-Type':        'text/csv',
                        'Content-Disposition': 'attachment; filename="subscribers.csv"'
                    });
                    res.end(csv);
                }
                else {
                    res.writeHead(404); res.end('Not found');
                }
            });
            return;
        }

        // ── ADMIN PAGE ROUTES ─────────────────────────────────────────────────
        if (pathname.startsWith('/admin')) {

            // Auth gate — all /admin routes require a valid session
            if (!isAuthed(req)) {
                res.writeHead(302, { 'Location': '/admin/login' });
                return res.end();
            }

            const SHARED_CSS = `
                :root {
                    --accent:#E8002D; --accent2:#7B2FBE; --accent-dark:#C0001E;
                    --sidebar-bg:#0C0C0C; --sidebar-hover:rgba(255,255,255,.05);
                    --sidebar-active:rgba(232,0,45,.12); --sidebar-border:rgba(255,255,255,.07);
                    --bg:#111111; --card:#1A1A1A; --card2:#222222;
                    --text:#F0F0F0; --muted:#888888; --border:#2A2A2A;
                    --danger:#EF4444; --success:#10B981; --info:#3B82F6; --warning:#F59E0B;
                }
                *, *::before, *::after { box-sizing:border-box; margin:0; padding:0; }
                body { font-family:'Inter',sans-serif; background:var(--bg); color:var(--text); display:flex; min-height:100vh; font-size:14px; line-height:1.5; }
                ::-webkit-scrollbar { width:6px; height:6px; }
                ::-webkit-scrollbar-track { background:var(--bg); }
                ::-webkit-scrollbar-thumb { background:#333; border-radius:3px; }
                ::-webkit-scrollbar-thumb:hover { background:var(--accent); }

                .sidebar { width:240px; background:var(--sidebar-bg); position:fixed; height:100vh; overflow-y:auto; display:flex; flex-direction:column; border-right:1px solid var(--sidebar-border); }
                .brand { padding:22px 20px; display:flex; align-items:center; gap:12px; border-bottom:1px solid var(--sidebar-border); text-decoration:none; flex-shrink:0; }
                .brand-logo { width:36px; height:36px; background:linear-gradient(135deg,var(--accent),var(--accent2)); display:flex; align-items:center; justify-content:center; font-weight:900; font-size:.9rem; color:#fff; font-family:'Anton',sans-serif; flex-shrink:0; }
                .brand-name { font-size:.75rem; font-weight:700; letter-spacing:.5px; text-transform:uppercase; color:#F9FAFB; }
                .brand-sub  { font-size:.65rem; color:#6B7280; margin-top:1px; }
                .nav-label  { padding:16px 20px 6px; font-size:.62rem; font-weight:700; letter-spacing:1.2px; text-transform:uppercase; color:#4B5563; }
                .nav a { display:flex; align-items:center; gap:10px; padding:10px 20px; color:#9CA3AF; text-decoration:none; font-size:.85rem; font-weight:500; transition:all .15s; border-left:3px solid transparent; }
                .nav a:hover { background:var(--sidebar-hover); color:#F9FAFB; }
                .nav a.active { background:var(--sidebar-active); color:var(--accent); border-left-color:var(--accent); }
                .nav-badge { margin-left:auto; background:rgba(251,191,36,.2); color:var(--accent); font-size:.62rem; font-weight:700; padding:2px 7px; border-radius:10px; }
                .sidebar-footer { margin-top:auto; padding:16px 20px; border-top:1px solid var(--sidebar-border); flex-shrink:0; }
                .sidebar-footer a { display:flex; align-items:center; gap:8px; color:#6B7280; text-decoration:none; font-size:.8rem; padding:7px 0; transition:color .15s; }
                .sidebar-footer a:hover { color:#fff; }
                .sidebar-footer .logout { color:#6B7280; margin-top:4px; }
                .sidebar-footer .logout:hover { color:var(--danger); }

                .main { margin-left:240px; flex:1; display:flex; flex-direction:column; min-height:100vh; }
                .top-bar { background:var(--card); border-bottom:1px solid var(--border); padding:14px 28px; display:flex; justify-content:space-between; align-items:center; position:sticky; top:0; z-index:100; box-shadow:0 2px 8px rgba(0,0,0,.3); }
                .top-bar-left { display:flex; align-items:center; gap:12px; }
                .page-title { font-size:1.05rem; font-weight:700; }
                .content-area { padding:24px 28px; flex:1; }

                .stats-grid { display:grid; grid-template-columns:repeat(4,1fr); gap:14px; margin-bottom:24px; }
                .stat-card { background:var(--card); border:1px solid var(--border); padding:18px; position:relative; overflow:hidden; transition:transform .2s; }
                .stat-card:hover { transform:translateY(-2px); }
                .stat-card::before { content:''; position:absolute; top:0; left:0; right:0; height:3px; background:var(--stat-c,var(--accent)); }
                .stat-label { font-size:.68rem; font-weight:700; text-transform:uppercase; letter-spacing:.6px; color:var(--muted); margin-bottom:6px; }
                .stat-value { font-size:2rem; font-weight:800; color:var(--text); line-height:1; }
                .stat-desc  { font-size:.72rem; color:var(--muted); margin-top:5px; }

                .card { background:var(--card); border:1px solid var(--border); }
                .card-header { padding:12px 18px; border-bottom:1px solid var(--border); display:flex; justify-content:space-between; align-items:center; background:var(--card2); }
                .card-header h2 { font-size:.85rem; font-weight:700; text-transform:uppercase; letter-spacing:.5px; }
                .card-body { padding:18px; }

                .table { width:100%; border-collapse:collapse; }
                .table th { padding:9px 14px; border-bottom:1px solid var(--border); text-align:left; font-size:.68rem; font-weight:700; text-transform:uppercase; letter-spacing:.6px; color:var(--muted); background:var(--card2); white-space:nowrap; }
                .table td { padding:12px 14px; border-bottom:1px solid var(--border); font-size:.85rem; vertical-align:middle; }
                .table tbody tr:hover { background:#252525; }
                .table tbody tr:last-child td { border-bottom:none; }

                .badge { display:inline-flex; align-items:center; padding:3px 8px; font-size:.68rem; font-weight:700; text-transform:uppercase; letter-spacing:.4px; }
                .badge-news     { background:rgba(59,130,246,.15); color:#60A5FA; }
                .badge-trending { background:rgba(123,47,190,.15); color:#A855F7; }
                .badge-headline { background:rgba(232,0,45,.15);   color:#FF4D6D; }

                .btn { display:inline-flex; align-items:center; gap:6px; padding:7px 14px; border:none; font-size:.82rem; font-weight:600; cursor:pointer; text-decoration:none; transition:all .15s; font-family:'Inter',sans-serif; white-space:nowrap; }
                .btn:hover { opacity:.88; transform:translateY(-1px); }
                .btn:active { transform:translateY(0); }
                .btn-primary { background:linear-gradient(135deg,var(--accent),var(--accent2)); color:#fff; }
                .btn-dark    { background:#2A2A2A; color:#fff; border:1px solid #333; }
                .btn-dark:hover { background:#333; opacity:1; }
                .btn-outline { background:transparent; color:var(--text); border:1.5px solid #3A3A3A; }
                .btn-outline:hover { background:#2A2A2A; color:#fff; border-color:#555; opacity:1; }
                .btn-ghost  { background:transparent; color:var(--muted); border:none; padding:6px 10px; }
                .btn-ghost:hover { color:var(--text); background:#2A2A2A; opacity:1; transform:none; }
                .btn-danger { color:var(--danger); background:none; border:none; cursor:pointer; padding:0; font-size:.82rem; font-weight:500; font-family:'Inter'; }
                .btn-danger:hover { text-decoration:underline; }
                .btn-sm  { padding:4px 10px; font-size:.75rem; }
                .btn-lg  { padding:11px 22px; font-size:.95rem; }
                .btn-full { width:100%; justify-content:center; }

                .form-group { margin-bottom:18px; }
                .form-label { display:block; font-weight:600; font-size:.75rem; margin-bottom:5px; text-transform:uppercase; letter-spacing:.4px; }
                .form-hint  { font-size:.72rem; color:var(--muted); margin-top:4px; }
                input[type="text"], input[type="email"], select { width:100%; padding:8px 11px; border:1.5px solid #333; box-sizing:border-box; font-family:'Inter'; font-size:.85rem; color:var(--text); background:var(--card2); border-radius:0; transition:border-color .15s; }
                input:focus, select:focus { border-color:var(--accent); outline:none; box-shadow:0 0 0 3px rgba(232,0,45,.1); }
                select option { background:#1A1A1A; color:#F0F0F0; }

                .drag-zone { border:2px dashed #333; padding:32px 20px; text-align:center; color:var(--muted); cursor:pointer; background:var(--card2); transition:all .2s; font-size:.85rem; }
                .drag-zone strong { display:block; margin-bottom:4px; color:var(--text); }
                .drag-zone:hover, .drag-zone.dragover { border-color:var(--accent); background:rgba(232,0,45,.05); }
                .img-preview { max-width:100%; max-height:220px; margin-top:12px; border:1px solid var(--border); display:none; }

                .toast-container { position:fixed; bottom:22px; right:22px; z-index:9999; display:flex; flex-direction:column; gap:8px; pointer-events:none; }
                .toast { background:#1F2937; color:#F9FAFB; padding:11px 16px; font-size:.85rem; font-weight:500; min-width:250px; border-left:4px solid var(--accent); pointer-events:auto; display:flex; align-items:center; gap:10px; animation:toastIn .3s cubic-bezier(.34,1.56,.64,1); box-shadow:0 4px 20px rgba(0,0,0,.2); }
                .toast.success { border-left-color:var(--success); }
                .toast.error   { border-left-color:var(--danger); }
                .toast.info    { border-left-color:var(--info); }
                .toast-msg     { flex:1; }
                .toast-close   { background:none; border:none; color:#6B7280; cursor:pointer; font-size:1rem; padding:0; line-height:1; }
                .toast-close:hover { color:#F9FAFB; }
                @keyframes toastIn  { from{transform:translateX(120%);opacity:0} to{transform:translateX(0);opacity:1} }
                @keyframes toastOut { from{transform:translateX(0);opacity:1}    to{transform:translateX(120%);opacity:0} }

                .alert { padding:11px 14px; border-left:4px solid; font-size:.85rem; margin-bottom:18px; display:flex; align-items:flex-start; gap:10px; }
                .alert-warning { background:rgba(245,158,11,.1); border-color:var(--warning); color:#FCD34D; }
                .alert-info    { background:rgba(59,130,246,.1);  border-color:var(--info);    color:#93C5FD; }
                .alert-success { background:rgba(16,185,129,.1);  border-color:var(--success); color:#6EE7B7; }

                .layout-item { background:var(--card); border:1.5px solid var(--border); padding:13px 16px; margin-bottom:7px; display:flex; justify-content:space-between; align-items:center; cursor:grab; transition:all .15s; user-select:none; }
                .layout-item:hover { border-color:#555; }
                .layout-item.sortable-chosen { opacity:.6; border-style:dashed; }
                .drag-grip { color:#D1D5DB; font-size:1.1rem; cursor:grab; }
                .section-name { font-weight:600; font-size:.875rem; }
                .section-id   { font-size:.72rem; color:var(--muted); margin-top:2px; }
                .toggle { position:relative; display:inline-block; width:38px; height:20px; flex-shrink:0; }
                .toggle input { opacity:0; width:0; height:0; }
                .toggle-track { position:absolute; cursor:pointer; top:0; left:0; right:0; bottom:0; background:#D1D5DB; transition:.2s; border-radius:20px; }
                .toggle-track:before { position:absolute; content:""; height:14px; width:14px; left:3px; bottom:3px; background:white; transition:.2s; border-radius:50%; }
                input:checked + .toggle-track { background:var(--success); }
                input:checked + .toggle-track:before { transform:translateX(18px); }
                .toggle-label { font-size:.78rem; color:var(--muted); min-width:26px; }

                .empty-state { text-align:center; padding:52px 20px; color:var(--muted); }
                .empty-state h3 { font-size:.95rem; color:var(--text); margin-bottom:6px; font-weight:600; }

                .editor-container { border:1px solid var(--border); height:600px; }

                .email-status { display:inline-flex; align-items:center; gap:6px; font-size:.72rem; font-weight:600; padding:4px 10px; }
                .email-on  { background:rgba(16,185,129,.15); color:#6EE7B7; }
                .email-off { background:rgba(239,68,68,.1);   color:#FCA5A5; }

                @media (max-width:900px) { .stats-grid { grid-template-columns:repeat(2,1fr); } }
            `;

            const SHARED_JS = `
                const _tc = Object.assign(document.createElement('div'), { className:'toast-container' });
                document.body.appendChild(_tc);

                function toast(msg, type='default', dur=3500) {
                    const t = document.createElement('div');
                    t.className = 'toast ' + type;
                    t.innerHTML = '<span class="toast-msg">' + msg + '</span><button class="toast-close" onclick="this.parentElement.remove()">X</button>';
                    _tc.appendChild(t);
                    setTimeout(() => { t.style.animation='toastOut .3s ease forwards'; setTimeout(()=>t.remove(),300); }, dur);
                }

                function confirmAction(msg, onYes) {
                    const ov = document.createElement('div');
                    ov.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.55);z-index:9998;display:flex;align-items:center;justify-content:center;';
                    ov.innerHTML = \`<div style="background:#1A1A1A;padding:28px;max-width:380px;width:90%;border:1px solid #333;">
                        <p style="font-size:.95rem;font-weight:600;margin-bottom:20px;">\${msg}</p>
                        <div style="display:flex;gap:10px;justify-content:flex-end;">
                            <button onclick="this.closest('[style]').remove()" style="padding:7px 18px;background:#2A2A2A;border:1px solid #444;color:#fff;cursor:pointer;font-family:Inter;font-weight:600;font-size:.82rem;">Cancel</button>
                            <button id="_confirmYes" style="padding:7px 18px;background:#E8002D;color:#fff;border:none;cursor:pointer;font-family:Inter;font-weight:600;font-size:.82rem;">Confirm</button>
                        </div>
                    </div>\`;
                    ov.querySelector('#_confirmYes').onclick = () => { ov.remove(); onYes(); };
                    ov.onclick = e => { if (e.target === ov) ov.remove(); };
                    document.body.appendChild(ov);
                }
            `;

            const shell = (title, body, activeTab, extraJs = '') => `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${title} — Distorted Admin</title>
    <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=Anton&display=swap" rel="stylesheet">
    <script src="https://cdn.jsdelivr.net/npm/tinymce@6.8.3/tinymce.min.js"></script>
    <script src="https://cdnjs.cloudflare.com/ajax/libs/Sortable/1.15.0/Sortable.min.js"></script>
    <script src="https://cdnjs.cloudflare.com/ajax/libs/ace/1.32.3/ace.js"></script>
    <style>${SHARED_CSS}</style>
</head>
<body>
<aside class="sidebar">
    <a class="brand" href="/admin">
        <div class="brand-logo">DR</div>
        <div><div class="brand-name">Distorted Records</div><div class="brand-sub">Content Studio</div></div>
    </a>
    <nav class="nav">
        <div class="nav-label">Content</div>
        <a href="/admin"             class="${activeTab==='posts'       ?'active':''}">All Posts</a>
        <a href="/admin/write"       class="${activeTab==='write'       ?'active':''}">Add New Post</a>
        <div class="nav-label">Audience</div>
        <a href="/admin/subscribers" class="${activeTab==='subscribers' ?'active':''}">Subscribers</a>
        <div class="nav-label">Site</div>
        <a href="/admin/builder"     class="${activeTab==='builder'     ?'active':''}">Homepage Layout</a>
        <a href="/admin/pages"       class="${activeTab==='pages'       ?'active':''}">Code Editor</a>
    </nav>
    <div class="sidebar-footer">
        <a href="/" target="_blank">View Live Site</a>
        <a href="/admin/logout" class="logout">Log Out</a>
    </div>
</aside>
<div class="main">
    ${body}
</div>
<script>${SHARED_JS}</script>
${extraJs}
</body></html>`;

            // ── DASHBOARD ─────────────────────────────────────────────────────
            if (pathname === '/admin') {
                const posts     = getJSON(POSTS_FILE);
                const subs      = getJSON(SUBSCRIBERS_FILE);
                const cNews     = posts.filter(p => p.type === 'news').length;
                const cTrend    = posts.filter(p => p.type === 'trending').length;
                const cHeadline = posts.filter(p => p.type === 'headline').length;
                const badgeMap  = { news:'badge-news', trending:'badge-trending', headline:'badge-headline' };
                const labelMap  = { news:'Article', trending:'Trending', headline:'Headline' };

                const rows = posts.length === 0
                    ? `<tr><td colspan="4"><div class="empty-state"><h3>No posts yet</h3><p>Create your first post to get started.</p></div></td></tr>`
                    : posts.map((p, i) => `
                        <tr class="post-row" data-title="${(p.title||'').toLowerCase()}" data-type="${p.type||'news'}">
                            <td>
                                <div style="display:flex;align-items:center;gap:10px;">
                                    ${p.image ? `<img src="${p.image}" style="width:40px;height:40px;object-fit:cover;border:1px solid var(--border);flex-shrink:0;">` : '<div style="width:40px;height:40px;background:#222;border:1px solid var(--border);display:inline-flex;align-items:center;justify-content:center;font-size:.6rem;color:#555;flex-shrink:0;">IMG</div>'}
                                    <div>
                                        <div style="font-weight:600;color:var(--text);">${p.title||'Untitled'}</div>
                                        <div style="font-size:.72rem;color:var(--muted);margin-top:2px;">${new Date(p.date).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'})}</div>
                                    </div>
                                </div>
                            </td>
                            <td><span class="badge ${badgeMap[p.type]||'badge-news'}">${labelMap[p.type]||'Article'}</span></td>
                            <td style="color:var(--muted);font-size:.78rem;">${p.content?Math.ceil(p.content.replace(/<[^>]+>/g,'').split(' ').length/200)+' min':''}</td>
                            <td>
                                <div style="display:flex;align-items:center;gap:10px;">
                                    <a href="/admin/write?id=${i}" class="btn btn-outline btn-sm">Edit</a>
                                    <button class="btn-danger" onclick="delPost(${i})">Delete</button>
                                </div>
                            </td>
                        </tr>`).join('');

                res.writeHead(200, { 'Content-Type': 'text/html' });
                return res.end(shell('Dashboard', `
                    <div class="top-bar">
                        <div class="top-bar-left"><span class="page-title">Dashboard</span></div>
                        <div style="display:flex;align-items:center;gap:10px;">
                            <a href="/admin/write" class="btn btn-primary btn-sm">+ New Post</a>
                        </div>
                    </div>
                    <div class="content-area">
                        <div class="stats-grid">
                            <div class="stat-card" style="--stat-c:#E8002D;">
                                <div class="stat-label">Total Posts</div>
                                <div class="stat-value">${posts.length}</div>
                                <div class="stat-desc">All content</div>
                            </div>
                            <div class="stat-card" style="--stat-c:#3B82F6;">
                                <div class="stat-label">Articles</div>
                                <div class="stat-value">${cNews}</div>
                                <div class="stat-desc">Standard news</div>
                            </div>
                            <div class="stat-card" style="--stat-c:#7B2FBE;">
                                <div class="stat-label">Trending</div>
                                <div class="stat-value">${cTrend}</div>
                                <div class="stat-desc">Ticker items</div>
                            </div>
                            <div class="stat-card" style="--stat-c:#10B981;">
                                <div class="stat-label">Subscribers</div>
                                <div class="stat-value">${subs.length}</div>
                                <div class="stat-desc">Email list</div>
                            </div>
                        </div>
                        <div class="card">
                            <div class="card-header">
                                <h2>All Posts</h2>
                                <div style="display:flex;align-items:center;gap:10px;">
                                    <input type="text" id="searchInput" placeholder="Search..." oninput="filterPosts()" style="max-width:200px;font-size:.78rem;">
                                    <select id="filterType" onchange="filterPosts()" style="width:auto;padding:7px 10px;font-size:.78rem;">
                                        <option value="">All types</option>
                                        <option value="news">Articles</option>
                                        <option value="trending">Trending</option>
                                        <option value="headline">Headlines</option>
                                    </select>
                                </div>
                            </div>
                            <table class="table">
                                <thead><tr><th>Post</th><th width="110">Type</th><th width="90">Length</th><th width="130">Actions</th></tr></thead>
                                <tbody id="postsBody">${rows}</tbody>
                            </table>
                        </div>
                    </div>
                `, 'posts', `<script>
                    async function delPost(i) {
                        confirmAction('Delete this post? This cannot be undone.', async () => {
                            await fetch('/admin/api/posts/delete',{method:'POST',body:JSON.stringify({index:i})});
                            toast('Post deleted.','success');
                            setTimeout(()=>location.reload(),700);
                        });
                    }
                    function filterPosts() {
                        const q = document.getElementById('searchInput').value.toLowerCase();
                        const t = document.getElementById('filterType').value;
                        document.querySelectorAll('.post-row').forEach(r => {
                            r.style.display = ((!q||r.dataset.title.includes(q))&&(!t||r.dataset.type===t))?'':'none';
                        });
                    }
                </script>`));
            }

            // ── SUBSCRIBERS ───────────────────────────────────────────────────
            else if (pathname === '/admin/subscribers') {
                const subs = getJSON(SUBSCRIBERS_FILE);

                const rows = subs.length === 0
                    ? `<tr><td colspan="3"><div class="empty-state"><h3>No subscribers yet</h3><p>People who sign up on the site will appear here.</p></div></td></tr>`
                    : subs.map((s, i) => `
                        <tr>
                            <td style="font-weight:500;">${s.email}</td>
                            <td style="color:var(--muted);font-size:.78rem;">${new Date(s.date).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'})}</td>
                            <td><button class="btn-danger" onclick="delSub('${s.email.replace(/'/g,"\\'")}')">Remove</button></td>
                        </tr>`).join('');

                res.writeHead(200, { 'Content-Type': 'text/html' });
                return res.end(shell('Subscribers', `
                    <div class="top-bar">
                        <div class="top-bar-left"><span class="page-title">Subscribers</span></div>
                        <div style="display:flex;align-items:center;gap:10px;">
                            <a href="/admin/api/subscribers/export" class="btn btn-dark btn-sm">Export CSV</a>
                        </div>
                    </div>
                    <div class="content-area">
                        <div class="stats-grid" style="grid-template-columns:repeat(2,1fr);">
                            <div class="stat-card" style="--stat-c:#10B981;">
                                <div class="stat-label">Total Subscribers</div>
                                <div class="stat-value">${subs.length}</div>
                                <div class="stat-desc">All time</div>
                            </div>
                            <div class="stat-card" style="--stat-c:#7B2FBE;">
                                <div class="stat-label">This Month</div>
                                <div class="stat-value">${subs.filter(s=>new Date(s.date)>new Date(Date.now()-30*864e5)).length}</div>
                                <div class="stat-desc">Last 30 days</div>
                            </div>
                        </div>
                        <div class="card">
                            <div class="card-header">
                                <h2>Email List</h2>
                                <input type="text" id="subSearch" placeholder="Search email..." oninput="filterSubs()" style="max-width:220px;font-size:.78rem;">
                            </div>
                            <table class="table">
                                <thead><tr><th>Email</th><th width="160">Date Subscribed</th><th width="80">Action</th></tr></thead>
                                <tbody id="subBody">${rows}</tbody>
                            </table>
                        </div>
                    </div>
                `, 'subscribers', `<script>
                    async function delSub(email) {
                        confirmAction('Remove ' + email + ' from the list?', async () => {
                            await fetch('/admin/api/subscribers/delete',{method:'POST',body:JSON.stringify({email})});
                            toast('Subscriber removed.','success');
                            setTimeout(()=>location.reload(),700);
                        });
                    }
                    function filterSubs() {
                        const q = document.getElementById('subSearch').value.toLowerCase();
                        document.querySelectorAll('#subBody tr').forEach(r => {
                            const email = r.querySelector('td');
                            if (email) r.style.display = (!q||email.textContent.toLowerCase().includes(q))?'':'none';
                        });
                    }
                </script>`));
            }

            // ── WRITE / EDIT ──────────────────────────────────────────────────
            else if (pathname === '/admin/write') {
                const id   = url.searchParams.get('id');
                const posts = getJSON(POSTS_FILE);
                const post = id !== null ? posts[id] : { title:'', image:'', content:'', type:'news' };

                res.writeHead(200, { 'Content-Type': 'text/html' });
                return res.end(shell(id !== null ? 'Edit Post' : 'New Post', `
                    <div class="top-bar">
                        <div class="top-bar-left">
                            <a href="/admin" class="btn btn-ghost btn-sm">Back</a>
                            <span class="page-title">${id !== null ? 'Edit Post' : 'New Post'}</span>
                        </div>
                        <div style="display:flex;align-items:center;gap:10px;">
                            <span id="saveStatus" style="font-size:.78rem;color:var(--muted);"></span>
                            <button onclick="submitPost()" class="btn btn-primary btn-lg" id="pubBtn">${id !== null ? 'Update Post' : 'Publish Post'}</button>
                        </div>
                    </div>
                    <div class="content-area">
                        <input type="hidden" id="postId" value="${id !== null ? id : ''}">
                        <div style="display:flex;gap:20px;align-items:flex-start;">
                            <div style="flex:2;min-width:0;">
                                <div class="form-group" style="margin-bottom:14px;">
                                    <input type="text" id="title" value="${(post.title||'').replace(/"/g,'&quot;')}" placeholder="Post title" style="font-size:1.3rem;padding:12px 14px;font-weight:700;border-width:2px;" required>
                                    <div style="display:flex;justify-content:space-between;margin-top:4px;">
                                        <span class="form-hint">Keep it punchy.</span>
                                        <span id="charCount" style="font-size:.72rem;color:var(--muted);">0 chars</span>
                                    </div>
                                </div>
                                <textarea id="content">${post.content||''}</textarea>
                            </div>
                            <div style="flex:0 0 280px;">
                                <div class="card" style="margin-bottom:14px;">
                                    <div class="card-header"><h2>Publish</h2></div>
                                    <div class="card-body">
                                        <div class="form-group">
                                            <label class="form-label">Category</label>
                                            <select id="type">
                                                <option value="news"     ${post.type==='news'    ?'selected':''}>Article</option>
                                                <option value="trending" ${post.type==='trending'?'selected':''}>Trending (Ticker)</option>
                                                <option value="headline" ${post.type==='headline'?'selected':''}>Major Headline</option>
                                            </select>
                                        </div>
                                        <button onclick="submitPost()" class="btn btn-primary btn-full btn-lg">${id !== null ? 'Update Post' : 'Publish Post'}</button>
                                        ${id !== null ? '<button onclick="deleteThis()" class="btn btn-ghost btn-full" style="margin-top:8px;color:var(--danger);">Delete Post</button>' : ''}
                                    </div>
                                </div>
                                <div class="card">
                                    <div class="card-header"><h2>Featured Image</h2></div>
                                    <div class="card-body">
                                        <input type="hidden" id="image" value="${post.image||''}">
                                        <div class="drag-zone" id="dropZone">
                                            <strong>Click or drag image here</strong>
                                            <span style="font-size:.78rem;">PNG, JPG, WebP — max 10MB</span>
                                        </div>
                                        <input type="file" id="fileInput" accept="image/*" style="display:none;">
                                        <img id="imgPreview" class="img-preview" src="${post.image||''}" style="${post.image?'display:block':''}">
                                        ${post.image ? '<button type="button" class="btn btn-ghost btn-sm" style="margin-top:6px;color:var(--danger);" onclick="clearImg()">Remove Image</button>' : ''}
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                `, 'write', `<script>
                    tinymce.init({
                        selector:'#content', height:520, menubar:false, skin:'oxide-dark', content_css:'dark',
                        plugins:'image link lists table code',
                        toolbar:'undo redo | styleselect | bold italic | alignleft aligncenter | bullist numlist | link image | code',
                        content_style:'body{font-family:Inter,sans-serif;font-size:15px;line-height:1.7;color:#f0f0f0;background:#111;}',
                        images_upload_handler: async blobInfo => new Promise((res,rej)=>{
                            const reader=new FileReader(); reader.readAsDataURL(blobInfo.blob());
                            reader.onload=async()=>{ try{ const r=await fetch('/admin/api/upload',{method:'POST',body:JSON.stringify({name:blobInfo.filename(),data:reader.result})}); const j=await r.json(); res(j.url); }catch(e){rej('Upload failed');} };
                        })
                    });
                    const titleEl = document.getElementById('title');
                    titleEl.addEventListener('input', ()=>document.getElementById('charCount').textContent=titleEl.value.length+' chars');
                    document.getElementById('charCount').textContent=titleEl.value.length+' chars';

                    const zone = document.getElementById('dropZone');
                    const fi   = document.getElementById('fileInput');
                    zone.onclick=()=>fi.click();
                    zone.ondragover=e=>{e.preventDefault();zone.classList.add('dragover');};
                    zone.ondragleave=()=>zone.classList.remove('dragover');
                    zone.ondrop=e=>{e.preventDefault();zone.classList.remove('dragover');handleFile(e.dataTransfer.files[0]);};
                    fi.onchange=e=>handleFile(e.target.files[0]);
                    async function handleFile(file) {
                        if(!file||!file.type.startsWith('image/')) return toast('Select an image file.','error');
                        zone.querySelector('strong').textContent='Uploading...';
                        const r=new FileReader(); r.readAsDataURL(file);
                        r.onload=async()=>{
                            const res=await fetch('/admin/api/upload',{method:'POST',body:JSON.stringify({name:file.name,data:r.result})});
                            const j=await res.json();
                            document.getElementById('image').value=j.url;
                            const p=document.getElementById('imgPreview'); p.src=j.url; p.style.display='block';
                            zone.querySelector('strong').textContent='Click or drag image here';
                            toast('Image uploaded!','success');
                        };
                    }
                    function clearImg(){document.getElementById('image').value='';const p=document.getElementById('imgPreview');p.src='';p.style.display='none';}

                    async function submitPost() {
                        const title = document.getElementById('title').value.trim();
                        if(!title) return toast('Please enter a title.','error');
                        document.getElementById('pubBtn').textContent='Saving...';
                        document.getElementById('saveStatus').textContent='Saving...';
                        const id = document.getElementById('postId').value;
                        const data = { title, image:document.getElementById('image').value, content:tinymce.get('content').getContent(), type:document.getElementById('type').value, date:new Date().toISOString() };
                        if(id!=='') data.index=id;
                        await fetch(id===''?'/admin/api/posts':'/admin/api/posts/update',{method:'POST',body:JSON.stringify(data)});
                        toast(id===''?'Post published!':'Post updated!','success');
                        setTimeout(()=>window.location.href='/admin',700);
                    }
                    ${id !== null ? `async function deleteThis(){ confirmAction('Delete this post permanently?',async()=>{ await fetch('/admin/api/posts/delete',{method:'POST',body:JSON.stringify({index:${id}})}); toast('Deleted.','success'); setTimeout(()=>window.location.href='/admin',700); }); }` : ''}
                </script>`));
            }

            // ── LAYOUT BUILDER ────────────────────────────────────────────────
            else if (pathname === '/admin/builder') {
                const layout = getJSON(LAYOUT_FILE);
                const items  = layout.map(b => `
                    <div class="layout-item" data-id="${b.id}">
                        <div style="display:flex;align-items:center;gap:14px;">
                            <span class="drag-grip">:::</span>
                            <div>
                                <div class="section-name">${b.type}</div>
                                <div class="section-id">id: <code>${b.id}</code></div>
                            </div>
                        </div>
                        <div style="display:flex;align-items:center;gap:14px;">
                            ${b.id==='hero' ? `
                                <input type="hidden" class="hero-url" value="${b.url||''}">
                                <button class="btn btn-outline btn-sm" onclick="document.getElementById('heroUpload').click()">Upload Hero</button>
                                <input type="file" id="heroUpload" style="display:none;" accept="image/*" onchange="uploadHero(this)">
                                ${b.url?`<img src="${b.url}" style="height:26px;border:1px solid var(--border);">`:''}`:''}
                            <div style="display:flex;align-items:center;gap:8px;">
                                <span class="toggle-label" id="lbl-${b.id}">${b.visible?'On':'Off'}</span>
                                <label class="toggle">
                                    <input type="checkbox" class="vis-toggle" ${b.visible?'checked':''} onchange="document.getElementById('lbl-${b.id}').textContent=this.checked?'On':'Off'">
                                    <span class="toggle-track"></span>
                                </label>
                            </div>
                        </div>
                    </div>`).join('');

                res.writeHead(200, { 'Content-Type': 'text/html' });
                return res.end(shell('Layout Builder', `
                    <div class="top-bar">
                        <span class="page-title">Homepage Layout</span>
                        <button class="btn btn-primary" onclick="saveLayout()" id="saveBtn">Save Layout</button>
                    </div>
                    <div class="content-area">
                        <div class="alert alert-info">Drag sections to reorder. Toggle to show or hide on the homepage.</div>
                        <div id="layoutList">${items}</div>
                    </div>
                `, 'builder', `<script>
                    new Sortable(document.getElementById('layoutList'),{animation:200,handle:'.drag-grip',ghostClass:'sortable-ghost',chosenClass:'sortable-chosen'});
                    async function uploadHero(input){
                        const file=input.files[0]; if(!file) return;
                        const reader=new FileReader(); reader.readAsDataURL(file);
                        reader.onload=async()=>{const r=await fetch('/admin/api/upload',{method:'POST',body:JSON.stringify({name:file.name,data:reader.result})}); const j=await r.json(); input.parentNode.querySelector('.hero-url').value=j.url; toast('Hero uploaded! Save layout to apply.','success');};
                    }
                    async function saveLayout(){
                        document.getElementById('saveBtn').textContent='Saving...';
                        const data=Array.from(document.querySelectorAll('#layoutList .layout-item')).map(el=>({
                            id:el.dataset.id, type:el.querySelector('.section-name').textContent,
                            visible:el.querySelector('.vis-toggle').checked,
                            url:el.querySelector('.hero-url')?el.querySelector('.hero-url').value:''
                        }));
                        await fetch('/admin/api/layout',{method:'POST',body:JSON.stringify(data)});
                        toast('Layout saved!','success');
                        document.getElementById('saveBtn').textContent='Save Layout';
                    }
                </script>`));
            }

            // ── PAGES LIST ────────────────────────────────────────────────────
            else if (pathname === '/admin/pages') {
                const htmlFiles = fs.readdirSync(DIR).filter(f => f.endsWith('.html'));
                const rows = htmlFiles.map(f => `
                    <tr>
                        <td><span style="font-family:monospace;font-weight:600;">${f}</span></td>
                        <td width="100"><a href="/admin/edit?file=${f}" class="btn btn-outline btn-sm">Edit</a></td>
                    </tr>`).join('');

                res.writeHead(200, { 'Content-Type': 'text/html' });
                return res.end(shell('Code Editor', `
                    <div class="top-bar"><span class="page-title">Theme Files</span></div>
                    <div class="content-area">
                        <div class="alert alert-warning">Editing these files changes the live site source code. Be careful.</div>
                        <div class="card">
                            <table class="table">
                                <thead><tr><th>File</th><th>Action</th></tr></thead>
                                <tbody>${rows}</tbody>
                            </table>
                        </div>
                    </div>
                `, 'pages'));
            }

            // ── CODE EDITOR ───────────────────────────────────────────────────
            else if (pathname === '/admin/edit') {
                const file    = url.searchParams.get('file');
                const content = fs.readFileSync(path.join(DIR, path.basename(file)), 'utf8');

                res.writeHead(200, { 'Content-Type': 'text/html' });
                return res.end(shell(`Editing ${file}`, `
                    <div class="top-bar">
                        <div class="top-bar-left">
                            <a href="/admin/pages" class="btn btn-ghost btn-sm">Back</a>
                            <span class="page-title">Editing: <code style="font-size:.85em;background:#2A2A2A;padding:2px 6px;">${file}</code></span>
                        </div>
                        <button class="btn btn-primary" onclick="saveCode()" id="saveBtn">Save File</button>
                    </div>
                    <div class="content-area">
                        <div class="editor-container">
                            <div id="editor" style="height:100%;width:100%;">${content.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')}</div>
                        </div>
                    </div>
                `, 'pages', `<script>
                    const editor = ace.edit('editor');
                    editor.setTheme('ace/theme/tomorrow_night');
                    editor.session.setMode('ace/mode/html');
                    editor.setFontSize(13);
                    editor.setShowPrintMargin(false);
                    async function saveCode(){
                        document.getElementById('saveBtn').textContent='Saving...';
                        await fetch('/admin/api/save_code',{method:'POST',body:JSON.stringify({file:'${file}',content:editor.getValue()})});
                        toast('File saved!','success');
                        document.getElementById('saveBtn').textContent='Save File';
                    }
                </script>`));
            }

            res.writeHead(404); return res.end('Admin page not found');
        }

        // ── PUBLIC STATIC FILES ───────────────────────────────────────────────
        let urlPath  = pathname === '/' ? '/index.html' : pathname;
        let filePath = path.join(DIR, urlPath);

        if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
            const ext   = path.extname(filePath);
            const types = { '.html':'text/html', '.json':'application/json', '.css':'text/css', '.js':'application/javascript', '.png':'image/png', '.jpg':'image/jpeg', '.jpeg':'image/jpeg', '.webp':'image/webp', '.gif':'image/gif', '.svg':'image/svg+xml' };

            if (urlPath === '/index.html') {
                const posts = getJSON(POSTS_FILE);
                let html    = fs.readFileSync(filePath, 'utf8');
                html = html.replace('</head>', `<script>window.__POSTS__=${JSON.stringify(posts)};</script>\n</head>`);
                res.writeHead(200, { 'Content-Type': 'text/html' });
                return res.end(html);
            }

            res.writeHead(200, { 'Content-Type': types[ext] || 'application/octet-stream' });
            res.end(fs.readFileSync(filePath));
        } else {
            res.writeHead(404); res.end('Not Found');
        }

    } catch (e) {
        console.error(e);
        if (!res.headersSent) { res.writeHead(500); res.end('Server Error'); }
    }
});

// ── Start servers ─────────────────────────────────────────────────────────────
const hasCerts = fs.existsSync(CERT_FILE) && fs.existsSync(KEY_FILE);

server.listen(PORT, () => {
    const httpsNote = hasCerts
        ? `https://localhost:${HTTPS_PORT}/admin`
        : `Run "node gen-cert.js" to enable HTTPS`;
    console.log(`
  DISTORTED RECORDS
  -----------------
  Site:      http://localhost:${PORT}
  Admin:     http://localhost:${PORT}/admin
  HTTPS:     ${httpsNote}
  Code:      ${ADMIN_CODE === 'distorted2026' ? 'distorted2026 (default — set ADMIN_CODE in .env)' : '(custom)'}
  Files:     ${DIR}
`);
});

if (hasCerts) {
    const sslOpts = { cert: fs.readFileSync(CERT_FILE), key: fs.readFileSync(KEY_FILE) };
    https.createServer(sslOpts, server.listeners('request')[0]).listen(HTTPS_PORT, () => {
        console.log(`  HTTPS running on port ${HTTPS_PORT}`);
    });
} else {
    console.log('  No certs found. Run "node gen-cert.js" to generate them.\n');
}
