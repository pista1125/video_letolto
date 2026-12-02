const express = require('express');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const tools = require('./lib/tools');
const store = require('./lib/store');
const { JobManager, lastError } = require('./lib/jobs');
const { normalizeCut } = require('./lib/cut');

const BASE_PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '127.0.0.1';
const DOWNLOAD_DIR = path.join(tools.DATA_DIR, 'downloads');
const JOB_TTL_MS = 60 * 60 * 1000; // a kész fájlok 1 óra után törlődnek
const PLAYLIST_LIMIT = 300;

const ALLOWED_HOSTS = ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be'];

// Indításkor töltődnek ki (lásd main()).
const env = { ytdlp: null, ffmpeg: null, jsRuntime: null };

// ---------- segédfüggvények ----------

function parseUrl(raw) {
  try {
    const u = new URL(String(raw).trim());
    if (!['http:', 'https:'].includes(u.protocol)) return null;
    if (!ALLOWED_HOSTS.includes(u.hostname.toLowerCase())) return null;
    return u;
  } catch {
    return null;
  }
}

// Eldönti, hogy egy link egy videó vagy lista (lejátszási lista / csatorna).
function classify(u) {
  const p = u.pathname.replace(/\/+$/, '');
  const list = u.searchParams.get('list');
  if (p === '/playlist' && list) return { kind: 'playlist', url: `https://www.youtube.com/playlist?list=${encodeURIComponent(list)}` };

  const channel = p.match(/^\/(@[^/]+|channel\/[^/]+|c\/[^/]+|user\/[^/]+)(\/(videos|shorts|streams))?$/);
  if (channel) {
    const tab = channel[3] || 'videos'; // a csatorna főoldala helyett a videók fül
    return { kind: 'playlist', url: `https://www.youtube.com/${channel[1]}/${tab}` };
  }

  // videó; ha listában van (és nem végtelen „Mix”), felajánljuk a teljes listát is
  const playlistUrl = list && !list.startsWith('RD') ? `https://www.youtube.com/playlist?list=${encodeURIComponent(list)}` : null;
  return { kind: 'video', url: u.toString(), playlistUrl };
}

function baseArgs() {
  const args = ['--no-warnings'];
  if (env.jsRuntime) args.push('--js-runtimes', env.jsRuntime);
  if (env.ffmpeg) args.push('--ffmpeg-location', env.ffmpeg);
  return args;
}

// Hibaválasz: a `code` alapján a felület a saját nyelvén jeleníti meg az üzenetet.
function fail(res, status, code, message) {
  res.status(status).json({ error: message, code });
}

function codedError(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

function runYtDlp(args) {
  return new Promise((resolve, reject) => {
    if (!env.ytdlp) return reject(codedError('NO_YTDLP', 'A yt-dlp nem érhető el.'));
    const p = spawn(env.ytdlp, args, { windowsHide: true });
    let out = '';
    let err = '';
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (err += d));
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve(out) : reject(new Error(lastError(err)))));
  });
}

async function videoInfo(target) {
  const info = JSON.parse(await runYtDlp([...baseArgs(), '--no-playlist', '-J', target.url]));
  const heights = [...new Set((info.formats || []).map((f) => f.height).filter(Boolean))].sort((a, b) => b - a);
  const subtitles = Object.keys(info.subtitles || {}).filter((l) => l !== 'live_chat');
  return {
    kind: 'video',
    title: info.title,
    uploader: info.uploader || info.channel,
    playlistUrl: target.playlistUrl,
    heights,
    subtitles,
    entries: [{
      url: info.webpage_url || target.url,
      title: info.title,
      duration: info.duration,
      thumbnail: info.thumbnail,
      uploader: info.uploader || info.channel,
    }],
  };
}

async function playlistInfo(target) {
  const info = JSON.parse(await runYtDlp([
    ...baseArgs(), '--flat-playlist', '--playlist-items', `1:${PLAYLIST_LIMIT}`, '-J', target.url,
  ]));
  const entries = (info.entries || [])
    .filter((e) => e && /^[\w-]{11}$/.test(e.id || '') && !/^\[(Private|Deleted) video\]$/i.test(e.title || ''))
    .map((e) => ({
      url: `https://www.youtube.com/watch?v=${e.id}`,
      title: e.title || e.id,
      duration: e.duration || null,
      thumbnail: `https://i.ytimg.com/vi/${e.id}/mqdefault.jpg`,
      uploader: e.uploader || e.channel || null,
    }));
  if (!entries.length) throw codedError('PLAYLIST_EMPTY', 'A listában nem található letölthető videó.');
  const total = info.playlist_count || entries.length;
  return {
    kind: 'playlist',
    title: info.title || 'Lejátszási lista',
    uploader: info.uploader || info.channel,
    total,
    truncated: total > entries.length,
    entries,
  };
}

