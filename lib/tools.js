// Külső eszközök (yt-dlp, FFmpeg, JS-futtató) megkeresése és letöltése.
const fs = require('fs');
const path = require('path');
const https = require('https');
const { spawn, execFileSync } = require('child_process');

const isWin = process.platform === 'win32';
const exe = (name) => (isWin ? `${name}.exe` : name);

let isSea = false;
try {
  isSea = require('node:sea').isSea();
} catch {
  /* régebbi Node: nincs SEA */
}

// Exe-ként futtatva a felhasználói adatmappát használjuk, fejlesztéskor a projektmappát.
const DATA_DIR = isSea
  ? path.join(process.env.LOCALAPPDATA || path.join(require('os').homedir(), '.local', 'share'), 'VideoLetolto')
  : path.join(__dirname, '..');
const BIN_DIR = path.join(DATA_DIR, 'bin');
const EXE_DIR = path.dirname(process.execPath);

// A PATH-ot közvetlenül nézzük át: a Windows `where` parancsa a konzol kódlapján ír,
// ami elrontja az ékezetes útvonalakat (pl. C:\Users\István).
function findOnPath(name) {
  const dirs = (process.env.PATH || process.env.Path || '').split(path.delimiter).filter(Boolean);
  for (const dir of dirs) {
    const candidate = path.join(dir.replace(/^"|"$/g, ''), name);
    try {
      if (fs.statSync(candidate).isFile()) return candidate;
    } catch { /* nincs itt */ }
  }
  return null;
}

function firstExisting(...candidates) {
  return candidates.find((p) => p && fs.existsSync(p)) || null;
}

function download(url, to, onProgress, redirects = 0) {
  return new Promise((resolve, reject) => {
    https.get(url, { headers: { 'User-Agent': 'video-letolto' } }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
        res.resume();
        if (redirects > 5) return reject(new Error('Túl sok átirányítás'));
        return resolve(download(res.headers.location, to, onProgress, redirects + 1));
      }
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error(`HTTP ${res.statusCode} (${url})`));
      }
      const total = Number(res.headers['content-length']) || 0;
      let done = 0;
      const tmp = `${to}.part`;
      const out = fs.createWriteStream(tmp);
      res.on('data', (c) => {
        done += c.length;
        if (total && onProgress) onProgress(done / total);
      });
      res.pipe(out);
      out.on('finish', () => out.close(() => {
        fs.renameSync(tmp, to);
        resolve(to);
      }));
      out.on('error', reject);
    }).on('error', reject);
  });
}

function progressPrinter(label) {
  let last = -1;
  return (f) => {
    const pct = Math.floor(f * 100);
    if (pct !== last) {
      last = pct;
      process.stdout.write(`\r  ${label}: ${pct}%`);
      if (pct === 100) process.stdout.write('\n');
    }
  };
}

// ---------- yt-dlp ----------

function ytDlpPath() {
  return firstExisting(path.join(BIN_DIR, exe('yt-dlp')), path.join(EXE_DIR, exe('yt-dlp')));
}

async function installYtDlp() {
  const asset = isWin ? 'yt-dlp.exe' : process.platform === 'darwin' ? 'yt-dlp_macos' : 'yt-dlp';
  const target = path.join(BIN_DIR, exe('yt-dlp'));
  fs.mkdirSync(BIN_DIR, { recursive: true });
  console.log('yt-dlp letöltése…');
  await download(`https://github.com/yt-dlp/yt-dlp/releases/latest/download/${asset}`, target, progressPrinter('yt-dlp'));
  if (!isWin) fs.chmodSync(target, 0o755);
  return target;
}

async function ensureYtDlp() {
  return ytDlpPath() || installYtDlp();
}

// Hetente egyszer a háttérben frissíti a yt-dlp-t (a YouTube gyakran változik).
function maybeUpdateYtDlp(p, maxAgeDays = 7) {
  try {
    const age = Date.now() - fs.statSync(p).mtimeMs;
    if (age < maxAgeDays * 86400000) return;
  } catch {
    return;
  }
  console.log('yt-dlp frissítése a háttérben…');
  const proc = spawn(p, ['-U'], { windowsHide: true, stdio: 'ignore' });
  proc.on('close', () => {
    try {
      const now = new Date();
      fs.utimesSync(p, now, now);
    } catch { /* nem kritikus */ }
  });
}

// ---------- FFmpeg ----------

function ffmpegPath() {
  return firstExisting(path.join(BIN_DIR, exe('ffmpeg')), path.join(EXE_DIR, exe('ffmpeg'))) || findOnPath(exe('ffmpeg'));
}

// ---------- JavaScript-futtató a YouTube-hoz ----------
// A yt-dlp-nek a YouTube kinyeréséhez JS-futtató kell (Node vagy Deno).
// Exe-ként futva a process.execPath maga az alkalmazás, ezért ott külső Node/Deno kell.

async function ensureJsRuntime() {
  if (!isSea) return `node:${process.execPath}`;

  const node = findOnPath(exe('node'));
  if (node) return `node:${node}`;

  const localDeno = firstExisting(path.join(BIN_DIR, exe('deno')), path.join(EXE_DIR, exe('deno'))) || findOnPath(exe('deno'));
  if (localDeno) return `deno:${localDeno}`;

  if (!isWin) return null;
  fs.mkdirSync(BIN_DIR, { recursive: true });
  const zip = path.join(BIN_DIR, 'deno.zip');
  console.log('Deno (JS-futtató) letöltése…');
  await download('https://github.com/denoland/deno/releases/latest/download/deno-x86_64-pc-windows-msvc.zip', zip, progressPrinter('deno'));
  execFileSync('tar', ['-xf', zip, '-C', BIN_DIR], { windowsHide: true });
  fs.rmSync(zip, { force: true });
  return `deno:${path.join(BIN_DIR, 'deno.exe')}`;
}

module.exports = {
  isSea,
  isWin,
  DATA_DIR,
  BIN_DIR,
  ytDlpPath,
  installYtDlp,
  ensureYtDlp,
  maybeUpdateYtDlp,
  ffmpegPath,
  ensureJsRuntime,
};
