'use strict';

const $ = (sel) => document.querySelector(sel);
const t = (key, vars) => I18N.t(key, vars);
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  for (const c of children) if (c != null) node.append(c);
  return node;
};

const QUALITY_STEPS = [2160, 1440, 1080, 720, 480, 360];
const ACTIVE = ['queued', 'downloading', 'processing'];
const YT_URL_RE = /https?:\/\/(?:www\.|m\.|music\.)?(?:youtube\.com|youtu\.be)\/[^\s"'<>]+/i;

const state = {
  settings: null,
  selection: null, // { kind, title, entries[], heights[], subtitles[], playlistUrl, total, truncated }
  jobs: new Map(),
  mine: new Set(), // ebben a böngészőben indított letöltések (automatikus mentéshez)
  saved: new Set(),
  lastClip: null,
};

// ---------- segédfüggvények ----------

async function api(path, opts = {}) {
  const res = await fetch(path, {
    ...opts,
    headers: opts.body ? { 'Content-Type': 'application/json' } : undefined,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data.code && I18N.has(`err.${data.code}`) ? t(`err.${data.code}`) : data.error || t('err.http', { status: res.status });
    throw new Error(msg);
  }
  return data;
}

function showError(msg) {
  $('#error').textContent = msg || '';
  $('#error').hidden = !msg;
}

function formatDuration(sec) {
  if (sec == null || Number.isNaN(sec)) return '';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  const mmss = `${String(m).padStart(h ? 2 : 1, '0')}:${String(s).padStart(2, '0')}`;
  return h ? `${h}:${mmss}` : mmss;
}

function formatDate(ts) {
  return new Date(ts).toLocaleString(I18N.locale(), { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
}

// "90", "1:30", "1:02:03.5" → másodperc; üres → null; hibás → NaN (a szerverrel azonos szabályok)
function parseTime(str) {
  const s = String(str ?? '').trim();
  if (!s) return null;
  if (!/^\d+(:\d{1,2}){0,2}(\.\d+)?$/.test(s)) return NaN;
  const parts = s.split(':').map(Number);
  if (parts.slice(1).some((p) => p >= 60)) return NaN;
  return parts.reduce((acc, p) => acc * 60 + p, 0);
}

function cutLabel(cut) {
  if (!cut) return '';
  return t('cut.badge', { from: formatDuration(cut.start || 0), to: cut.end == null ? '∞' : formatDuration(cut.end) });
}

function debounce(fn, ms) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), ms);
  };
}

// ---------- beállítások ----------

const persistSettings = debounce(async () => {
  try {
    state.settings = await api('/api/settings', { method: 'PUT', body: state.settings });
  } catch { /* a következő módosításnál újra próbálja */ }
}, 400);

function setSetting(patch) {
  state.settings = { ...state.settings, ...patch, subs: { ...state.settings.subs, ...(patch.subs || {}) } };
  persistSettings();
}

function applyTheme(theme) {
  const root = document.documentElement;
  if (theme === 'light' || theme === 'dark') root.dataset.theme = theme;
  else delete root.dataset.theme;
  try { localStorage.setItem('theme', theme); } catch { /* nem kritikus */ }
}

function applyLanguage() {
  I18N.lang = state.settings.lang;
  I18N.apply();
  renderTokenChips();
  updateTemplatePreview();
  fillQualities(state.selection ? state.selection.heights : []);
  if (state.selection) renderSelection(true);
  $('#fetchBtn').textContent = t('url.load');
  for (const job of state.jobs.values()) renderJob(job);
  renderJobsSummary();
  loadHistory();
}

function applySettingsToUi() {
  const s = state.settings;
  $('#setLang').value = s.lang;
  $('#setTheme').value = s.theme;
  $('#setConcurrency').value = String(s.concurrency);
  $('#setAutoSave').checked = s.autoSave;
  $('#setClipboard').checked = s.watchClipboard;
  $('#setTemplate').value = s.template;
  document.querySelector(`input[name=mode][value=${s.mode}]`).checked = true;
  $('#audioFormat').value = s.audioFormat;
  $('#subsEnabled').checked = s.subs.enabled;
  $('#subsLangs').value = s.subs.langs;
  $('#subsAuto').checked = s.subs.auto;
  $('#subsEmbed').checked = s.subs.embed;
  applyTheme(s.theme);
  updateModeUi();
}

