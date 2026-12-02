// Letölti (vagy frissíti) a yt-dlp-t a bin/ mappába.
// Futtatás: npm run setup  — az alkalmazás indításkor magától is letölti, ha hiányzik.
const tools = require('../lib/tools');

tools.installYtDlp()
  .then((p) => console.log(`Kész: ${p}`))
  .catch((err) => {
    console.error('Hiba a letöltés közben:', err.message);
    process.exit(1);
  });