// ---------- letöltési sor ----------

const jobs = new JobManager({
  downloadDir: DOWNLOAD_DIR,
  ytdlp: () => env.ytdlp,
  baseArgs: () => [...baseArgs(), '--no-playlist'],
  concurrency: () => store.getSettings().concurrency,
  onDone: (job) => {
    const o = job.options;
    store.addHistory({
      title: job.title,
      url: job.url,
      mode: o.mode,
      quality: o.quality,
      audioFormat: o.audioFormat,
      cut: o.cut || null,
      format: o.mode === 'audio' ? o.audioFormat.toUpperCase() : `MP4 ${o.quality === 'best' ? 'legjobb' : `${o.quality}p`}`,
      fileName: job.files[0],
      finishedAt: Date.now(),
    });
  },
});

setInterval(() => jobs.expire(JOB_TTL_MS), 5 * 60 * 1000).unref();

// ---------- statikus fájlok ----------

// Exe-ként a felület fájljai be vannak ágyazva; indításkor kibontjuk őket az adatmappába.
function publicDir() {
  if (!tools.isSea) return path.join(__dirname, 'public');
  const sea = require('node:sea');
  const dir = path.join(tools.DATA_DIR, 'public');
  fs.rmSync(dir, { recursive: true, force: true });
  const manifest = JSON.parse(sea.getAsset('manifest.json', 'utf8'));
  for (const rel of manifest) {
    const target = path.join(dir, rel);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, Buffer.from(sea.getAsset(`public/${rel}`)));
  }
  return dir;
}

// ---------- HTTP ----------

