'use strict';

const $ = (sel) => document.querySelector(sel);
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  for (const c of children) if (c != null) node.append(c);
  return node;
};

const QUALITY_STEPS = [2160, 1440, 1080, 720, 480, 360];
const STATUS_TEXT = {
  queued: 'Várakozik',
  downloading: 'Letöltés…',
  processing: 'Feldolgozás…',
  done: 'Kész',
  error: 'Hiba',
  canceled: 'Megszakítva',
};
const ACTIVE = ['queued', 'downloading', 'processing'];

const state = {
  settings: null,
  selection: null, // { kind, title, meta, entries[], heights[], subtitles[], playlistUrl }
  jobs: new Map(),
  mine: new Set(), // ebben a böngészőben indított letöltések (automatikus mentéshez)
  saved: new Set(),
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
  if (!res.ok) throw new Error(data.error || `Hiba (HTTP ${res.status})`);
  return data;
}

function showError(msg) {
  $('#error').textContent = msg || '';
  $('#error').hidden = !msg;
}

function formatDuration(sec) {
  if (!sec) return '';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  const mmss = `${String(m).padStart(h ? 2 : 1, '0')}:${String(s).padStart(2, '0')}`;
  return h ? `${h}:${mmss}` : mmss;
}

function formatDate(ts) {
  return new Date(ts).toLocaleString('hu-HU', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
}

function debounce(fn, ms) {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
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

function applySettingsToUi() {
  const s = state.settings;
  $('#setConcurrency').value = String(s.concurrency);
  $('#setAutoSave').checked = s.autoSave;
  $('#setTemplate').value = s.template;
  document.querySelector(`input[name=mode][value=${s.mode}]`).checked = true;
  $('#audioFormat').value = s.audioFormat;
  $('#subsEnabled').checked = s.subs.enabled;
  $('#subsLangs').value = s.subs.langs;
  $('#subsAuto').checked = s.subs.auto;
  $('#subsEmbed').checked = s.subs.embed;
  updateModeUi();
  updateTemplatePreview();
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
}

function updateTemplatePreview() {
  const sample = { '{cím}': 'Példa videó', '{feltöltő}': 'Csatorna', '{dátum}': '2026-12-02', '{sorszám}': '001', '{azonosító}': 'dQw4w9WgXcQ' };
  let t = $('#setTemplate').value.replace(/[\\/:*?"<>|]/g, '');
  if (!Object.keys(sample).some((k) => t.includes(k))) t = '{cím}';
  for (const [k, v] of Object.entries(sample)) t = t.split(k).join(v);
  $('#templatePreview').textContent = `${t.trim()}.${currentMode() === 'audio' ? $('#audioFormat').value : 'mp4'}`;
}

$('#settingsBtn').addEventListener('click', () => {
  const box = $('#settings');
  box.hidden = !box.hidden;
  $('#settingsBtn').setAttribute('aria-expanded', String(!box.hidden));
});
$('#setConcurrency').addEventListener('change', (e) => setSetting({ concurrency: Number(e.target.value) }));
$('#setAutoSave').addEventListener('change', (e) => setSetting({ autoSave: e.target.checked }));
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
  btn.textContent = urls.length > 1 ? `Betöltés (0/${urls.length})…` : 'Betöltés…';
  let done = 0;
  try {
    const results = await mapLimit(urls, 3, async (u) => {
      const r = await api(`/api/info?url=${encodeURIComponent(u)}`);
      done++;
      if (urls.length > 1) btn.textContent = `Betöltés (${done}/${urls.length})…`;
      return r;
    });

    const errors = results.map((r, i) => (r.ok ? null : `${urls[i]}: ${r.e.message}`)).filter(Boolean);
    const ok = results.filter((r) => r.ok).map((r) => r.v);
    if (errors.length) showError(errors.join('\n'));
    if (!ok.length) return;

    if (ok.length === 1) {
      const info = ok[0];
      const meta = info.kind === 'playlist'
        ? [info.uploader, `${info.entries.length} videó${info.truncated ? ` (az első ${info.entries.length} / ${info.total})` : ''}`]
        : [info.uploader];
      state.selection = { ...info, meta: meta.filter(Boolean).join(' · ') };
    } else {
      const entries = ok.flatMap((i) => i.entries);
      state.selection = {
        kind: 'multi',
        title: `${urls.length} link`,
        meta: `${entries.length} videó`,
        entries,
        heights: [],
        subtitles: null,
      };
    }
    renderSelection();
  } finally {
    btn.disabled = false;
    btn.textContent = 'Betöltés';
  }
}

$('#urlForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const urls = [...new Set(urlInput.value.split(/\s+/).map((s) => s.trim()).filter(Boolean))];
  if (urls.length) loadUrls(urls);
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
  sel.innerHTML = '';
  sel.append(new Option('Legjobb elérhető', 'best'));
  for (const h of QUALITY_STEPS) {
    if (h <= max) sel.append(new Option(h === 2160 ? '4K (2160p)' : `${h}p`, String(h)));
  }
  const wanted = state.settings.quality;
  sel.value = [...sel.options].some((o) => o.value === wanted) ? wanted : 'best';
}

function renderSelection() {
  const s = state.selection;
  $('#selTitle').textContent = s.title;
  $('#selMeta').textContent = s.meta || '';
  $('#playlistOffer').hidden = !s.playlistUrl;

  const single = s.entries.length === 1;
  $('#hero').hidden = !single;
  $('#listWrap').hidden = single;

  if (single) {
    const e = s.entries[0];
    $('#heroThumb').src = e.thumbnail || '';
    $('#heroUploader').textContent = e.uploader || '';
    $('#heroDuration').textContent = e.duration ? `Hossz: ${formatDuration(e.duration)}` : '';
  } else {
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

  fillQualities(s.heights);

  const avail = $('#subsAvailable');
  if (s.kind === 'video') {
    avail.textContent = s.subtitles && s.subtitles.length
      ? `Feltöltött feliratok ennél a videónál: ${s.subtitles.join(', ')}`
      : 'Ehhez a videóhoz nincs feltöltött felirat – csak gépi felirat lehet.';
  } else {
    avail.textContent = '';
  }

  updateSelectionCount();
  $('#selection').hidden = false;
}

function checkedIndexes() {
  if (!state.selection) return [];
  if (state.selection.entries.length === 1) return [0];
  return [...document.querySelectorAll('#entryList input:checked')].map((cb) => Number(cb.dataset.index));
}

function updateSelectionCount() {
  const total = state.selection.entries.length;
  const n = checkedIndexes().length;
  $('#selectCount').textContent = `${n} / ${total} kijelölve`;
  $('#selectAll').checked = n === total;
  $('#selectAll').indeterminate = n > 0 && n < total;
  const btn = $('#downloadBtn');
  btn.textContent = total > 1 ? `Letöltés (${n})` : 'Letöltés';
  btn.disabled = n === 0;
}

$('#entryList').addEventListener('change', updateSelectionCount);
$('#selectAll').addEventListener('change', (e) => {
  document.querySelectorAll('#entryList input').forEach((cb) => { cb.checked = e.target.checked; });
  updateSelectionCount();
});

$('#downloadBtn').addEventListener('click', async () => {
  const s = state.selection;
  if (!s) return;
  const indexes = checkedIndexes();
  if (!indexes.length) return;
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
        },
      },
    });
    ids.forEach((id) => state.mine.add(id));
    $('#jobsSection').hidden = false;
    $('#jobsSection').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  } catch (err) {
    showError(err.message);
  } finally {
    btn.disabled = false;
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
  const x = el('button', { type: 'button', className: 'job-x' });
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
  q('.job-title').textContent = title;
  q('.job-title').title = title;
  q('.job-status').textContent = STATUS_TEXT[job.status] || job.status;
  const x = q('.job-x');
  x.textContent = '×';
  x.title = ACTIVE.includes(job.status) ? 'Megszakítás' : 'Eltávolítás a listából';
  x.setAttribute('aria-label', x.title);

  const pct = job.status === 'processing' || job.status === 'done' ? 100 : job.percent || 0;
  q('.fill').style.width = `${pct}%`;

  let info = '';
  if (job.status === 'queued') info = 'Sorra kerül, amint felszabadul egy hely.';
  else if (job.status === 'downloading') info = [`${(job.percent || 0).toFixed(1)}%`, job.speed, job.eta && job.eta !== 'NA' && `hátra: ${job.eta}`].filter(Boolean).join(' · ');
  else if (job.status === 'processing') info = 'Összefűzés / átalakítás FFmpeg-gel…';
  else if (job.status === 'done') info = job.files[0] || '';
  else if (job.status === 'error') info = job.error || '';
  q('.job-info').textContent = info;

  const files = q('.job-files');
  if (job.status === 'done' && !files.childElementCount) {
    job.files.forEach((name, idx) => {
      const isSub = /\.(srt|vtt|ass)$/i.test(name);
      files.append(el('a', {
        href: `/api/file/${job.id}/${idx}`,
        download: '',
        className: isSub ? 'secondary' : '',
        textContent: isSub ? `Felirat (${name.split('.').slice(-2, -1)[0]})` : 'Mentés',
        title: name,
      }));
    });
  }

  const warn = q('.job-warn');
  warn.hidden = !job.warning;
  warn.textContent = job.warning ? `Figyelmeztetés: ${job.warning}` : '';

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
  if (running) parts.push(`${running} fut`);
  if (queued) parts.push(`${queued} várakozik`);
  if (done) parts.push(`${done} kész`);
  if (failed) parts.push(`${failed} hibás`);
  $('#jobsSummary').textContent = parts.length ? `· ${parts.join(' · ')}` : '';
  $('#saveAllBtn').disabled = done === 0;
}

const refreshHistorySoon = debounce(loadHistory, 800);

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
    list.append(el('li', { className: 'empty', textContent: 'Még nincs letöltés.' }));
    return;
  }
  for (const h of items) {
    const again = el('button', { type: 'button', textContent: 'Betöltés' });
    again.addEventListener('click', () => {
      urlInput.value = h.url;
      autosize();
      window.scrollTo({ top: 0, behavior: 'smooth' });
      loadUrls([h.url]);
    });
    list.append(el('li', {},
      el('div', { className: 'h-main' },
        el('div', { className: 'h-title', textContent: h.title, title: h.title }),
        el('div', { className: 'h-meta', textContent: `${h.format} · ${formatDate(h.finishedAt)}` })),
      again));
  }
}

$('#clearHistoryBtn').addEventListener('click', async () => {
  if (!confirm('Biztosan törlöd az összes előzményt?')) return;
  await api('/api/history', { method: 'DELETE' }).catch((e) => showError(e.message));
  loadHistory();
});

// ---------- indulás ----------

async function init() {
  try {
    const s = await api('/api/status');
    const missing = [];
    if (!s.ytdlp) missing.push('<b>yt-dlp</b> (indítsd újra az alkalmazást internetkapcsolattal)');
    if (!s.ffmpeg) missing.push('<b>FFmpeg</b> (tedd a PATH-ra, vagy az exe mellé: ffmpeg.exe)');
    if (missing.length) {
      $('#setupWarning').innerHTML = `Hiányzó összetevő: ${missing.join(', ')}`;
      $('#setupWarning').hidden = false;
    }
  } catch { /* nem kritikus */ }

  state.settings = await api('/api/settings');
  applySettingsToUi();
  fillQualities([]);
  connectEvents();
  loadHistory();
}

init().catch((err) => showError(`Nem sikerült csatlakozni a szerverhez: ${err.message}`));