function currentMode() {
  return document.querySelector('input[name=mode]:checked').value;
}

function updateModeUi() {
  const audio = currentMode() === 'audio';
  $('#qualityField').hidden = audio;
  $('#audioField').hidden = !audio;
  $('#subsEmbedField').hidden = audio;
  $('#subsOptions').hidden = !$('#subsEnabled').checked;
  $('#cutOptions').hidden = !$('#cutEnabled').checked;
}

function renderTokenChips() {
  const box = $('#tokenChips');
  box.innerHTML = '';
  for (const token of I18N.tokens()) {
    const b = el('button', { type: 'button', textContent: token });
    b.dataset.token = token;
    box.append(b);
  }
}

function updateTemplatePreview() {
  const [tTitle, tUploader, tDate, tIndex, tId] = I18N.tokens();
  const sample = {
    [tTitle]: t('sample.title'), [tUploader]: t('sample.uploader'), [tDate]: '2026-12-02', [tIndex]: '001', [tId]: 'dQw4w9WgXcQ',
    // a másik nyelv tokenjei is működnek
    '{cím}': t('sample.title'), '{feltöltő}': t('sample.uploader'), '{dátum}': '2026-12-02', '{sorszám}': '001', '{azonosító}': 'dQw4w9WgXcQ',
    '{title}': t('sample.title'), '{uploader}': t('sample.uploader'), '{date}': '2026-12-02', '{index}': '001', '{id}': 'dQw4w9WgXcQ',
  };
  let s = $('#setTemplate').value.replace(/[\\/:*?"<>|]/g, '');
  if (!Object.keys(sample).some((k) => s.includes(k))) s = tTitle;
  for (const [k, v] of Object.entries(sample)) s = s.split(k).join(v);
  $('#templatePreview').textContent = `${s.trim()}.${currentMode() === 'audio' ? $('#audioFormat').value : 'mp4'}`;
}

$('#settingsBtn').addEventListener('click', () => {
  const box = $('#settings');
  box.hidden = !box.hidden;
  $('#settingsBtn').setAttribute('aria-expanded', String(!box.hidden));
  if (!box.hidden) loadYtDlpVersion();
});
$('#setLang').addEventListener('change', (e) => {
  const from = state.settings.lang;
  const to = e.target.value;
  const template = I18N.convertTemplate($('#setTemplate').value, from, to);
  $('#setTemplate').value = template;
  setSetting({ lang: to, template });
  applyLanguage();
});
$('#setTheme').addEventListener('change', (e) => {
  applyTheme(e.target.value);
  setSetting({ theme: e.target.value });
});
$('#setConcurrency').addEventListener('change', (e) => setSetting({ concurrency: Number(e.target.value) }));
$('#setAutoSave').addEventListener('change', (e) => setSetting({ autoSave: e.target.checked }));
$('#setClipboard').addEventListener('change', (e) => {
  setSetting({ watchClipboard: e.target.checked });
  if (e.target.checked) checkClipboard();
  else $('#clipBanner').hidden = true;
});
$('#setTemplate').addEventListener('input', (e) => {
  updateTemplatePreview();
  setSetting({ template: e.target.value });
});
$('#tokenChips').addEventListener('click', (e) => {
  const token = e.target.dataset && e.target.dataset.token;
  if (!token) return;
  const input = $('#setTemplate');
  const start = input.selectionStart ?? input.value.length;
  const end = input.selectionEnd ?? input.value.length;
  input.value = input.value.slice(0, start) + token + input.value.slice(end);
  input.focus();
  input.setSelectionRange(start + token.length, start + token.length);
  input.dispatchEvent(new Event('input'));
});

document.querySelectorAll('input[name=mode]').forEach((r) => r.addEventListener('change', () => {
  updateModeUi();
  updateTemplatePreview();
  setSetting({ mode: currentMode() });
}));
$('#quality').addEventListener('change', (e) => setSetting({ quality: e.target.value }));
$('#audioFormat').addEventListener('change', (e) => {
  updateTemplatePreview();
  setSetting({ audioFormat: e.target.value });
});
$('#subsEnabled').addEventListener('change', (e) => {
  updateModeUi();
  setSetting({ subs: { enabled: e.target.checked } });
});
$('#subsLangs').addEventListener('change', (e) => setSetting({ subs: { langs: e.target.value } }));
$('#subsAuto').addEventListener('change', (e) => setSetting({ subs: { auto: e.target.checked } }));
$('#subsEmbed').addEventListener('change', (e) => setSetting({ subs: { embed: e.target.checked } }));

// ---------- yt-dlp verzió / frissítés ----------

async function loadYtDlpVersion() {
  try {
    const { version } = await api('/api/ytdlp');
    $('#ytdlpVersion').textContent = version;
  } catch {
    $('#ytdlpVersion').textContent = '–';
  }
}

$('#ytdlpUpdateBtn').addEventListener('click', async () => {
  const btn = $('#ytdlpUpdateBtn');
  btn.disabled = true;
  btn.textContent = t('settings.ytdlpUpdating');
  $('#ytdlpMsg').textContent = '';
  try {
    const { version, message } = await api('/api/ytdlp/update', { method: 'POST' });
    $('#ytdlpVersion').textContent = version;
    $('#ytdlpMsg').textContent = message;
  } catch (err) {
    $('#ytdlpMsg').textContent = err.message;
  } finally {
    btn.disabled = false;
    btn.textContent = t('settings.ytdlpUpdate');
  }
});

// ---------- vágólap ----------

async function readClipboard() {
  if (!navigator.clipboard || !navigator.clipboard.readText) throw new Error('unsupported');
  return navigator.clipboard.readText();
}

async function checkClipboard() {
  if (!state.settings || !state.settings.watchClipboard || document.hidden) return;
  let text;
  try {
    text = await readClipboard();
  } catch {
    return; // nincs engedély vagy nem támogatott – csendben kihagyjuk
  }
  const m = (text || '').match(YT_URL_RE);
  if (!m) return;
  const url = m[0];
  if (url === state.lastClip || urlInput.value.includes(url)) return;
  state.lastClip = url;
  $('#clipUrl').textContent = url;
  $('#clipUrl').title = url;
  $('#clipBanner').hidden = false;
}

window.addEventListener('focus', checkClipboard);
document.addEventListener('visibilitychange', checkClipboard);

$('#clipLoadBtn').addEventListener('click', () => {
  const url = $('#clipUrl').textContent;
  $('#clipBanner').hidden = true;
  urlInput.value = url;
  autosize();
  loadUrls([url]);
});
$('#clipDismissBtn').addEventListener('click', () => { $('#clipBanner').hidden = true; });

$('#pasteBtn').addEventListener('click', async () => {
  try {
    const text = (await readClipboard()).trim();
    if (!text) return;
    urlInput.value = urlInput.value.trim() ? `${urlInput.value.trim()}\n${text}` : text;
    autosize();
    urlInput.focus();
  } catch {
    showError(t('clip.denied'));
  }
});

// ---------- link betöltése ----------

const urlInput = $('#url');
function autosize() {
  urlInput.style.height = 'auto';
  urlInput.style.height = `${urlInput.scrollHeight + 2}px`;
}
urlInput.addEventListener('input', autosize);
urlInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    $('#urlForm').requestSubmit();
  }
});

