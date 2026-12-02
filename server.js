const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { spawn } = require('child_process');
const tools = require('./lib/tools');

const BASE_PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '127.0.0.1';
const DOWNLOAD_DIR = path.join(tools.DATA_DIR, 'downloads');
const JOB_TTL_MS = 60 * 60 * 1000; // a kész fájlok 1 óra után törlődnek

const ALLOWED_HOSTS = ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be'];
const AUDIO_FORMATS = ['mp3', 'm4a', 'opus'];
const VIDEO_QUALITIES = ['best', '2160', '1440', '1080', '720', '480', '360'];

// Indításkor töltődnek ki (lásd main()).
const env = { ytdlp: null, ffmpeg: null, jsRuntime: null };

// ---------- segédfüggvények ----------

function validateUrl(raw) {
  try {
    const u = new URL(String(raw).trim());
    if (!['http:', 'https:'].includes(u.protocol)) return null;
    if (!ALLOWED_HOSTS.includes(u.hostname.toLowerCase())) return null;
    return u.toString();
  } catch {
    return null;
  }
}

function baseArgs() {
  const args = ['--no-playlist', '--no-warnings'];
  if (env.jsRuntime) args.push('--js-runtimes', env.jsRuntime);
  if (env.ffmpeg) args.push('--ffmpeg-location', env.ffmpeg);
  return args;
}

function lastError(stderr) {
  const lines = stderr.split(/\r?\n/).filter((l) => l.startsWith('ERROR:'));
  const msg = (lines.pop() || stderr.trim().split(/\r?\n/).pop() || 'Ismeretlen hiba').replace(/^ERROR:\s*/, '');
  return msg.slice(0, 500);
}

function runYtDlp(args) {
  return new Promise((resolve, reject) => {
    if (!env.ytdlp) return reject(new Error('A yt-dlp nem érhető el.'));
    const p = spawn(env.ytdlp, args, { windowsHide: true });
    let out = '';
    let err = '';
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (err += d));
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve(out) : reject(new Error(lastError(err)))));
  });
}

// ---------- feladatok (letöltések) ----------

const jobs = new Map();

function publicJob(job) {
  const { id, status, percent, speed, eta, error, fileName, title } = job;
  return { id, status, percent, speed, eta, error, fileName, title };
}

function emit(job) {
  const data = `data: ${JSON.stringify(publicJob(job))}\n\n`;
  for (const res of job.listeners) res.write(data);
}

function buildDownloadArgs({ mode, quality, audioFormat }, outDir) {
  const args = [
    ...baseArgs(),
    '--newline',
    '--progress-template', 'download:PROG|%(progress._percent_str)s|%(progress._speed_str)s|%(progress._eta_str)s',
    '--windows-filenames',
    '--embed-metadata',
    '-P', outDir,
    '-o', '%(title).150B.%(ext)s',
  ];

  if (mode === 'audio') {
    args.push('-f', 'ba/b', '-x', '--audio-format', audioFormat, '--audio-quality', '0');
    if (audioFormat !== 'opus') args.push('--embed-thumbnail');
  } else {
    // MP4 + H.264 előnyben a széles kompatibilitásért, a felbontás felső korlátja a választott érték
    const res = quality === 'best' ? 'res' : `res:${quality}`;
    args.push('-f', 'bv*+ba/b', '-S', `${res},vcodec:h264,acodec:m4a`, '--merge-output-format', 'mp4');
  }
  return args;
}

