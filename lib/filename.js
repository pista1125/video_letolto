// A felhasználói fájlnév-sablon ({cím}, {feltöltő}, … vagy angolul {title}, {uploader}, …)
// átalakítása yt-dlp kimeneti sablonná. Csak a felsorolt tokenek kerülnek értelmezésre;
// minden más szöveg szó szerint marad.

const FIELDS = {
  title: '%(title).150B',
  uploader: '%(uploader,channel|Ismeretlen).80B',
  date: '%(upload_date>%Y-%m-%d|)s',
  id: '%(id)s',
};

// token → mező (a sorszám külön kezelendő, mert azt a kliens adja)
const TOKENS = {
  '{cím}': 'title', '{title}': 'title',
  '{feltöltő}': 'uploader', '{uploader}': 'uploader',
  '{dátum}': 'date', '{date}': 'date',
  '{azonosító}': 'id', '{id}': 'id',
};
const INDEX_TOKENS = ['{sorszám}', '{index}'];

function toOutputTemplate(template, index) {
  let t = String(template || '').slice(0, 200);
  // útvonal-elválasztók és vezérlőkarakterek tiltása (ne lehessen mappát váltani)
  t = t.replace(/[\\/:*?"<>|\x00-\x1f]/g, '');
  const known = [...Object.keys(TOKENS), ...INDEX_TOKENS];
  if (!known.some((k) => t.includes(k))) t = '{title}';

  t = t.replace(/%/g, '%%');
  for (const [token, field] of Object.entries(TOKENS)) t = t.split(token).join(FIELDS[field]);
  const idx = Number.isInteger(index) && index > 0 ? String(index).padStart(3, '0') : '';
  for (const token of INDEX_TOKENS) t = t.split(token).join(idx);

  t = t.replace(/^[\s.\-_]+/, '').trim();
  if (!t) t = FIELDS.title;
  return `${t}.%(ext)s`;
}

module.exports = { toOutputTemplate };
