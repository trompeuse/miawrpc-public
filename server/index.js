'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { WebSocketServer, WebSocket } = require('ws');
const { DiscordIPC } = require('./ipc');
const { Artwork } = require('./artwork');
const Core = require('./public/core');

const HOST = '127.0.0.1';

function selectMedia(items, config, now = Date.now()) {
  const list = items.filter(m =>
    m && (m.playing || config.keepPaused ||
      now - m.pausedAt < config.pauseMinutes * 60000)
  );

  const score = m => config.priority === 'recent' ? 0 :
    Number(config.priority === 'music'
      ? m.mediaType === 'music'
      : m.mediaType !== 'music');

  return list.sort((a, b) =>
    Number(b.playing) - Number(a.playing) ||
    score(b) - score(a) ||
    b.activeAt - a.activeAt
  )[0] || null;
}

function sanitizeMedia(m) {
  if (!m || !Core.kinds.includes(m.mediaType)) return null;

  let url;

  try {
    url = new URL(m.url);
    if (url.origin !== 'https://miaw.tv') return null;
    url.search = '';
    url.hash = '';
  } catch {
    return null;
  }

  const title = Core.clean(m.title, 240);
  if (!title) return null;

  const num = n => Number.isFinite(n)
    ? Math.max(0, Math.min(604800, n)) : 0;

  return {
    title,
    artist: Core.clean(m.artist, 180),
    album: Core.clean(m.album, 180),
    year: Core.clean(m.year, 8),
    season: Core.clean(m.season, 20),
    episode: Core.clean(m.episode, 20),
    mediaType: m.mediaType,
    url: url.href,
    artwork: Core.https(m.artwork),
    playing: m.playing === true,
    duration: num(m.duration),
    currentTime: num(m.currentTime),
    at: Date.now()
  };
}

