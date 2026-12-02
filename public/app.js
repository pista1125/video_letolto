const $ = (sel) => document.querySelector(sel);

const els = {
  form: $('#urlForm'),
  url: $('#url'),
  fetchBtn: $('#fetchBtn'),
  error: $('#error'),
  details: $('#details'),
  thumb: $('#thumb'),
  title: $('#title'),
  meta: $('#meta'),
  quality: $('#quality'),
  qualityField: $('#qualityField'),
  audioField: $('#audioField'),
  audioFormat: $('#audioFormat'),
  downloadBtn: $('#downloadBtn'),
  jobs: $('#jobs'),
  jobTpl: $('#jobTpl'),
};

let current = null; // { url, title }

const STATUS_TEXT = {
  downloading: 'Letöltés…',
  processing: 'Feldolgozás…',
  done: 'Kész',
  error: 'Hiba',
};

function showError(msg) {
  els.error.textContent = msg;
  els.error.hidden = !msg;
}

function formatDuration(sec) {
  if (!sec) return '';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  const mmss = `${String(m).padStart(h ? 2 : 1, '0')}:${String(s).padStart(2, '0')}`;
  return h ? `${h}:${mmss}` : mmss;
}

function qualityLabel(h) {
  return { 2160: '4K (2160p)', 1440: '1440p', 1080: '1080p', 720: '720p', 480: '480p', 360: '360p' }[h] || `${h}p`;
}

function fillQualities(heights) {
  const steps = [2160, 1440, 1080, 720, 480, 360];
  const max = heights[0] || 0;
  els.quality.innerHTML = '';
  els.quality.append(new Option('Legjobb elérhető', 'best'));
  for (const h of steps) if (h <= max) els.quality.append(new Option(qualityLabel(h), String(h)));
}

function currentMode() {
  return document.querySelector('input[name=mode]:checked').value;
}

document.querySelectorAll('input[name=mode]').forEach((r) =>
  r.addEventListener('change', () => {
    const audio = currentMode() === 'audio';
    els.qualityField.hidden = audio;
    els.audioField.hidden = !audio;
  })
);

els.form.addEventListener('submit', async (e) => {
  e.preventDefault();
  showError('');
  els.details.hidden = true;
  els.fetchBtn.disabled = true;
  els.fetchBtn.textContent = 'Betöltés…';
  try {
    const url = els.url.value.trim();
    const res = await fetch(`/api/info?url=${encodeURIComponent(url)}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Nem sikerült lekérni a videó adatait.');

    current = { url, title: data.title };
    els.thumb.src = data.thumbnail || '';
    els.title.textContent = data.title;
    els.meta.textContent = [data.uploader, formatDuration(data.duration)].filter(Boolean).join(' · ');
    fillQualities(data.heights || []);
    els.details.hidden = false;
  } catch (err) {
    showError(err.message);
  } finally {
    els.fetchBtn.disabled = false;
    els.fetchBtn.textContent = 'Betöltés';
  }
});

els.downloadBtn.addEventListener('click', async () => {
  if (!current) return;
  showError('');
  els.downloadBtn.disabled = true;
  try {
    const res = await fetch('/api/download', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        url: current.url,
        title: current.title,
        mode: currentMode(),
        quality: els.quality.value,
        audioFormat: els.audioFormat.value,
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Nem sikerült elindítani a letöltést.');
    trackJob(data.id, current.title);
  } catch (err) {
    showError(err.message);
  } finally {
    els.downloadBtn.disabled = false;
  }
});

function trackJob(id, title) {
  const node = els.jobTpl.content.firstElementChild.cloneNode(true);
  const q = (s) => node.querySelector(s);
  q('.job-title').textContent = title || 'Letöltés';
  els.jobs.prepend(node);

  const es = new EventSource(`/api/progress/${id}`);
  es.onmessage = (ev) => {
    const job = JSON.parse(ev.data);
    node.className = `card job ${job.status}`;
    q('.job-status').textContent = STATUS_TEXT[job.status] || job.status;
    q('.fill').style.width = `${job.status === 'processing' ? 100 : job.percent}%`;

    if (job.status === 'downloading') {
      q('.job-info').textContent = [`${job.percent.toFixed(1)}%`, job.speed, job.eta && `hátra: ${job.eta}`]
        .filter(Boolean).join(' · ');
    } else if (job.status === 'processing') {
      q('.job-info').textContent = 'Összefűzés / átalakítás FFmpeg-gel…';
    } else if (job.status === 'done') {
      q('.job-info').textContent = job.fileName;
      const save = q('.job-save');
      save.href = `/api/file/${id}`;
      save.hidden = false;
      save.click(); // automatikus mentés a böngésző letöltéseibe
      es.close();
    } else if (job.status === 'error') {
      q('.job-info').textContent = job.error;
      es.close();
    }
  };
  es.onerror = () => {
    if (!node.classList.contains('done') && !node.classList.contains('error')) {
      node.className = 'card job error';
      q('.job-status').textContent = STATUS_TEXT.error;
      q('.job-info').textContent = 'Megszakadt a kapcsolat a szerverrel.';
    }
    es.close();
  };
}

fetch('/api/status')
  .then((r) => r.json())
  .then((s) => {
    const missing = [];
    if (!s.ytdlp) missing.push('<b>yt-dlp</b> (indítsd újra az alkalmazást internetkapcsolattal)');
    if (!s.ffmpeg) missing.push('<b>FFmpeg</b> (tedd a PATH-ra, vagy az exe mellé: ffmpeg.exe)');
    if (!missing.length) return;
    const box = $('#setupWarning');
    box.innerHTML = `Hiányzó összetevő: ${missing.join(', ')}`;
    box.hidden = false;
  })
  .catch(() => {});