function startJob(url, options) {
  const id = crypto.randomUUID();
  const outDir = path.join(DOWNLOAD_DIR, id);
  fs.mkdirSync(outDir, { recursive: true });

  const job = {
    id, outDir, url,
    status: 'downloading', percent: 0, speed: '', eta: '',
    error: null, filePath: null, fileName: null, title: options.title || null,
    listeners: new Set(), createdAt: Date.now(),
  };
  jobs.set(id, job);

  const p = spawn(env.ytdlp, [...buildDownloadArgs(options, outDir), url], { windowsHide: true });
  let stderr = '';
  let buf = '';

  p.stdout.on('data', (chunk) => {
    buf += chunk;
    const lines = buf.split(/\r?\n/);
    buf = lines.pop();
    for (const line of lines) {
      if (line.startsWith('PROG|')) {
        const [, pct, speed, eta] = line.split('|');
        job.percent = parseFloat(pct) || 0;
        job.speed = (speed || '').trim();
        job.eta = (eta || '').trim();
        emit(job);
      } else if (/^\[(Merger|ExtractAudio|EmbedThumbnail|Metadata|VideoConvertor|FixupM3u8)\]/.test(line)) {
        if (job.status !== 'processing') {
          job.status = 'processing';
          emit(job);
        }
      }
    }
  });
  p.stderr.on('data', (d) => (stderr += d));

  p.on('error', (err) => {
    job.status = 'error';
    job.error = `A yt-dlp nem indítható: ${err.message}`;
    emit(job);
  });

  p.on('close', (code) => {
    if (job.status === 'error') return;
    if (code !== 0) {
      job.status = 'error';
      job.error = lastError(stderr);
    } else {
      const files = fs.readdirSync(outDir).filter((f) => !/\.(part|ytdl|tmp|webp|jpg|png)$/i.test(f));
      if (!files.length) {
        job.status = 'error';
        job.error = 'A letöltés lefutott, de nem található kimeneti fájl.';
      } else {
        job.fileName = files[0];
        job.filePath = path.join(outDir, files[0]);
        job.status = 'done';
        job.percent = 100;
      }
    }
    emit(job);
    for (const res of job.listeners) res.end();
    job.listeners.clear();
  });

  job.process = p;
  return job;
}

function removeJob(job) {
  if (job.process && job.process.exitCode === null) job.process.kill();
  fs.rm(job.outDir, { recursive: true, force: true }, () => {});
  jobs.delete(job.id);
}

setInterval(() => {
  const now = Date.now();
  for (const job of jobs.values()) if (now - job.createdAt > JOB_TTL_MS) removeJob(job);
}, 5 * 60 * 1000).unref();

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
  app.use(express.json({ limit: '10kb' }));
  app.use(express.static(publicDir()));

  app.get('/api/status', (req, res) => {
    res.json({ ytdlp: Boolean(env.ytdlp), ffmpeg: Boolean(env.ffmpeg), jsRuntime: Boolean(env.jsRuntime) });
  });

  app.get('/api/info', async (req, res) => {
    const url = validateUrl(req.query.url);
    if (!url) return res.status(400).json({ error: 'Érvénytelen YouTube-link.' });
    try {
      const raw = await runYtDlp([...baseArgs(), '-J', url]);
      const info = JSON.parse(raw);
      const heights = [...new Set((info.formats || []).map((f) => f.height).filter(Boolean))].sort((a, b) => b - a);
      res.json({
        title: info.title,
        uploader: info.uploader || info.channel,
        duration: info.duration,
        thumbnail: info.thumbnail,
        heights,
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/download', (req, res) => {
    if (!env.ytdlp) return res.status(503).json({ error: 'A yt-dlp nem érhető el.' });
    const url = validateUrl(req.body.url);
    if (!url) return res.status(400).json({ error: 'Érvénytelen YouTube-link.' });

    const mode = req.body.mode === 'audio' ? 'audio' : 'video';
    const quality = VIDEO_QUALITIES.includes(String(req.body.quality)) ? String(req.body.quality) : 'best';
    const audioFormat = AUDIO_FORMATS.includes(req.body.audioFormat) ? req.body.audioFormat : 'mp3';
    const title = typeof req.body.title === 'string' ? req.body.title.slice(0, 300) : null;

    const job = startJob(url, { mode, quality, audioFormat, title });
    res.json({ id: job.id });
  });

  app.get('/api/progress/:id', (req, res) => {
    const job = jobs.get(req.params.id);
    if (!job) return res.status(404).end();
    res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    res.flushHeaders();
    res.write(`data: ${JSON.stringify(publicJob(job))}\n\n`);
    if (job.status === 'done' || job.status === 'error') return res.end();
    job.listeners.add(res);
    req.on('close', () => job.listeners.delete(res));
  });

  app.get('/api/file/:id', (req, res) => {
    const job = jobs.get(req.params.id);
    if (!job || job.status !== 'done') return res.status(404).json({ error: 'A fájl nem található.' });
    res.download(job.filePath, job.fileName);
  });

  app.delete('/api/job/:id', (req, res) => {
    const job = jobs.get(req.params.id);
    if (job) removeJob(job);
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
