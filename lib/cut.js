// Vágási időpontok (pl. "90", "1:30", "1:02:03.5") feldolgozása másodpercekre.

function parseTime(str) {
  const s = String(str ?? '').trim();
  if (!s) return null;
  if (!/^\d+(:\d{1,2}){0,2}(\.\d+)?$/.test(s)) return NaN;
  const parts = s.split(':').map(Number);
  if (parts.slice(1).some((p) => p >= 60)) return NaN;
  return parts.reduce((acc, p) => acc * 60 + p, 0);
}

/**
 * @returns {null | {start:number, end:number|null}} null, ha nincs vágás
 * @throws {Error} code = 'BAD_CUT' érvénytelen bemenetnél
 */
function normalizeCut(input) {
  if (!input || !input.enabled) return null;
  const start = parseTime(input.start);
  const end = parseTime(input.end);
  const bad = Number.isNaN(start) || Number.isNaN(end) || (start != null && end != null && start >= end);
  if (bad) {
    const err = new Error('Érvénytelen vágási időpontok.');
    err.code = 'BAD_CUT';
    throw err;
  }
  if (start == null && end == null) return null; // nincs mit vágni
  return { start: start || 0, end };
}

module.exports = { parseTime, normalizeCut };