async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i]).then((v) => ({ ok: true, v }), (e) => ({ ok: false, e }));
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

async function loadUrls(urls) {
  showError('');
  $('#selection').hidden = true;
  const btn = $('#fetchBtn');
  btn.disabled = true;
  btn.textContent = urls.length > 1 ? t('url.loadingN', { done: 0, total: urls.length }) : t('url.loading');
  let done = 0;
  try {
    const results = await mapLimit(urls, 3, async (u) => {
      const r = await api(`/api/info?url=${encodeURIComponent(u)}`);
      done++;
      if (urls.length > 1) btn.textContent = t('url.loadingN', { done, total: urls.length });
      return r;
    });

    const errors = results.map((r, i) => (r.ok ? null : `${urls.length > 1 ? `${urls[i]}: ` : ''}${r.e.message}`)).filter(Boolean);
    const ok = results.filter((r) => r.ok).map((r) => r.v);
    if (errors.length) showError(errors.join('\n'));
    if (!ok.length) return;

    state.selection = ok.length === 1
      ? ok[0]
      : { kind: 'multi', linkCount: urls.length, entries: ok.flatMap((i) => i.entries), heights: [], subtitles: null };
    renderSelection();
  } finally {
    btn.disabled = false;
    btn.textContent = t('url.load');
  }
}

