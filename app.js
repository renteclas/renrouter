/**
 * AL Transportes — Servidor SEGURO v3
 * Adaptado para Render.com (hospedagem gratuita em nuvem)
 *
 * Dois perfis de acesso:
 *   EDITOR        → acesso completo (importar, montar rotas, apagar, backup)
 *   VISUALIZADOR  → só consulta e impressão de mapas
 */

const http   = require('http');
const fs     = require('fs');
const path   = require('path');
const crypto = require('crypto');

// ════════════════════════════════════════════════════
// ⚙  CONFIGURAÇÕES
//    As senhas vêm das variáveis de ambiente do Render.
//    Você pode alterá-las no painel: Environment → Add Env Var
// ════════════════════════════════════════════════════
const CONFIG = {
  porta:             process.env.PORT || 3000,
  senhaEditor:       process.env.AL_SENHA_EDITOR       || '12345678',
  senhaVisualizador: process.env.AL_SENHA_VISUALIZADOR || '12345',
  sessaoMs:          8 * 60 * 60 * 1000,
  maxTentativas:     5,
  bloqueioMs:        15 * 60 * 1000,
  maxBodyBytes:      5 * 1024 * 1024,
};
// ════════════════════════════════════════════════════

// No Render, o disco persistente é montado em /var/dados
// Localmente usa a pasta ./dados normal
const DADOS_DIR = process.env.RENDER ? '/var/dados' : path.join(__dirname, 'dados');
const DATA_FILE = path.join(DADOS_DIR, 'banco.json');
const LOG_FILE  = path.join(DADOS_DIR, 'acesso.log');

if (!fs.existsSync(DADOS_DIR)) fs.mkdirSync(DADOS_DIR, { recursive: true });
if (!fs.existsSync(DATA_FILE))
  fs.writeFileSync(DATA_FILE, JSON.stringify({ notas: [], rotas: [], meta: [] }, null, 2));

const sessoes    = new Map();
const tentativas = new Map();

