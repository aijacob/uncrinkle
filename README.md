<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/aijacob/uncrinkle/main/assets/logo-dark.svg">
    <img src="https://raw.githubusercontent.com/aijacob/uncrinkle/main/assets/logo.svg" alt="uncrinkle" width="380">
  </picture>
</p>

<p align="center"><b>Flat, clean scans from crooked phone photos.</b><br>
Finds the paper, flattens the curl, takes out the shadow, saves a small PDF.</p>

<p align="center"><a href="https://aijacob.github.io/uncrinkle/"><b>Open it in your browser</b></a> &nbsp;·&nbsp; <code>npx uncrinkle page.jpg</code></p>

![Three phone photos of a book, a yellow page and a receipt flatten into clean white scans](https://raw.githubusercontent.com/aijacob/uncrinkle/main/assets/demo.gif)

You photograph a contract, a receipt or a page from a book. It comes out tilted, curled, yellow, and with your own shadow across it. Scanner apps fix that, and many want an account, a subscription or your documents on their server.

uncrinkle does it on your device. No account, no upload, no AI model to download. The whole web app is one HTML file under 400 KB, and its security policy blocks it from sending data anywhere.

## Use it

**In the browser.** Open [aijacob.github.io/uncrinkle](https://aijacob.github.io/uncrinkle/) on a phone or computer and add photos. To keep a copy that works offline, save [`docs/index.html`](docs/index.html) and double-click it.

**In a terminal.** Needs Node.js 22 or newer.

```bash
npx uncrinkle page.jpg                   # makes page.pdf
npx uncrinkle 1.jpg 2.jpg -o notes.pdf   # several photos, one PDF
npx uncrinkle ./receipts --separate      # one PDF for each photo in a folder
npx uncrinkle page.jpg --look bw         # black and white, smallest file
```

**In your code.**

```js
import { uncrinkle, encodePage, writePdf } from 'uncrinkle';
import { decodeImage, encodeJpeg } from 'uncrinkle/node';

const { img, focal } = decodeImage(await readFile('page.jpg'));
const { image, info } = uncrinkle(img, { look: 'clean', focal });
const pdf = writePdf([await encodePage(image, { jpeg: encodeJpeg })]);
```

`uncrinkle()` takes anything shaped like a browser `ImageData`, so the same call works in a web page.

**With a coding agent.** Copy [`skills/uncrinkle`](skills/uncrinkle) into your agent's skills folder, then ask it to scan a folder of photos.

## Looks

| Look | What you get | Cookbook page above, 2.1 MB photo |
|---|---|---|
| `clean` | White paper, ink and pictures keep their colour | 518 KB |
| `gray` | The same without colour. Best for text recognition | 467 KB |
| `bw` | Pure black and white | 58 KB |
| `photo` | Flattened only, colours untouched | 878 KB |

## Does it work?

I rendered 24 photos of pages with known text: tilted, curled, shadowed, on wood, tiles, dark and pale tables. Then I had [Tesseract](https://github.com/tesseract-ocr/tesseract) read them.

| | Words read correctly |
|---|---|
| Straight from the photo | 28.9% |
| After `uncrinkle --look clean` | 99.8% |
| After `uncrinkle --look gray` | 99.9% |
| After `uncrinkle --look bw` | 99.7% |

These are rendered photos, so real ones will vary. [`bench/`](bench) has the scripts to repeat it.

On two real photos of a curled cookbook, the raw photos score 58% and 69%, and `--look gray` scores about 99% on both. [page_dewarp](https://github.com/mzucker/page_dewarp) scores 99% on both too. It is excellent at curved book text, and uncrinkle adds page finding, colour, shadows, pages without text and a browser version.

An 8 megapixel photo takes about 3 seconds on a two-core machine, and a 48 megapixel one about 7.

## How it works

1. **Find the paper.** It looks for four edges with paper on one side and something else on the other, then follows each edge as it really bends.
2. **Work out the camera.** Opposite sides of a sheet are parallel, which is enough to recover the viewing angle and the true shape. That is how an A4 page comes out as A4.
3. **Unroll the curl.** The bent edges give the sheet's cross section in 3D. Rolling it out keeps letter widths even near a book's spine.
4. **Level the lines.** Rows of writing are straightened together to fix what the edges could not show.
5. **Even out the light.** It estimates how blank paper would look at every point and divides that away, which removes shadows and yellow light but keeps pen colours and pictures.
6. **Pack it small.** Black and white pages use fax compression, most others a 16-colour palette, and pages with pictures use JPEG.

It is plain JavaScript in [`src/`](src), about 1,300 lines. The command line version has one dependency, to read JPEG files.

## What it won't do

- **Iron out sharp folds or crumpled balls of paper.** It fixes tilt, curl and gentle waves. Hard creases stay visible.
- **Split a two-page spread.** Photograph one page at a time.
- **Make the PDF searchable.** Run the result through [OCRmyPDF](https://github.com/ocrmypdf/OCRmyPDF) for that.
- **Always know which way is up.** Upside-down pages are turned for English and languages with a similar mix of tall letters. For others it leaves the page alone: press Turn, or use `--turn 180`.
- **Open HEIC in every browser.** Safari can. The command line reads JPEG and PNG.

If it picks the wrong edges, press **Move corners** and drag them, or pass `--corners`.

## Contributing

A photo it gets wrong is the most useful thing you can send. [Open an issue](https://github.com/aijacob/uncrinkle/issues) and attach it, as long as it has nothing private on it.

```bash
npm install
npm test
npm run build   # writes docs/index.html
```

## Credits

Matt Zucker's write-ups on [page dewarping](https://mzucker.github.io/2016/08/15/page-dewarping.html) and [cleaning up notes](https://mzucker.github.io/2016/09/20/noteshrink.html) showed how far simple maths can go. The code here is written from scratch. The cookbook photo is his, under the MIT licence. The typeface is [Atkinson Hyperlegible Next](https://github.com/googlefonts/atkinson-hyperlegible-next), under the Open Font License.

MIT licence. Made by [Athul Iyju Jacob](https://athuliyjujacob.com).