$('#urlForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const urls = [...new Set(urlInput.value.split(/\s+/).map((s) => s.trim()).filter(Boolean))];
  if (urls.length) {
    $('#clipBanner').hidden = true;
    loadUrls(urls);
  }
});

$('#playlistOffer').addEventListener('click', () => {
  const url = state.selection && state.selection.playlistUrl;
  if (!url) return;
  urlInput.value = url;
  autosize();
  loadUrls([url]);
});

// ---------- kiválasztás megjelenítése ----------

function fillQualities(heights) {
  const max = heights && heights.length ? heights[0] : Infinity;
  const sel = $('#quality');
  const previous = sel.value || (state.settings && state.settings.quality);
  sel.innerHTML = '';
  sel.append(new Option(t('quality.best'), 'best'));
  for (const h of QUALITY_STEPS) {
    if (h <= max) sel.append(new Option(h === 2160 ? '4K (2160p)' : `${h}p`, String(h)));
  }
  sel.value = [...sel.options].some((o) => o.value === previous) ? previous : 'best';
}

// keepState: nyelvváltáskor csak a szövegeket frissíti, a kijelölést megtartja
function renderSelection(keepState = false) {
  const s = state.selection;
  const single = s.entries.length === 1;

  if (s.kind === 'multi') {
    $('#selTitle').textContent = t('sel.links', { n: s.linkCount });
    $('#selMeta').textContent = t('sel.videos', { n: s.entries.length });
  } else if (s.kind === 'playlist') {
    $('#selTitle').textContent = s.title;
    const count = t('sel.videos', { n: s.entries.length }) + (s.truncated ? ` ${t('sel.truncated', { n: s.entries.length, total: s.total })}` : '');
    $('#selMeta').textContent = [s.uploader, count].filter(Boolean).join(' · ');
  } else {
    $('#selTitle').textContent = s.title;
    $('#selMeta').textContent = '';
  }
  $('#playlistOffer').hidden = !s.playlistUrl;

  $('#hero').hidden = !single;
  $('#listWrap').hidden = single;

  if (single) {
    const e = s.entries[0];
    $('#heroThumb').src = e.thumbnail || '';
    $('#heroUploader').textContent = e.uploader || '';
    $('#heroDuration').textContent = e.duration ? t('sel.duration', { d: formatDuration(e.duration) }) : '';
  } else if (!keepState) {
    const list = $('#entryList');
    list.innerHTML = '';
    s.entries.forEach((e, i) => {
      const cb = el('input', { type: 'checkbox', checked: true });
      cb.dataset.index = String(i);
      list.append(el('li', {}, el('label', {},
        cb,
        el('span', { className: 'num', textContent: String(i + 1) }),
        el('img', { src: e.thumbnail || '', alt: '', loading: 'lazy' }),
        el('span', { className: 't', textContent: e.title, title: e.title }),
        el('span', { className: 'd', textContent: formatDuration(e.duration) }),
      )));
    });
    $('#selectAll').checked = true;
  }

  if (!keepState) fillQualities(s.heights);

  const avail = $('#subsAvailable');
  if (s.kind === 'video') {
    avail.textContent = s.subtitles && s.subtitles.length ? t('subs.available', { list: s.subtitles.join(', ') }) : t('subs.none');
  } else {
    avail.textContent = '';
  }

  // vágás csak egyetlen videónál
  $('#cutBox').hidden = !single;
  if (single && !keepState) {
    $('#cutEnabled').checked = false;
    $('#cutStart').value = '';
    $('#cutEnd').value = '';
  }
  $('#cutEnd').placeholder = single && s.entries[0].duration ? formatDuration(s.entries[0].duration) : '';
  updateModeUi();
  validateCut();

  updateSelectionCount();
  $('#selection').hidden = false;
}

