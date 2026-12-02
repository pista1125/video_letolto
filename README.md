# Videó letöltő

Böngészőben futó YouTube videó- és hangletöltő. A háttérben a [yt-dlp](https://github.com/yt-dlp/yt-dlp) és az [FFmpeg](https://ffmpeg.org) dolgozik.

## Követelmények

- Node.js 18+
- FFmpeg (a PATH-on, vagy `bin/ffmpeg.exe`)

## Fejlesztői indítás

```bash
npm install
npm start       # elindítja a szervert és megnyitja a böngészőt (http://127.0.0.1:3000)
```

Első indításkor a yt-dlp automatikusan letöltődik a `bin/` mappába, és hetente magától frissül.
Kézi frissítés: `npm run setup`.

## Exe készítése

```bash
npm run build   # → dist/VideoLetolto.exe
```

Az exe önállóan fut, nem kell hozzá Node.js. Dupla kattintásra elindul a szerver, és megnyílik a böngésző;
a konzolablak bezárása leállítja az alkalmazást. Az exe adatai a `%LOCALAPPDATA%\VideoLetolto` mappába kerülnek
(yt-dlp, ideiglenes letöltések).

- **FFmpeg:** a PATH-on vagy az exe mellett (`ffmpeg.exe` + `ffprobe.exe`) kell lennie.
- **JS-futtató:** a yt-dlp-nek a YouTube-hoz Node.js vagy Deno kell. Ha a gépen nincs Node.js, az exe első indításkor letölti a Denót.
- Az exe nincs aláírva, ezért a Windows SmartScreen figyelmeztethet („További információ” → „Futtatás mindenképp”).

Környezeti változók: `PORT` (alapértelmezés: 3000), `HOST` (alapértelmezés: 127.0.0.1), `NO_OPEN=1` (ne nyissa meg a böngészőt).

## Funkciók

- Videó MP4-ben, választható felbontással (360p – 4K)
- Csak hang: MP3, M4A vagy Opus, beágyazott metaadatokkal és borítóképpel
- Lejátszási listák és csatornák (max. 300 videó), kijelölhető elemekkel
- Több link egyszerre (soronként egy)
- Letöltési sor állítható párhuzamossággal, megszakítással
- Feliratok: a videóba ágyazva vagy külön `.srt` fájlként, gépi feliratokkal is
- Vágás: csak egy részlet letöltése (kezdő- és végpont, pl. `1:30` – `2:45`)
- Fájlnév-sablon: `{cím}`, `{feltöltő}`, `{dátum}`, `{sorszám}`, `{azonosító}` (angolul: `{title}`, `{uploader}`, `{date}`, `{index}`, `{id}`)
- Magyar és angol felület; rendszer szerinti, világos vagy sötét téma
- Vágólap-figyelés (felajánlja a vágólapra másolt YouTube-linket) és „Beillesztés” gomb
- yt-dlp verzió kijelzése és frissítése a beállításokból
- Letöltési előzmények; a beállítások megmaradnak (`settings.json`, `history.json` az adatmappában)
- Élő folyamatjelző; a kész fájlt a böngésző menti le (automatikusan vagy gombbal)
- A szerveren tárolt ideiglenes fájlok 1 óra után, illetve újraindításkor törlődnek

> Csak olyan tartalmat tölts le, amelyhez jogod van (saját feltöltés, szabad licenc, engedély).