function lerBanco() {
  try { return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')); }
  catch { return { notas: [], rotas: [], meta: [] }; }
}
function salvarBanco(db) { fs.writeFileSync(DATA_FILE, JSON.stringify(db, null, 2)); }
function gerarToken() { return crypto.randomBytes(32).toString('hex'); }
function log(ip, msg) {
  const linha = `[${new Date().toLocaleString('pt-BR')}] ${String(ip).padEnd(16)} ${msg}\n`;
  process.stdout.write(linha);
  try { fs.appendFileSync(LOG_FILE, linha); } catch {}
}
function getIP(req) {
  return (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim().replace('::ffff:', '');
}
function getSessao(req) {
  const m = (req.headers['cookie'] || '').match(/altok=([a-f0-9]{64})/);
  if (!m) return null;
  const s = sessoes.get(m[1]);
  if (!s) return null;
  if (Date.now() > s.expira) { sessoes.delete(m[1]); return null; }
  return s;
}

const SEG = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options':        'SAMEORIGIN',
  'X-XSS-Protection':       '1; mode=block',
  'Referrer-Policy':        'no-referrer',
  'Cache-Control':          'no-store',
};

function paginaLogin(res, erro = '') {
  const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>AL Transportes — Acesso</title>
<style>
*{box-sizing:border-box;margin:0;padding:0}
body{background:#0f1115;font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh}
.box{background:#181c22;border:1px solid #252c3a;border-radius:12px;padding:36px 32px;width:370px;text-align:center}
.logo{font-size:24px;font-weight:900;color:#C0111F;letter-spacing:1px;margin-bottom:4px}
.sub{font-size:11px;color:#7a8494;margin-bottom:24px}
label.fl{display:block;text-align:left;font-size:11px;color:#7a8494;font-weight:700;text-transform:uppercase;letter-spacing:.7px;margin-bottom:6px}
input[type=password]{width:100%;background:#0f1115;border:1px solid #252c3a;border-radius:7px;padding:11px 14px;color:#f0f0f0;font-size:14px;outline:none;margin-bottom:18px}
input[type=password]:focus{border-color:#C0111F}
.perfis{display:flex;gap:10px;margin-bottom:20px}
.po{flex:1;border:2px solid #252c3a;border-radius:8px;padding:14px 8px;cursor:pointer;transition:.2s;position:relative;user-select:none}
.po input{position:absolute;opacity:0;width:0;height:0}
.po .ic{font-size:24px;display:block;margin-bottom:5px}
.po .lb{font-size:11px;font-weight:800;color:#7a8494;text-transform:uppercase;letter-spacing:.5px}
.po .ds{font-size:9px;color:#444;margin-top:4px;line-height:1.4}
.po:has(input:checked){border-color:#C0111F;background:rgba(192,17,31,.1)}
.po:has(input:checked) .lb{color:#fff}
.po:has(input:checked) .ds{color:#aaa}
button{width:100%;background:#C0111F;color:#fff;border:none;border-radius:7px;padding:12px;font-size:14px;font-weight:800;cursor:pointer}
button:hover{background:#8c0a15}
.erro{background:rgba(232,64,64,.12);border:1px solid rgba(232,64,64,.35);color:#e84040;border-radius:6px;padding:9px 13px;font-size:12px;margin-bottom:16px;text-align:left}
.aviso{background:rgba(245,166,35,.1);border:1px solid rgba(245,166,35,.3);color:#F5A623;border-radius:6px;padding:9px 13px;font-size:11px;margin-bottom:16px;text-align:left}
.lock{font-size:44px;margin-bottom:14px}
</style>
</head>
<body>
<div class="box">
  <div class="lock">🔒</div>
  <div class="logo">AL TRANSPORTES</div>
  <div class="sub">Sistema de Roteirização — Acesso Restrito</div>
  <div class="aviso">⚡ Hospedado no Render.com — se o servidor estava inativo, pode levar até 30s para responder na primeira vez.</div>
  ${erro ? `<div class="erro">⚠ ${erro}</div>` : ''}
  <form method="POST" action="/login">
    <div class="perfis">
      <label class="po">
        <input type="radio" name="perfil" value="editor" checked>
        <span class="ic">✏️</span>
        <span class="lb">Editor</span>
        <span class="ds">Acesso completo</span>
      </label>
      <label class="po">
        <input type="radio" name="perfil" value="visualizador">
        <span class="ic">👁️</span>
        <span class="lb">Visualizador</span>
        <span class="ds">Consulta e impressão</span>
      </label>
    </div>
    <label class="fl">Senha de acesso</label>
    <input type="password" name="senha" placeholder="Digite a senha" autofocus autocomplete="current-password">
    <button type="submit">Entrar →</button>
  </form>
</div>
</body>
</html>`;
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', ...SEG });
  res.end(html);
}

function json(res, data, status = 200) {
  res.writeHead(status, { 'Content-Type': 'application/json', ...SEG });
  res.end(JSON.stringify(data));
}

function lerBody(req, isJson = true) {
  return new Promise((res, rej) => {
    let body = '', bytes = 0;
    req.on('data', c => {
      bytes += c.length;
      if (bytes > CONFIG.maxBodyBytes) { req.destroy(); return rej(new Error('Body grande')); }
      body += c;
    });
    req.on('end', () => {
      if (!isJson) return res(body);
      try { res(JSON.parse(body || '{}')); } catch { res({}); }
    });
    req.on('error', rej);
  });
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js':   'application/javascript',
  '.css':  'text/css',
  '.json': 'application/json',
  '.png':  'image/png',
  '.ico':  'image/x-icon',
};

// ════════════════════════════════════════════════════
const server = http.createServer(async (req, res) => {
  const ip  = getIP(req);
  const url = req.url.split('?')[0];

  const tentIP = tentativas.get(ip);
  if (tentIP && Date.now() < tentIP.bloqueadoAte) {
    const r = Math.ceil((tentIP.bloqueadoAte - Date.now()) / 60000);
    res.writeHead(429, SEG);
    return res.end(`Bloqueado. Aguarde ${r} min.`);
  }

  // ── LOGIN ───────────────────────────────────────────────────────────────────
  if (req.method === 'POST' && url === '/login') {
    const body   = await lerBody(req, false);
    const p      = new URLSearchParams(body);
    const senha  = p.get('senha')  || '';
    const perfil = p.get('perfil') || 'visualizador';
    const ok = (perfil === 'editor'       && senha === CONFIG.senhaEditor) ||
               (perfil === 'visualizador' && senha === CONFIG.senhaVisualizador);
    if (ok) {
      tentativas.delete(ip);
      const token = gerarToken();
      sessoes.set(token, { ip, perfil, expira: Date.now() + CONFIG.sessaoMs });
      log(ip, `LOGIN ${perfil.toUpperCase()}`);
      res.writeHead(302, {
        'Location':   '/',
        'Set-Cookie': `altok=${token}; HttpOnly; SameSite=Strict; Path=/`,
        ...SEG,
      });
      return res.end();
    }
    const reg = tentativas.get(ip) || { count: 0, bloqueadoAte: 0 };
    reg.count++;
    if (reg.count >= CONFIG.maxTentativas) {
      reg.bloqueadoAte = Date.now() + CONFIG.bloqueioMs;
      reg.count = 0;
      log(ip, 'BLOQUEADO-TENTATIVAS');
    } else {
      log(ip, `SENHA-ERRADA perfil=${perfil} (${reg.count}/${CONFIG.maxTentativas})`);
    }
    tentativas.set(ip, reg);
    return paginaLogin(res, reg.bloqueadoAte
      ? `IP bloqueado por ${CONFIG.bloqueioMs / 60000} min.`
      : `Senha incorreta. (${reg.count}/${CONFIG.maxTentativas})`);
  }

  // ── LOGOUT ──────────────────────────────────────────────────────────────────
  if (url === '/logout') {
    const m = (req.headers['cookie'] || '').match(/altok=([a-f0-9]{64})/);
    if (m) sessoes.delete(m[1]);
    res.writeHead(302, { 'Location': '/login', 'Set-Cookie': 'altok=; Max-Age=0; Path=/' });
    return res.end();
  }

  if (url === '/login') return paginaLogin(res);

  // ── EXIGE SESSÃO ────────────────────────────────────────────────────────────
  const sessao = getSessao(req);
  if (!sessao) {
    if (url.startsWith('/api/')) return json(res, { erro: 'Não autenticado' }, 401);
    res.writeHead(302, { 'Location': '/login' });
    return res.end();
  }
  const { perfil } = sessao;

  if (req.method === 'OPTIONS') { res.writeHead(204, SEG); return res.end(); }

  // ── API ─────────────────────────────────────────────────────────────────────
  if (url.startsWith('/api/')) {
    const db = lerBanco();

    if (req.method === 'GET' && url === '/api/perfil')
      return json(res, { perfil });

    if (req.method === 'GET' && url === '/api/notas') {
      const uf = new URL(req.url, 'http://l').searchParams.get('uf');
      return json(res, uf ? db.notas.filter(n => n.uf === uf) : db.notas);
    }
    if (req.method === 'GET' && url === '/api/rotas')  return json(res, db.rotas);
    if (req.method === 'GET' && url.startsWith('/api/meta/')) {
      const key  = url.replace('/api/meta/', '');
      const item = db.meta.find(m => m.key === key);
      return json(res, item ? item.val : null);
    }
    if (req.method === 'GET' && url === '/api/status') {
      return json(res, {
        ok: true,
        notas: {
          PE:    db.notas.filter(n => n.uf === 'PE').length,
          PB:    db.notas.filter(n => n.uf === 'PB').length,
          RN:    db.notas.filter(n => n.uf === 'RN').length,
          total: db.notas.length,
        },
        rotas:  db.rotas.length,
        perfil,
      });
    }

    // Backup do banco (só Editor) — baixa o banco.json completo
    if (req.method === 'GET' && url === '/api/backup') {
      if (perfil !== 'editor') return json(res, { erro: 'Sem permissão.' }, 403);
      const conteudo = fs.readFileSync(DATA_FILE, 'utf8');
      res.writeHead(200, {
        'Content-Type':        'application/json',
        'Content-Disposition': `attachment; filename="backup-altransportes-${Date.now()}.json"`,
        ...SEG,
      });
      return res.end(conteudo);
    }

    // Restore do banco (só Editor) — restaura a partir de um backup
    if (req.method === 'POST' && url === '/api/restore') {
      if (perfil !== 'editor') return json(res, { erro: 'Sem permissão.' }, 403);
      const dados = await lerBody(req);
      if (!dados.notas || !dados.rotas) return json(res, { erro: 'Arquivo inválido.' }, 400);
      salvarBanco(dados);
      log(ip, `RESTORE — ${dados.notas.length} notas, ${dados.rotas.length} rotas`);
      return json(res, { ok: true });
    }

    // Escrita — só Editor
    if (perfil !== 'editor') {
      log(ip, `BLOQUEADO-SEM-PERMISSAO: ${req.method} ${url}`);
      return json(res, { erro: 'Sem permissão. Faça login como Editor.' }, 403);
    }

    if (req.method === 'POST' && url === '/api/notas') {
      const novas = await lerBody(req);
      if (!Array.isArray(novas)) return json(res, { erro: 'Esperado array' }, 400);
      if (!novas.length) return json(res, { ok: true, total: 0 });
      const uf = novas[0].uf;
      db.notas = db.notas.filter(n => n.uf !== uf);
      db.notas.push(...novas);
      salvarBanco(db);
      log(ip, `IMPORTOU ${novas.length} notas UF=${uf}`);
      return json(res, { ok: true, total: novas.length });
    }
    if (req.method === 'DELETE' && url.startsWith('/api/notas')) {
      const uf = new URL(req.url, 'http://l').searchParams.get('uf');
      if (!uf) return json(res, { erro: 'uf obrigatório' }, 400);
      db.notas = db.notas.filter(n => n.uf !== uf);
      salvarBanco(db);
      log(ip, `APAGOU UF=${uf}`);
      return json(res, { ok: true });
    }
    if (req.method === 'DELETE' && url.startsWith('/api/nota/')) {
      const uid = decodeURIComponent(url.replace('/api/nota/', ''));
      db.notas = db.notas.filter(n => n.uid !== uid);
      salvarBanco(db);
      return json(res, { ok: true });
    }
    if (req.method === 'POST' && url === '/api/rotas') {
      const rota = await lerBody(req);
      if (!rota.id) return json(res, { erro: 'id obrigatório' }, 400);
      const idx = db.rotas.findIndex(r => r.id === rota.id);
      if (idx >= 0) db.rotas[idx] = rota; else db.rotas.push(rota);
      salvarBanco(db);
      log(ip, `SALVOU rota ${rota.name || rota.id}`);
      return json(res, { ok: true });
    }
    if (req.method === 'DELETE' && url.startsWith('/api/rota/')) {
      const id = decodeURIComponent(url.replace('/api/rota/', ''));
      db.rotas = db.rotas.filter(r => r.id !== id);
      salvarBanco(db);
      return json(res, { ok: true });
    }
    if (req.method === 'POST' && url === '/api/meta') {
      const { key, val } = await lerBody(req);
      if (!key) return json(res, { erro: 'key obrigatório' }, 400);
      const idx = db.meta.findIndex(m => m.key === key);
      if (idx >= 0) db.meta[idx] = { key, val }; else db.meta.push({ key, val });
      salvarBanco(db);
      return json(res, { ok: true });
    }
    return json(res, { erro: 'Endpoint não encontrado' }, 404);
  }

  // ── ARQUIVOS ESTÁTICOS ──────────────────────────────────────────────────────
  let fp = url === '/' ? '/public/index.html' : '/public' + url;
  fp = path.join(__dirname, fp);
  if (!fs.existsSync(fp)) { res.writeHead(404, SEG); return res.end('404'); }
  const mime = MIME[path.extname(fp)] || 'application/octet-stream';
  const hdrs = { 'Content-Type': mime, ...SEG };
  if (path.extname(fp) === '.html')
    hdrs['Set-Cookie'] = `alperfil=${perfil}; SameSite=Strict; Path=/`;
  res.writeHead(200, hdrs);
  fs.createReadStream(fp).pipe(res);
});

server.listen(CONFIG.porta, () => {
  console.log(`\n✅ AL Transportes rodando na porta ${CONFIG.porta}`);
  console.log(`   Dados salvos em: ${DADOS_DIR}\n`);
});
