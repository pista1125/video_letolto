// A felhasználói fájlnév-sablon ({cím}, {feltöltő}, …) átalakítása yt-dlp kimeneti sablonná.
// Csak a felsorolt tokenek kerülnek értelmezésre; minden más szöveg szó szerint marad.

const TOKENS = {
  '{cím}': '%(title).150B',
  '{feltöltő}': '%(uploader,channel|Ismeretlen).80B',
  '{dátum}': '%(upload_date>%Y-%m-%d|)s',
  '{azonosító}': '%(id)s',
};
const INDEX_TOKEN = '{sorszám}';

function toOutputTemplate(template, index) {
  let t = String(template || '').slice(0, 200);
  // útvonal-elválasztók és vezérlőkarakterek tiltása (ne lehessen mappát váltani)
  t = t.replace(/[\\/:*?"<>|\x00-\x1f]/g, '');
  if (!Object.keys(TOKENS).some((k) => t.includes(k)) && !t.includes(INDEX_TOKEN)) t = '{cím}';

  t = t.replace(/%/g, '%%');
  for (const [token, value] of Object.entries(TOKENS)) t = t.split(token).join(value);
  const idx = Number.isInteger(index) && index > 0 ? String(index).padStart(3, '0') : '';
  t = t.split(INDEX_TOKEN).join(idx);

  t = t.replace(/^[\s.\-_]+/, '').trim();
  if (!t) t = TOKENS['{cím}'];
  return `${t}.%(ext)s`;
}

module.exports = { toOutputTemplate, TOKENS, INDEX_TOKEN };