function checkedIndexes() {
  if (!state.selection) return [];
  if (state.selection.entries.length === 1) return [0];
  return [...document.querySelectorAll('#entryList input:checked')].map((cb) => Number(cb.dataset.index));
}

// Visszaadja a vágást ({start, end}) vagy null-t; hibánál üzenetet ír ki és undefined-ot ad.
function validateCut() {
  const box = $('#cutError');
  box.hidden = true;
  const single = state.selection && state.selection.entries.length === 1;
  if (!single || !$('#cutEnabled').checked) return null;

  const start = parseTime($('#cutStart').value);
  const end = parseTime($('#cutEnd').value);
  const duration = state.selection.entries[0].duration;
  let msg = '';
  if (Number.isNaN(start) || Number.isNaN(end)) msg = t('cut.invalid');
  else if (start != null && end != null && start >= end) msg = t('cut.order');
  else if (duration && ((start != null && start >= duration) || (end != null && end > duration + 1))) {
    msg = t('cut.tooLong', { d: formatDuration(duration) });
  }
  if (msg) {
    box.textContent = msg;
    box.hidden = false;
    return undefined;
  }
  return start == null && end == null ? null : { start: start || 0, end };
}

function updateSelectionCount() {
  const total = state.selection.entries.length;
  const n = checkedIndexes().length;
  $('#selectCount').textContent = t('sel.count', { n, total });
  $('#selectAll').checked = n === total;
  $('#selectAll').indeterminate = n > 0 && n < total;
  const btn = $('#downloadBtn');
  btn.textContent = total > 1 ? t('downloadN', { n }) : t('download');
  btn.disabled = n === 0 || validateCut() === undefined;
}

$('#entryList').addEventListener('change', updateSelectionCount);
$('#selectAll').addEventListener('change', (e) => {
  document.querySelectorAll('#entryList input').forEach((cb) => { cb.checked = e.target.checked; });
  updateSelectionCount();
});
$('#cutEnabled').addEventListener('change', () => {
  updateModeUi();
  updateSelectionCount();
  if ($('#cutEnabled').checked) $('#cutStart').focus();
});
$('#cutStart').addEventListener('input', updateSelectionCount);
$('#cutEnd').addEventListener('input', updateSelectionCount);

$('#downloadBtn').addEventListener('click', async () => {
  const s = state.selection;
  if (!s) return;
  const indexes = checkedIndexes();
  const cut = validateCut();
  if (!indexes.length || cut === undefined) return;
  const numbered = s.entries.length > 1;
  const items = indexes.map((i) => ({
    url: s.entries[i].url,
    title: s.entries[i].title,
    index: numbered ? i + 1 : undefined,
  }));

  showError('');
  const btn = $('#downloadBtn');
  btn.disabled = true;
  try {
    const { ids } = await api('/api/download', {
      method: 'POST',
      body: {
        items,
        options: {
          mode: currentMode(),
          quality: $('#quality').value,
          audioFormat: $('#audioFormat').value,
          template: $('#setTemplate').value,
          subs: {
            enabled: $('#subsEnabled').checked,
            langs: $('#subsLangs').value,
            auto: $('#subsAuto').checked,
            embed: $('#subsEmbed').checked,
          },
          cut: cut ? { enabled: true, start: String(cut.start), end: cut.end == null ? '' : String(cut.end) } : null,
        },
      },
    });
    ids.forEach((id) => state.mine.add(id));
    $('#jobsSection').hidden = false;
    $('#jobsSection').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  } catch (err) {
    showError(err.message);
  } finally {
    updateSelectionCount();
  }
});

// ---------- letöltési sor ----------

const saveQueue = [];
let saving = false;

function enqueueSave(job) {
  job.files.forEach((_, idx) => saveQueue.push(`/api/file/${job.id}/${idx}`));
  state.saved.add(job.id);
  if (!saving) drainSaves();
}

