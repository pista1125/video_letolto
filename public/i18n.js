'use strict';

// Felületi szövegek (magyar / angol). Kulcs → szöveg; {név} helyőrzőkkel.
const MESSAGES = {
  hu: {
    'app.title': 'Videó letöltő',
    'app.sub': 'YouTube-videó, lejátszási lista vagy csatorna – videóként vagy csak a hangja.',
    'footer': 'Csak olyan tartalmat tölts le, amelyhez jogod van (saját feltöltés, szabad licenc, engedély).',

    'settings.btn': 'Beállítások',
    'settings.title': 'Beállítások',
    'settings.concurrency': 'Egyszerre futó letöltések',
    'settings.autoSave': 'A kész fájlok automatikus mentése',
    'settings.clipboard': 'Vágólap figyelése (YouTube-link felismerése)',
    'settings.template': 'Fájlnév-sablon',
    'settings.example': 'Példa:',
    'settings.theme': 'Téma',
    'settings.lang': 'Nyelv',
    'theme.system': 'Rendszer szerint',
    'theme.light': 'Világos',
    'theme.dark': 'Sötét',
    'settings.ytdlp': 'yt-dlp verzió:',
    'settings.ytdlpUpdate': 'Frissítés',
    'settings.ytdlpUpdating': 'Frissítés…',

    'url.placeholder': 'Illeszd be a linket… (több link: soronként egy)',
    'url.load': 'Betöltés',
    'url.loading': 'Betöltés…',
    'url.loadingN': 'Betöltés ({done}/{total})…',
    'url.paste': 'Beillesztés',
    'clip.found': 'YouTube-link a vágólapon:',
    'clip.load': 'Betöltés',
    'clip.dismiss': 'Elvetés',
    'clip.denied': 'A böngésző nem engedi olvasni a vágólapot. Illeszd be kézzel (Ctrl+V).',

    'sel.playlistOffer': 'A teljes lejátszási lista betöltése →',
    'sel.videos': '{n} videó',
    'sel.truncated': '(az első {n} / {total})',
    'sel.links': '{n} link',
    'sel.duration': 'Hossz: {d}',
    'sel.count': '{n} / {total} kijelölve',

    'mode.label': 'Mód',
    'mode.video': 'Videó (MP4)',
    'mode.audio': 'Csak hang',
    'quality': 'Felbontás',
    'quality.best': 'Legjobb elérhető',
    'format': 'Formátum',

    'subs.enable': 'Feliratok letöltése',
    'subs.langs': 'Nyelvek',
    'subs.auto': 'Automatikus (gépi) feliratok is',
    'subs.embed': 'Beágyazás a videóba (különben külön .srt fájl)',
    'subs.available': 'Feltöltött feliratok ennél a videónál: {list}',
    'subs.none': 'Ehhez a videóhoz nincs feltöltött felirat – csak gépi felirat lehet.',

    'cut.enable': 'Vágás (csak egy részlet letöltése)',
    'cut.start': 'Kezdete',
    'cut.end': 'Vége',
    'cut.hint': 'Formátum: perc:mp (pl. 1:30) vagy óra:perc:mp. Üresen hagyva: az elejétől / a végéig.',
    'cut.invalid': 'Érvénytelen időpont.',
    'cut.order': 'A kezdetnek korábbinak kell lennie a végénél.',
    'cut.tooLong': 'Az időpont túllépi a videó hosszát ({d}).',
    'cut.badge': 'vágott: {from}–{to}',

    'download': 'Letöltés',
    'downloadN': 'Letöltés ({n})',

    'jobs.title': 'Letöltések',
    'jobs.saveAll': 'Összes mentése',
    'jobs.clear': 'Befejezettek törlése',
    'jobs.running': '{n} fut',
    'jobs.queued': '{n} várakozik',
    'jobs.done': '{n} kész',
    'jobs.failed': '{n} hibás',
    'status.queued': 'Várakozik',
    'status.downloading': 'Letöltés…',
    'status.processing': 'Feldolgozás…',
    'status.done': 'Kész',
    'status.error': 'Hiba',
    'status.canceled': 'Megszakítva',
    'job.queuedInfo': 'Sorra kerül, amint felszabadul egy hely.',
    'job.left': 'hátra: {eta}',
    'job.processingInfo': 'Összefűzés / átalakítás FFmpeg-gel…',
    'job.save': 'Mentés',
    'job.subtitle': 'Felirat ({lang})',
    'job.cancel': 'Megszakítás',
    'job.remove': 'Eltávolítás a listából',
    'job.warning': 'Figyelmeztetés: {msg}',

    'history.title': 'Előzmények',
    'history.note': 'Az előzmények csak hivatkozások; a fájlok 1 óra után törlődnek a szerverről.',
    'history.clear': 'Előzmények törlése',
    'history.empty': 'Még nincs letöltés.',
    'history.load': 'Betöltés',
    'history.confirm': 'Biztosan törlöd az összes előzményt?',
    'history.best': 'legjobb',

    'missing.prefix': 'Hiányzó összetevő:',
    'missing.ytdlp': '<b>yt-dlp</b> (indítsd újra az alkalmazást internetkapcsolattal)',
    'missing.ffmpeg': '<b>FFmpeg</b> (tedd a PATH-ra, vagy az exe mellé: ffmpeg.exe)',

    'err.connect': 'Nem sikerült csatlakozni a szerverhez: {msg}',
    'err.http': 'Hiba (HTTP {status})',
    'err.INVALID_URL': 'Érvénytelen YouTube-link.',
    'err.NO_YTDLP': 'A yt-dlp nem érhető el.',
    'err.NO_ITEMS': 'Nincs érvényes letöltendő elem.',
    'err.FILE_GONE': 'A fájl nem található (lehet, hogy már törlődött).',
    'err.PLAYLIST_EMPTY': 'A listában nem található letölthető videó.',
    'err.NO_OUTPUT': 'A letöltés lefutott, de nem található kimeneti fájl.',
    'err.YTDLP_START': 'A yt-dlp nem indítható.',
    'err.BAD_CUT': 'Érvénytelen vágási időpontok.',

    'sample.title': 'Példa videó',
    'sample.uploader': 'Csatorna',
  },

  en: {
    'app.title': 'Video Downloader',
    'app.sub': 'A YouTube video, playlist or channel – as video or audio only.',
    'footer': 'Only download content you have the right to (your own uploads, free licenses, permission).',

    'settings.btn': 'Settings',
    'settings.title': 'Settings',
    'settings.concurrency': 'Parallel downloads',
    'settings.autoSave': 'Save finished files automatically',
    'settings.clipboard': 'Watch the clipboard for YouTube links',
    'settings.template': 'File name template',
    'settings.example': 'Example:',
    'settings.theme': 'Theme',
    'settings.lang': 'Language',
    'theme.system': 'System',
    'theme.light': 'Light',
    'theme.dark': 'Dark',
    'settings.ytdlp': 'yt-dlp version:',
    'settings.ytdlpUpdate': 'Update',
    'settings.ytdlpUpdating': 'Updating…',

    'url.placeholder': 'Paste a link… (several links: one per line)',
    'url.load': 'Load',
    'url.loading': 'Loading…',
    'url.loadingN': 'Loading ({done}/{total})…',
    'url.paste': 'Paste',
    'clip.found': 'YouTube link on the clipboard:',
    'clip.load': 'Load',
    'clip.dismiss': 'Dismiss',
    'clip.denied': 'The browser does not allow reading the clipboard. Paste it manually (Ctrl+V).',

    'sel.playlistOffer': 'Load the full playlist →',
    'sel.videos': '{n} videos',
    'sel.truncated': '(first {n} of {total})',
    'sel.links': '{n} links',
    'sel.duration': 'Length: {d}',
    'sel.count': '{n} of {total} selected',

    'mode.label': 'Mode',
    'mode.video': 'Video (MP4)',
    'mode.audio': 'Audio only',
    'quality': 'Resolution',
    'quality.best': 'Best available',
    'format': 'Format',

    'subs.enable': 'Download subtitles',
    'subs.langs': 'Languages',
    'subs.auto': 'Include auto-generated subtitles',
    'subs.embed': 'Embed in the video (otherwise a separate .srt file)',
    'subs.available': 'Subtitles uploaded for this video: {list}',
    'subs.none': 'No uploaded subtitles for this video – only auto-generated ones may exist.',

    'cut.enable': 'Trim (download only a section)',
    'cut.start': 'Start',
    'cut.end': 'End',
    'cut.hint': 'Format: min:sec (e.g. 1:30) or h:min:sec. Leave empty for the very start / end.',
    'cut.invalid': 'Invalid time.',
    'cut.order': 'The start must be before the end.',
    'cut.tooLong': 'The time is beyond the video length ({d}).',
    'cut.badge': 'trimmed: {from}–{to}',

    'download': 'Download',
    'downloadN': 'Download ({n})',

    'jobs.title': 'Downloads',
    'jobs.saveAll': 'Save all',
    'jobs.clear': 'Clear finished',
    'jobs.running': '{n} running',
    'jobs.queued': '{n} queued',
    'jobs.done': '{n} done',
    'jobs.failed': '{n} failed',
    'status.queued': 'Queued',
    'status.downloading': 'Downloading…',
    'status.processing': 'Processing…',
    'status.done': 'Done',
    'status.error': 'Error',
    'status.canceled': 'Canceled',
    'job.queuedInfo': 'Starts as soon as a slot is free.',
    'job.left': 'left: {eta}',
    'job.processingInfo': 'Merging / converting with FFmpeg…',
    'job.save': 'Save',
    'job.subtitle': 'Subtitle ({lang})',
    'job.cancel': 'Cancel',
    'job.remove': 'Remove from list',
    'job.warning': 'Warning: {msg}',

    'history.title': 'History',
    'history.note': 'History only keeps links; files are deleted from the server after 1 hour.',
    'history.clear': 'Clear history',
    'history.empty': 'No downloads yet.',
    'history.load': 'Load',
    'history.confirm': 'Clear the whole history?',
    'history.best': 'best',

    'missing.prefix': 'Missing component:',
    'missing.ytdlp': '<b>yt-dlp</b> (restart the app with an internet connection)',
    'missing.ffmpeg': '<b>FFmpeg</b> (add it to PATH or put ffmpeg.exe next to the exe)',

    'err.connect': 'Could not connect to the server: {msg}',
    'err.http': 'Error (HTTP {status})',
    'err.INVALID_URL': 'Invalid YouTube link.',
    'err.NO_YTDLP': 'yt-dlp is not available.',
    'err.NO_ITEMS': 'Nothing valid to download.',
    'err.FILE_GONE': 'File not found (it may have been deleted already).',
    'err.PLAYLIST_EMPTY': 'No downloadable videos in this list.',
    'err.NO_OUTPUT': 'The download finished but no output file was found.',
    'err.YTDLP_START': 'Could not start yt-dlp.',
    'err.BAD_CUT': 'Invalid trim times.',

    'sample.title': 'Sample video',
    'sample.uploader': 'Channel',
  },
};