function createServer(options = {}) {
  const port = options.port ?? 8766;
  const wsPort = options.wsPort ?? 8765;
  const dir = options.dir || path.join(
    process.env.LOCALAPPDATA || os.homedir(), 'MiawRPC'
  );

  fs.mkdirSync(dir, { recursive: true });

  const file = path.join(dir, 'settings.json');
  const secretFile = path.join(dir, 'shutdown.token');
  const secret = crypto.randomBytes(32).toString('hex');

  let config = Core.defaults();
  let presets = Object.create(null);

  if (fs.existsSync(file)) {
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    config = Core.normalize(saved.config);
    presets = Object.assign(Object.create(null), saved.presets || {});
  }

  const rpc = options.rpc || new DiscordIPC();
  const artwork = options.artwork || new Artwork();

  let current = null;
  let test = null;
  let cleared = '';
  let revision = 0;
  let resolving = '';
  let resolved = '';
  let shuttingDown = false;

  const sources = new Map();
  const ui = new WebSocketServer({ noServer: true, maxPayload: 4096 });
  const ext = new WebSocketServer({ noServer: true, maxPayload: 262144 });

  const startup = path.join(
    process.env.APPDATA || dir,
    'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup',
    'MiawRPC.vbs'
  );

  function save() {
    const temp = file + '.tmp';
    fs.writeFileSync(temp, JSON.stringify({ config, presets }, null, 2));
    fs.renameSync(temp, file);
  }

  function setStartup(enabled) {
    if (process.platform !== 'win32') throw new Error('Windows requis');

    if (!enabled) {
      fs.rmSync(startup, { force: true });
      return;
    }

    const launcher = path.resolve(__dirname, '..', 'silent-launch.vbs');
    fs.mkdirSync(path.dirname(startup), { recursive: true });

    const script =
      'Set sh = CreateObject("WScript.Shell")\r\n' +
      'sh.Run "wscript.exe """ & "' +
      launcher.replace(/"/g, '""') +
      '" & """", 0, False\r\n';

    fs.writeFileSync(startup, '\ufeff' + script, 'utf16le');
  }

  function snapshot() {
    let count = 0;

    for (const source of sources.values()) count += source.count;

    return {
      discord: rpc.ready,
      error: rpc.message,
      extension: sources.size > 0,
      tabs: count,
      enabled: config.enabled,
      startup: fs.existsSync(startup),
      media: current,
      testUntil: test?.until || 0,
      cleared: Boolean(cleared),
      presets: Object.keys(presets)
    };
  }

  function broadcast() {
    const text = JSON.stringify(snapshot());

    for (const client of ui.clients) {
      if (client.readyState === WebSocket.OPEN &&
          client.bufferedAmount < 100000) {
        client.send(text);
      }
    }
  }

  function update(force = false) {
    if (shuttingDown) return;

    const now = Date.now();
    if (test && now >= test.until) test = null;

    const candidates = [...sources.values()].flatMap(s => [...s.media.values()]);
    const selected = test?.media || selectMedia(candidates, config, now);

    if (!selected) {
      current = null;
      resolving = '';
      resolved = '';
      cleared = '';
      rpc.set(null);
      broadcast();
      return;
    }

    const id = Core.identity(selected);
    if (cleared && cleared !== id) cleared = '';

    const media = { ...selected };

    if (media.playing) {
      media.currentTime += Math.max(0, now - media.at) / 1000;
      if (media.duration) media.currentTime = Math.min(media.duration, media.currentTime);
    }

    media.at = now;
    const key = id + ':' + config.lookup;

    if (resolving !== key) {
      resolving = key;
      resolved = '';

      artwork.resolve(media, config.lookup).then(url => {
        if (resolving !== key || shuttingDown) return;
        resolved = url;
        update();
      }).catch(() => {
        if (resolving !== key) return;
        resolved = Core.LOGO;
        update();
      });
    }

    media.artwork = resolved || Core.LOGO;
    current = media;

    if (!config.enabled || cleared === id) {
      rpc.set(null);
    } else {
      const payload = Core.activity(media, config, now);

      rpc.set(payload, JSON.stringify([
        id, media.playing, revision, media.artwork
      ]), force);
    }

    broadcast();
  }

  rpc.on('status', broadcast);

  ext.on('connection', socket => {
    const source = {
      count: 0,
      media: new Map(),
      lastPing: Date.now()
    };

    sources.set(socket, source);
    socket.on('error', () => {});
    socket.on('pong', () => { source.lastPing = Date.now(); });

    socket.on('message', raw => {
      try {
        const body = JSON.parse(raw.toString());

        if (body.type === 'ping') {
          source.lastPing = Date.now();
          return;
        }

        if (body.type !== 'snapshot' || !Array.isArray(body.items)) return;

        const next = new Map();
        const now = Date.now();

        for (const item of body.items.slice(0, 100)) {
          const media = sanitizeMedia(item.media);
          if (!media) continue;

          const key = String(item.id).slice(0, 80);
          const previous = source.media.get(key);

          const changed = !previous ||
            Core.identity(media) !== Core.identity(previous);

          media.activeAt = changed || (media.playing && !previous?.playing)
            ? now : previous.activeAt;

          media.pausedAt = media.playing ? 0 :
            changed || previous?.playing ? now : previous.pausedAt;

          next.set(key, media);
        }

        source.count = Math.max(0, Math.min(1000, Number(body.tabs) || 0));
        source.media = next;
        source.lastPing = now;
        update();
      } catch {}
    });

    socket.once('close', () => {
      sources.delete(socket);
      update();
    });

    broadcast();
  });

  ui.on('connection', socket => {
    socket.on('error', () => {});
    socket.send(JSON.stringify(snapshot()));
  });

  function json(res, status, value) {
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff'
    });

    res.end(JSON.stringify(value));
  }

  async function bodyOf(req) {
    let data = '';
    req.setEncoding('utf8');

    for await (const chunk of req) {
      data += chunk;
      if (data.length > 131072) throw new Error('Données trop volumineuses');
    }

    return JSON.parse(data || '{}');
  }

  function hostOk(req, server) {
    return req.headers.host === HOST + ':' + server.address()?.port;
  }

  const server = http.createServer(async (req, res) => {
    try {
      if (!hostOk(req, server)) return json(res, 403, { error: 'Hôte refusé' });

      const route = req.url;
      const origin = 'http://' + req.headers.host;

      if (req.method === 'GET') {
        if (route === '/api/health') {
          return json(res, 200, { app: 'MiawRPC', version: 1 });
        }

        if (route === '/api/config') {
          return json(res, 200, {
            config,
            presets,
            status: snapshot()
          });
        }

        const files = {
          '/': ['index.html', 'text/html'],
          '/app.js': ['app.js', 'text/javascript'],
          '/core.js': ['core.js', 'text/javascript'],
          '/style.css': ['style.css', 'text/css']
        };

        if (!Object.hasOwn(files, route)) {
          return json(res, 404, { error: 'Introuvable' });
        }

        const [name, type] = files[route];
        const content = fs.readFileSync(path.join(__dirname, 'public', name));

        res.writeHead(200, {
          'Content-Type': type + '; charset=utf-8',
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
          'X-Frame-Options': 'DENY',
          'Referrer-Policy': 'no-referrer',
          'Content-Security-Policy':
            "default-src 'self'; img-src https: data:; " +
            "connect-src 'self' ws://127.0.0.1:*; " +
            "style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; " +
            "base-uri 'none'; object-src 'none'"
        });

        return res.end(content);
      }

      if (req.method !== 'POST') return json(res, 405, { error: 'Méthode refusée' });

      const shutdown = route === '/api/shutdown';

      if (shutdown) {
        if (req.headers['x-miaw-token'] !== secret) {
          return json(res, 403, { error: 'Jeton invalide' });
        }

        json(res, 200, { ok: true });
        setTimeout(() => close(), 100);
        return;
      }

      if (req.headers.origin !== origin ||
          req.headers['x-miawrpc'] !== '1' ||
          !req.headers['content-type']?.startsWith('application/json')) {
        return json(res, 403, { error: 'Requête refusée' });
      }

      const body = await bodyOf(req);

      switch (route) {
        case '/api/config': {
          const old = config.clientId;
          config = Core.normalize(body);
          save();
          revision++;
          cleared = '';
          if (old !== config.clientId) rpc.connect(config.clientId);
          break;
        }

        case '/api/reconnect':
          rpc.connect(config.clientId);
          break;

        case '/api/toggle':
          config.enabled = !config.enabled;
          cleared = '';
          save();
          break;

        case '/api/clear': {
          test = null;
          const candidates = [...sources.values()].flatMap(s => [...s.media.values()]);
          cleared = Core.identity(selectMedia(candidates, config));
          rpc.set(null, '', true);
          break;
        }

        case '/api/resume':
          cleared = '';
          break;

        case '/api/startup':
          setStartup(body.enabled === true);
          break;

        case '/api/test':
          if (!config.clientId) throw new Error('Enregistre ton Application ID.');
          if (!config.enabled) throw new Error('Active le RPC avant le test.');

          test = {
            media: Core.sample(Core.kinds.includes(body.kind) ? body.kind : 'music'),
            until: Date.now() + 60000
          };

          cleared = '';
          break;

        case '/api/stop-test':
          test = null;
          break;

        case '/api/preset': {
          const name = Core.clean(body.name, 60);

          if (!name) throw new Error('Nom de profil vide');

          if (body.remove) delete presets[name];
          else {
            if (Object.keys(presets).length >= 50 && !presets[name]) {
              throw new Error('Maximum 50 profils');
            }

            presets[name] = Core.normalize(body.config);
          }

          save();
          break;
        }

        default:
          return json(res, 404, { error: 'Route inconnue' });
      }

      update(true);
      json(res, 200, { ok: true, config, presets, status: snapshot() });
    } catch (error) {
      if (!res.headersSent) json(res, 400, { error: error.message });
      else res.end();
    }
  });

  const bridge = http.createServer((_req, res) => {
    res.writeHead(404);
    res.end();
  });

  server.on('upgrade', (req, socket, head) => {
    if (!hostOk(req, server) || req.url !== '/live' ||
        req.headers.origin !== 'http://' + req.headers.host) {
      return socket.destroy();
    }

    ui.handleUpgrade(req, socket, head, client => {
      ui.emit('connection', client, req);
    });
  });

  bridge.on('upgrade', (req, socket, head) => {
    if (!hostOk(req, bridge) || req.url !== '/' ||
        !/^chrome-extension:\/\/[a-p]{32}$/.test(req.headers.origin || '')) {
      return socket.destroy();
    }

    ext.handleUpgrade(req, socket, head, client => {
      ext.emit('connection', client, req);
    });
  });

  let timer;
  let heartbeat;

  function listen(target, port) {
    return new Promise((resolve, reject) => {
      target.once('error', reject);
      target.listen(port, HOST, () => {
        target.removeListener('error', reject);
        resolve();
      });
    });
  }

  async function start() {
    try {
      await listen(server, port);
      await listen(bridge, wsPort);

      fs.writeFileSync(secretFile, secret, { mode: 0o600 });
      rpc.connect(config.clientId);

      timer = setInterval(() => update(), 1000);

      heartbeat = setInterval(() => {
        for (const [socket, source] of sources) {
          if (Date.now() - source.lastPing > 50000) socket.terminate();
          else socket.ping();
        }
      }, 15000);

      return {
        http: server.address().port,
        ws: bridge.address().port
      };
    } catch (error) {
      await close();
      throw error;
    }
  }

  async function close() {
    if (shuttingDown) return;
    shuttingDown = true;
    clearInterval(timer);
    clearInterval(heartbeat);

    rpc.disconnect();

    for (const socket of [...ui.clients, ...ext.clients]) socket.terminate();

    ui.close();
    ext.close();

    try {
      if (fs.readFileSync(secretFile, 'utf8') === secret) {
        fs.rmSync(secretFile, { force: true });
      }
    } catch {}

    await Promise.all([server, bridge].map(target =>
      new Promise(resolve => {
        if (!target.listening) return resolve();
        target.close(resolve);
        target.closeAllConnections();
      })
    ));
  }

  return { start, close, snapshot };
}

module.exports = { createServer, selectMedia, sanitizeMedia };

if (require.main === module) {
  const app = createServer();

  app.start().then(() => {
    console.log('MiawRPC : http://127.0.0.1:8766');
  }).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });

  process.once('SIGINT', () => app.close());
  process.once('SIGTERM', () => app.close());
}