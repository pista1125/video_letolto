// Beállítások és előzmények tárolása JSON-fájlokban az adatmappában.
const fs = require('fs');
const path = require('path');
const { DATA_DIR } = require('./tools');

const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');
const HISTORY_FILE = path.join(DATA_DIR, 'history.json');
const HISTORY_LIMIT = 300;

const DEFAULT_SETTINGS = {
  concurrency: 2,
  template: '{cím}',
  autoSave: true,
  mode: 'video',
  quality: 'best',
  audioFormat: 'mp3',
  subs: { enabled: false, langs: 'hu,en', auto: false, embed: true },
  theme: 'system',
  lang: 'hu',
  watchClipboard: false,
};

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, file);
}

const clampInt = (v, min, max, def) => {
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
};

// Csak ismert kulcsokat és érvényes értékeket fogad el.
function sanitizeSettings(input, base = DEFAULT_SETTINGS) {
  const s = { ...base, subs: { ...base.subs } };
  if (!input || typeof input !== 'object') return s;
  if ('concurrency' in input) s.concurrency = clampInt(input.concurrency, 1, 5, base.concurrency);
  if (typeof input.template === 'string') s.template = input.template.slice(0, 200);
  if ('autoSave' in input) s.autoSave = Boolean(input.autoSave);
  if (['video', 'audio'].includes(input.mode)) s.mode = input.mode;
  if (['best', '2160', '1440', '1080', '720', '480', '360'].includes(String(input.quality))) s.quality = String(input.quality);
  if (['mp3', 'm4a', 'opus'].includes(input.audioFormat)) s.audioFormat = input.audioFormat;
  if (['system', 'light', 'dark'].includes(input.theme)) s.theme = input.theme;
  if (['hu', 'en'].includes(input.lang)) s.lang = input.lang;
  if ('watchClipboard' in input) s.watchClipboard = Boolean(input.watchClipboard);
  if (input.subs && typeof input.subs === 'object') {
    const i = input.subs;
    if ('enabled' in i) s.subs.enabled = Boolean(i.enabled);
    if ('auto' in i) s.subs.auto = Boolean(i.auto);
    if ('embed' in i) s.subs.embed = Boolean(i.embed);
    if (typeof i.langs === 'string') s.subs.langs = sanitizeLangs(i.langs);
  }
  return s;
}

function sanitizeLangs(langs) {
  const clean = String(langs).replace(/\s+/g, '').slice(0, 100);
  return /^[A-Za-z0-9*,.\-]+$/.test(clean) ? clean : DEFAULT_SETTINGS.subs.langs;
}

function getSettings() {
  return sanitizeSettings(readJson(SETTINGS_FILE, {}));
}

function updateSettings(patch) {
  const next = sanitizeSettings(patch, getSettings());
  writeJson(SETTINGS_FILE, next);
  return next;
}

function getHistory() {
  const h = readJson(HISTORY_FILE, []);
  return Array.isArray(h) ? h : [];
}

function addHistory(entry) {
  const h = getHistory();
  h.unshift(entry);
  writeJson(HISTORY_FILE, h.slice(0, HISTORY_LIMIT));
}

function clearHistory() {
  writeJson(HISTORY_FILE, []);
}

module.exports = { getSettings, updateSettings, sanitizeSettings, sanitizeLangs, getHistory, addHistory, clearHistory };
