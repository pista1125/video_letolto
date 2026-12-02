// Letöltési sor: feladatok létrehozása, ütemezése (párhuzamossági korláttal), megszakítása.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn, execFile } = require('child_process');
const { EventEmitter } = require('events');
const { toOutputTemplate } = require('./filename');

const MEDIA_EXT = /\.(mp4|mkv|webm|mp3|m4a|opus|ogg)$/i;
const SUB_EXT = /\.(srt|vtt|ass)$/i;
const PROGRESS_THROTTLE_MS = 250;

function lastError(stderr) {
  const lines = stderr.split(/\r?\n/).filter((l) => l.startsWith('ERROR:'));
  const msg = (lines.pop() || stderr.trim().split(/\r?\n/).pop() || 'Ismeretlen hiba').replace(/^ERROR:\s*/, '');
  return msg.slice(0, 500);
}

class JobManager extends EventEmitter {
  /**
   * @param {object} cfg
   * @param {string} cfg.downloadDir   ideiglenes letöltési mappa
   * @param {() => string} cfg.ytdlp    yt-dlp útvonala
   * @param {() => string[]} cfg.baseArgs  minden híváshoz közös argumentumok
   * @param {() => number} cfg.concurrency párhuzamos letöltések száma
   * @param {(job) => void} [cfg.onDone]
   */
  constructor(cfg) {
    super();
    this.cfg = cfg;
    this.jobs = new Map(); // beszúrási sorrend = sor sorrendje
  }

  static publicJob(job) {
    const { id, url, title, index, status, percent, speed, eta, error, errorCode, warning, files, createdAt } = job;
    return {
      id, url, title, index, status, percent, speed, eta, error, errorCode, warning, files, createdAt,
      mode: job.options.mode,
      cut: job.options.cut || null,
    };
  }

  list() {
    return [...this.jobs.values()].map(JobManager.publicJob);
  }

  get(id) {
    return this.jobs.get(id);
  }

  add({ url, title, index }, options) {
    const job = {
      id: crypto.randomUUID(),
      url,
      title: title || url,
      index: index || null,
      options,
      status: 'queued',
      percent: 0, speed: '', eta: '',
      error: null, errorCode: null, warning: null,
      files: [],
      outDir: null, process: null,
      createdAt: Date.now(),
      lastEmit: 0,
    };
    this.jobs.set(job.id, job);
    this.emitJob(job, true);
    return job;
  }

  pump() {
    const running = [...this.jobs.values()].filter((j) => j.status === 'downloading' || j.status === 'processing').length;
    let free = this.cfg.concurrency() - running;
    for (const job of this.jobs.values()) {
      if (free <= 0) break;
      if (job.status === 'queued') {
        this.start(job);
        free--;
      }
    }
  }

  emitJob(job, force = false) {
    const now = Date.now();
    if (!job.finishedAt && ['done', 'error', 'canceled'].includes(job.status)) job.finishedAt = now;
    if (!force && now - job.lastEmit < PROGRESS_THROTTLE_MS) return;
    job.lastEmit = now;
    this.emit('job', JobManager.publicJob(job));
  }

  buildArgs(job) {
    const { mode, quality, audioFormat, subs, template } = job.options;
    const args = [
      ...this.cfg.baseArgs(),
      '--newline',
      '--progress-template', 'download:PROG|%(progress._percent_str)s|%(progress._speed_str)s|%(progress._eta_str)s',
      '--windows-filenames',
      '--embed-metadata',
      '-P', job.outDir,
      '-o', toOutputTemplate(template, job.index),
    ];

    if (mode === 'audio') {
      args.push('-f', 'ba/b', '-x', '--audio-format', audioFormat, '--audio-quality', '0');
      if (audioFormat !== 'opus') args.push('--embed-thumbnail');
    } else {
      // MP4 + H.264 előnyben a széles kompatibilitásért; a felbontás felső korlátja a választott érték
      const res = quality === 'best' ? 'res' : `res:${quality}`;
      args.push('-f', 'bv*+ba/b', '-S', `${res},vcodec:h264,acodec:m4a`, '--merge-output-format', 'mp4');
    }

    const { cut } = job.options;
    if (cut) {
      // csak a megadott szakasz letöltése; a vágási pontokon újrakódol, hogy pontos legyen
      args.push('--download-sections', `*${cut.start}-${cut.end == null ? 'inf' : cut.end}`, '--force-keyframes-at-cuts');
    }

    if (subs && subs.enabled) {
      // -i: egy hiányzó/elérhetetlen felirat ne buktassa el a teljes letöltést
      // Beágyazásnál a --write-subs elhagyandó, különben a yt-dlp külön fájlként is megtartja a feliratot.
      const embed = subs.embed && mode === 'video';
      args.push('-i', embed ? '--embed-subs' : '--write-subs', '--sub-langs', subs.langs, '--convert-subs', 'srt');
      if (subs.auto) args.push('--write-auto-subs');
    }
    return args;
  }

