// Önálló futtatható fájl készítése Node "Single Executable Application" (SEA) segítségével.
// Futtatás: npm run build   → dist/VideoLetolto.exe
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const esbuild = require('esbuild');

const ROOT = path.join(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const isWin = process.platform === 'win32';
const OUT_EXE = path.join(DIST, isWin ? 'VideoLetolto.exe' : 'VideoLetolto');

function listFiles(dir, base = dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    return e.isDirectory() ? listFiles(full, base) : [path.relative(base, full).split(path.sep).join('/')];
  });
}

(async () => {
  fs.rmSync(DIST, { recursive: true, force: true });
  fs.mkdirSync(DIST, { recursive: true });

  console.log('1/4  Kód csomagolása (esbuild)…');
  await esbuild.build({
    entryPoints: [path.join(ROOT, 'server.js')],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: `node${process.versions.node.split('.')[0]}`,
    outfile: path.join(DIST, 'bundle.js'),
    logLevel: 'warning',
  });

  console.log('2/4  Felület fájljainak beágyazása…');
  const publicFiles = listFiles(path.join(ROOT, 'public'));
  const manifestPath = path.join(DIST, 'manifest.json');
  fs.writeFileSync(manifestPath, JSON.stringify(publicFiles));
  const assets = { 'manifest.json': manifestPath };
  for (const rel of publicFiles) assets[`public/${rel}`] = path.join(ROOT, 'public', rel);

  const seaConfig = {
    main: path.join(DIST, 'bundle.js'),
    output: path.join(DIST, 'sea-prep.blob'),
    disableExperimentalSEAWarning: true,
    useCodeCache: false,
    assets,
  };
  const seaConfigPath = path.join(DIST, 'sea-config.json');
  fs.writeFileSync(seaConfigPath, JSON.stringify(seaConfig, null, 2));
  execFileSync(process.execPath, ['--experimental-sea-config', seaConfigPath], { stdio: 'inherit' });

  console.log('3/4  Node futtatókörnyezet másolása…');
  fs.copyFileSync(process.execPath, OUT_EXE);

  console.log('4/4  Alkalmazás beinjektálása (postject)…');
  const postject = path.join(ROOT, 'node_modules', 'postject', 'dist', 'cli.js');
  const args = [
    postject, OUT_EXE, 'NODE_SEA_BLOB', seaConfig.output,
    '--sentinel-fuse', 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2',
  ];
  if (process.platform === 'darwin') args.push('--macho-segment-name', 'NODE_SEA');
  execFileSync(process.execPath, args, { stdio: 'inherit' });

  for (const f of ['bundle.js', 'manifest.json', 'sea-config.json', 'sea-prep.blob']) fs.rmSync(path.join(DIST, f));

  const mb = (fs.statSync(OUT_EXE).size / 1024 / 1024).toFixed(1);
  console.log(`\nKész: ${OUT_EXE} (${mb} MB)`);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