// Fájlnév-sablon tokenek nyelvenként (a szerver mindkettőt érti).
const TEMPLATE_TOKENS = {
  hu: ['{cím}', '{feltöltő}', '{dátum}', '{sorszám}', '{azonosító}'],
  en: ['{title}', '{uploader}', '{date}', '{index}', '{id}'],
};

const I18N = {
  lang: 'hu',
  locale() {
    return this.lang === 'en' ? 'en-GB' : 'hu-HU';
  },
  t(key, vars = {}) {
    const str = (MESSAGES[this.lang] && MESSAGES[this.lang][key]) ?? MESSAGES.hu[key] ?? key;
    return str.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
  },
  has(key) {
    return key in (MESSAGES[this.lang] || {});
  },
  tokens() {
    return TEMPLATE_TOKENS[this.lang];
  },
  // a sablon tokenjeinek átírása a másik nyelvre (pl. {cím} → {title})
  convertTemplate(template, from, to) {
    let t = template;
    TEMPLATE_TOKENS[from].forEach((tok, i) => { t = t.split(tok).join(TEMPLATE_TOKENS[to][i]); });
    return t;
  },
  // data-i18n* attribútumokkal jelölt elemek fordítása
  apply(root = document) {
    document.documentElement.lang = this.lang;
    root.querySelectorAll('[data-i18n]').forEach((n) => { n.textContent = this.t(n.dataset.i18n); });
    root.querySelectorAll('[data-i18n-placeholder]').forEach((n) => { n.placeholder = this.t(n.dataset.i18nPlaceholder); });
    root.querySelectorAll('[data-i18n-title]').forEach((n) => { n.title = this.t(n.dataset.i18nTitle); });
    root.querySelectorAll('[data-i18n-aria]').forEach((n) => { n.setAttribute('aria-label', this.t(n.dataset.i18nAria)); });
    document.title = this.t('app.title');
  },
};

window.I18N = I18N;