  start(job) {
    job.status = 'downloading';
    job.outDir = path.join(this.cfg.downloadDir, job.id);
    fs.mkdirSync(job.outDir, { recursive: true });
    this.emitJob(job, true);

    const p = spawn(this.cfg.ytdlp(), [...this.buildArgs(job), job.url], { windowsHide: true });
    job.process = p;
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
          this.emitJob(job);
        } else if (/^\[(Merger|ExtractAudio|EmbedThumbnail|EmbedSubtitle|Metadata|VideoConvertor|FixupM3u8)\]/.test(line)) {
          if (job.status !== 'processing') {
            job.status = 'processing';
            this.emitJob(job, true);
          }
        }
      }
    });
    p.stderr.on('data', (d) => (stderr += d));

    p.on('error', (err) => {
      job.status = 'error';
      job.error = `A yt-dlp nem indítható: ${err.message}`;
      job.errorCode = 'YTDLP_START';
      job.process = null;
      this.emitJob(job, true);
      this.pump();
    });

    p.on('close', (code) => {
      job.process = null;
      if (job.status === 'canceled' || job.status === 'error') return this.pump();
      this.finish(job, code, stderr);
      this.pump();
    });
  }

  finish(job, code, stderr) {
    let files = [];
    try {
      files = fs.readdirSync(job.outDir).filter((f) => MEDIA_EXT.test(f) || SUB_EXT.test(f));
    } catch { /* a mappa eltűnt */ }
    // a médiafájl legyen elöl, utána a feliratok
    files.sort((a, b) => Number(SUB_EXT.test(a)) - Number(SUB_EXT.test(b)) || a.localeCompare(b));
    const hasMedia = files.some((f) => MEDIA_EXT.test(f));

    if (!hasMedia) {
      job.status = 'error';
      if (code !== 0) {
        job.error = lastError(stderr);
      } else {
        job.error = 'A letöltés lefutott, de nem található kimeneti fájl.';
        job.errorCode = 'NO_OUTPUT';
      }
    } else {
      job.status = 'done';
      job.percent = 100;
      job.files = files;
      if (code !== 0) job.warning = lastError(stderr); // pl. felirat nem volt elérhető
      if (this.cfg.onDone) this.cfg.onDone(job);
    }
    this.emitJob(job, true);
  }

  filePath(job, idx) {
    const name = job.files[idx];
    return name ? path.join(job.outDir, name) : null;
  }

  kill(job) {
    const p = job.process;
    if (!p || p.exitCode !== null) return;
    if (process.platform === 'win32') {
      // a yt-dlp által indított ffmpeg is álljon le
      execFile('taskkill', ['/pid', String(p.pid), '/T', '/F'], { windowsHide: true }, () => {});
    } else {
      p.kill('SIGTERM');
    }
  }

  // Futó/várakozó feladatnál megszakít, befejezettnél eltávolít.
  cancelOrRemove(id) {
    const job = this.jobs.get(id);
    if (!job) return;
    if (job.status === 'queued' || job.status === 'downloading' || job.status === 'processing') {
      job.status = 'canceled';
      this.kill(job);
      this.emitJob(job, true);
      this.cleanupLater(job);
      this.pump();
    } else {
      this.remove(job);
    }
  }

  cleanupLater(job) {
    // Windows-on a fájlok csak a folyamat leállása után törölhetők
    setTimeout(() => job.outDir && fs.rm(job.outDir, { recursive: true, force: true }, () => {}), 3000);
  }

  remove(job) {
    this.kill(job);
    if (job.outDir) fs.rm(job.outDir, { recursive: true, force: true }, () => {});
    this.jobs.delete(job.id);
    this.emit('removed', job.id);
  }

  removeFinished() {
    for (const job of [...this.jobs.values()]) {
      if (['done', 'error', 'canceled'].includes(job.status)) this.remove(job);
    }
  }

  expire(ttlMs) {
    const now = Date.now();
    for (const job of [...this.jobs.values()]) {
      if (job.finishedAt && now - job.finishedAt > ttlMs) this.remove(job);
    }
  }
}

module.exports = { JobManager, lastError };