// Több fájl mentését kis szünetekkel indítjuk, hogy a böngésző ne dobja el őket.
function drainSaves() {
  const href = saveQueue.shift();
  if (!href) {
    saving = false;
    return;
  }
  saving = true;
  const a = el('a', { href, download: '' });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(drainSaves, 600);
}

const jobNodes = new Map();

function jobNode(job) {
  let node = jobNodes.get(job.id);
  if (node) return node;
  const x = el('button', { type: 'button', className: 'job-x', textContent: '×' });
  x.addEventListener('click', () => api(`/api/jobs/${job.id}`, { method: 'DELETE' }).catch((e) => showError(e.message)));
  node = el('li', { className: 'job' },
    el('div', { className: 'job-head' },
      el('span', { className: 'job-title' }),
      el('span', { className: 'job-right' }, el('span', { className: 'job-status' }), x)),
    el('div', { className: 'bar' }, el('div', { className: 'fill' })),
    el('div', { className: 'job-foot' }, el('span', { className: 'job-info' }), el('span', { className: 'job-files' })),
    el('div', { className: 'job-warn', hidden: true }));
  jobNodes.set(job.id, node);
  $('#jobList').append(node);
  return node;
}

function renderJob(job) {
  const node = jobNode(job);
  const q = (s) => node.querySelector(s);
  node.className = `job ${job.status}`;

  const title = `${job.index ? `${job.index}. ` : ''}${job.title}`;
  const titleEl = q('.job-title');
  titleEl.textContent = title;
  titleEl.title = title;
  if (job.cut) titleEl.append(el('span', { className: 'job-badge', textContent: cutLabel(job.cut) }));

  q('.job-status').textContent = t(`status.${job.status}`);
  const x = q('.job-x');
  x.title = ACTIVE.includes(job.status) ? t('job.cancel') : t('job.remove');
  x.setAttribute('aria-label', x.title);

  const pct = job.status === 'processing' || job.status === 'done' ? 100 : job.percent || 0;
  q('.fill').style.width = `${pct}%`;

  let info = '';
  if (job.status === 'queued') info = t('job.queuedInfo');
  else if (job.status === 'downloading') {
    info = [job.percent ? `${job.percent.toFixed(1)}%` : '', job.speed, job.eta && job.eta !== 'NA' && t('job.left', { eta: job.eta })]
      .filter(Boolean).join(' · ');
  } else if (job.status === 'processing') info = t('job.processingInfo');
  else if (job.status === 'done') info = job.files[0] || '';
  else if (job.status === 'error') info = job.errorCode && I18N.has(`err.${job.errorCode}`) ? t(`err.${job.errorCode}`) : job.error || '';
  q('.job-info').textContent = info;

  const files = q('.job-files');
  files.innerHTML = '';
  if (job.status === 'done') {
    job.files.forEach((name, idx) => {
      const isSub = /\.(srt|vtt|ass)$/i.test(name);
      files.append(el('a', {
        href: `/api/file/${job.id}/${idx}`,
        download: '',
        className: isSub ? 'secondary' : '',
        textContent: isSub ? t('job.subtitle', { lang: name.split('.').slice(-2, -1)[0] }) : t('job.save'),
        title: name,
      }));
    });
  }

  const warn = q('.job-warn');
  warn.hidden = !job.warning;
  warn.textContent = job.warning ? t('job.warning', { msg: job.warning }) : '';

  if (job.status === 'done' && state.mine.has(job.id) && !state.saved.has(job.id) && state.settings.autoSave) {
    enqueueSave(job);
  }
}

function renderJobsSummary() {
  const all = [...state.jobs.values()];
  $('#jobsSection').hidden = all.length === 0;
  const count = (st) => all.filter((j) => st.includes(j.status)).length;
  const parts = [];
  const running = count(['downloading', 'processing']);
  const queued = count(['queued']);
  const done = count(['done']);
  const failed = count(['error']);
  if (running) parts.push(t('jobs.running', { n: running }));
  if (queued) parts.push(t('jobs.queued', { n: queued }));
  if (done) parts.push(t('jobs.done', { n: done }));
  if (failed) parts.push(t('jobs.failed', { n: failed }));
  $('#jobsSummary').textContent = parts.length ? `· ${parts.join(' · ')}` : '';
  $('#saveAllBtn').disabled = done === 0;
}