function createApp() {
  const app = express();
  app.use(express.json({ limit: '200kb' }));
  app.use(express.static(publicDir()));

  app.get('/api/status', (req, res) => {
    res.json({ ytdlp: Boolean(env.ytdlp), ffmpeg: Boolean(env.ffmpeg), jsRuntime: Boolean(env.jsRuntime) });
  });

  // beállítások
  app.get('/api/settings', (req, res) => res.json(store.getSettings()));
  app.put('/api/settings', (req, res) => {
    const s = store.updateSettings(req.body);
    jobs.pump(); // nagyobb párhuzamosság esetén azonnal induljon több
    res.json(s);
  });

  // videó / lista adatai
  app.get('/api/info', async (req, res) => {
    const u = parseUrl(req.query.url);
    if (!u) return fail(res, 400, 'INVALID_URL', 'Érvénytelen YouTube-link.');
    try {
      const target = classify(u);
      res.json(target.kind === 'playlist' ? await playlistInfo(target) : await videoInfo(target));
    } catch (err) {
      fail(res, 500, err.code || null, err.message);
    }
  });

  // letöltések indítása (egy vagy több elem)
  app.post('/api/download', (req, res) => {
    if (!env.ytdlp) return fail(res, 503, 'NO_YTDLP', 'A yt-dlp nem érhető el.');
    const items = Array.isArray(req.body.items) ? req.body.items.slice(0, PLAYLIST_LIMIT) : [];
    const valid = items
      .map((it) => ({ u: parseUrl(it && it.url), it }))
      .filter((x) => x.u)
      .map(({ u, it }) => ({
        url: u.toString(),
        title: typeof it.title === 'string' ? it.title.slice(0, 300) : null,
        index: Number.isInteger(it.index) ? it.index : null,
      }));
    if (!valid.length) return fail(res, 400, 'NO_ITEMS', 'Nincs érvényes letöltendő elem.');

    let cut;
    try {
      cut = normalizeCut(req.body.options && req.body.options.cut);
    } catch (err) {
      return fail(res, 400, err.code, err.message);
    }

    const s = store.sanitizeSettings(req.body.options, store.getSettings());
    const options = { mode: s.mode, quality: s.quality, audioFormat: s.audioFormat, subs: s.subs, template: s.template, cut };
    const ids = valid.map((it) => jobs.add(it, options).id);
    jobs.pump();
    res.json({ ids });
  });

  // élő eseményfolyam az összes letöltésről
  app.get('/api/events', (req, res) => {
    res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    res.flushHeaders();
    const send = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`);
    send('snapshot', jobs.list());
    const onJob = (job) => send('job', job);
    const onRemoved = (id) => send('removed', { id });
    jobs.on('job', onJob);
    jobs.on('removed', onRemoved);
    const ping = setInterval(() => res.write(': ping\n\n'), 25000);
    req.on('close', () => {
      clearInterval(ping);
      jobs.off('job', onJob);
      jobs.off('removed', onRemoved);
    });
  });

  app.get('/api/file/:id/:idx', (req, res) => {
    const job = jobs.get(req.params.id);
    const file = job && job.status === 'done' ? jobs.filePath(job, Number(req.params.idx)) : null;
    if (!file || !fs.existsSync(file)) return fail(res, 404, 'FILE_GONE', 'A fájl nem található (lehet, hogy már törlődött).');
    res.download(file, path.basename(file));
  });

  app.delete('/api/jobs/:id', (req, res) => {
    jobs.cancelOrRemove(req.params.id);
    res.status(204).end();
  });
  app.delete('/api/jobs', (req, res) => {
    jobs.removeFinished();
    res.status(204).end();
  });

  // yt-dlp verzió és kézi frissítés
  app.get('/api/ytdlp', async (req, res) => {
    try {
      res.json({ version: (await runYtDlp(['--version'])).trim() });
    } catch (err) {
      fail(res, 500, err.code || null, err.message);
    }
  });

  let updating = null;
  app.post('/api/ytdlp/update', async (req, res) => {
    try {
      updating = updating || runYtDlp(['-U']).finally(() => { updating = null; });
      const out = await updating;
      const message = out.trim().split(/\r?\n/).pop() || '';
      res.json({ version: (await runYtDlp(['--version'])).trim(), message });
    } catch (err) {
      fail(res, 500, err.code || null, err.message);
    }
  });

  // előzmények
  app.get('/api/history', (req, res) => res.json(store.getHistory()));
  app.delete('/api/history', (req, res) => {
    store.clearHistory();
    res.status(204).end();
  });

  return app;
}

// ---------- indítás ----------

function listen(app, port, attempts = 10) {
  return new Promise((resolve, reject) => {
    const server = app.listen(port, HOST, () => resolve(port));
    server.on('error', (err) => {
      if (err.code === 'EADDRINUSE' && attempts > 1) resolve(listen(app, port + 1, attempts - 1));
      else reject(err);
    });
  });
}

function openBrowser(url) {
  if (process.env.NO_OPEN) return;
  const [cmd, args] = tools.isWin
    ? ['cmd', ['/c', 'start', '', url]]
    : [process.platform === 'darwin' ? 'open' : 'xdg-open', [url]];
  spawn(cmd, args, { stdio: 'ignore', detached: true, windowsHide: true }).unref();
}

async function main() {
  console.log('Videó letöltő indul…');
  console.log(`Adatmappa: ${tools.DATA_DIR}`);

  fs.rmSync(DOWNLOAD_DIR, { recursive: true, force: true });
  fs.mkdirSync(DOWNLOAD_DIR, { recursive: true });

  try {
    env.ytdlp = await tools.ensureYtDlp();
    tools.maybeUpdateYtDlp(env.ytdlp);
  } catch (err) {
    console.error(`\n⚠  A yt-dlp letöltése nem sikerült: ${err.message}`);
  }

  try {
    env.jsRuntime = await tools.ensureJsRuntime();
  } catch (err) {
    console.error(`\n⚠  JS-futtató nem érhető el (${err.message}); egyes YouTube-videók hibát adhatnak.`);
  }

  env.ffmpeg = tools.ffmpegPath();
  if (!env.ffmpeg) console.warn('\n⚠  FFmpeg nem található: a hang kinyerése és a sávok összefűzése nem fog működni.');

  const port = await listen(createApp(), BASE_PORT);
  const url = `http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${port}`;
  console.log(`\nFut: ${url}`);
  console.log('Az ablak bezárásával az alkalmazás leáll.\n');
  openBrowser(url);
}

main().catch((err) => {
  console.error('Indítási hiba:', err);
  if (tools.isSea) setTimeout(() => process.exit(1), 15000); // hogy legyen idő elolvasni
  else process.exit(1);
});