const refreshHistorySoon = debounce(() => loadHistory(), 800);

function upsertJob(job) {
  const prev = state.jobs.get(job.id);
  state.jobs.set(job.id, job);
  renderJob(job);
  renderJobsSummary();
  if (job.status === 'done' && (!prev || prev.status !== 'done')) refreshHistorySoon();
}

function removeJobNode(id) {
  state.jobs.delete(id);
  const node = jobNodes.get(id);
  if (node) node.remove();
  jobNodes.delete(id);
  renderJobsSummary();
}

function connectEvents() {
  const es = new EventSource('/api/events');
  es.addEventListener('snapshot', (ev) => {
    const list = JSON.parse(ev.data);
    for (const id of [...state.jobs.keys()]) removeJobNode(id);
    list.forEach((job) => {
      if (job.status === 'done') state.saved.add(job.id); // újratöltés után ne mentse újra automatikusan
      upsertJob(job);
    });
  });
  es.addEventListener('job', (ev) => upsertJob(JSON.parse(ev.data)));
  es.addEventListener('removed', (ev) => removeJobNode(JSON.parse(ev.data).id));
  // megszakadt kapcsolat esetén az EventSource magától újracsatlakozik
}

$('#saveAllBtn').addEventListener('click', () => {
  for (const job of state.jobs.values()) if (job.status === 'done') enqueueSave(job);
});
$('#clearJobsBtn').addEventListener('click', () => api('/api/jobs', { method: 'DELETE' }).catch((e) => showError(e.message)));

// ---------- előzmények ----------

function historyFormat(h) {
  let f;
  if (!h.mode) f = h.format || ''; // régebbi bejegyzés
  else if (h.mode === 'audio') f = (h.audioFormat || '').toUpperCase();
  else f = `MP4 ${!h.quality || h.quality === 'best' ? t('history.best') : `${h.quality}p`}`;
  return h.cut ? `${f} · ${cutLabel(h.cut)}` : f;
}

async function loadHistory() {
  let items = [];
  try {
    items = await api('/api/history');
  } catch {
    return;
  }
  $('#historyCount').textContent = items.length ? `(${items.length})` : '';
  const list = $('#historyList');
  list.innerHTML = '';
  if (!items.length) {
    list.append(el('li', { className: 'empty', textContent: t('history.empty') }));
    return;
  }
  for (const h of items) {
    const again = el('button', { type: 'button', textContent: t('history.load') });
    again.addEventListener('click', () => {
      urlInput.value = h.url;
      autosize();
      window.scrollTo({ top: 0, behavior: 'smooth' });
      loadUrls([h.url]);
    });
    list.append(el('li', {},
      el('div', { className: 'h-main' },
        el('div', { className: 'h-title', textContent: h.title, title: h.title }),
        el('div', { className: 'h-meta', textContent: `${historyFormat(h)} · ${formatDate(h.finishedAt)}` })),
      again));
  }
}

$('#clearHistoryBtn').addEventListener('click', async () => {
  if (!confirm(t('history.confirm'))) return;
  await api('/api/history', { method: 'DELETE' }).catch((e) => showError(e.message));
  loadHistory();
});

// ---------- indulás ----------

async function init() {
  state.settings = await api('/api/settings');
  applySettingsToUi();
  applyLanguage();
  connectEvents();
  checkClipboard();

  try {
    const s = await api('/api/status');
    const missing = [];
    if (!s.ytdlp) missing.push(t('missing.ytdlp'));
    if (!s.ffmpeg) missing.push(t('missing.ffmpeg'));
    if (missing.length) {
      $('#setupWarning').innerHTML = `${t('missing.prefix')} ${missing.join(', ')}`;
      $('#setupWarning').hidden = false;
    }
  } catch { /* nem kritikus */ }
}

I18N.apply(); // alapértelmezett (magyar) szövegek, amíg a beállítások betöltődnek
init().catch((err) => showError(t('err.connect', { msg: err.message })));
