<h1 align="center">
  <a href="https://aijacob.github.io/uncrinkle/">
    <img src="https://raw.githubusercontent.com/aijacob/uncrinkle/main/assets/logo.svg" alt="uncrinkle: turn phone photos into clean, flat PDF scans" width="380">
  </a>
</h1>

<h3 align="center">Turn crooked phone photos of paper into clean, flat PDF scans.</h3>

<p align="center">
  <a href="https://github.com/aijacob/uncrinkle/actions/workflows/test.yml"><img src="https://github.com/aijacob/uncrinkle/actions/workflows/test.yml/badge.svg?branch=main" alt="Test status"></a>
  <a href="https://www.npmjs.com/package/uncrinkle"><img src="https://img.shields.io/npm/v/uncrinkle?color=1f5a4d" alt="npm version"></a>
  <a href="https://github.com/aijacob/uncrinkle/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-Apache_2.0-1f5a4d" alt="Apache 2.0 licence"></a>
  <img src="https://img.shields.io/badge/uploads-none-1f5a4d" alt="Nothing is uploaded">
  <img src="https://img.shields.io/badge/web_app-one_HTML_file-1f5a4d" alt="The web app is one HTML file">
</p>

<p align="center">
  <a href="https://aijacob.github.io/uncrinkle/"><b>Open the web app</b></a> &nbsp;|&nbsp;
  <a href="#use-it">Use it</a> &nbsp;|&nbsp;
  <a href="#four-looks">Four looks</a> &nbsp;|&nbsp;
  <a href="#does-it-work">Results</a> &nbsp;|&nbsp;
  <a href="#how-it-works">How it works</a> &nbsp;|&nbsp;
  <a href="#questions">Questions</a>
</p>

![Phone photos of a book, a yellow page and a receipt flatten into clean white scans](https://raw.githubusercontent.com/aijacob/uncrinkle/main/assets/demo.gif)

**uncrinkle is a free, open source document scanner that runs on your own device.** Give it a photo of a contract, a receipt, handwritten notes or a page from a book. It finds the paper, corrects the angle, flattens the curl, removes the shadow and saves a small PDF.

- **Private.** No upload, no account, no watermark. The web app's own security policy blocks it from sending data anywhere.
- **Small.** One HTML file under 400 KB. There is no AI model to download, and a saved copy works offline.
- **Flattens curled pages,** not only tilted ones, so book pages come out straight.
- **Three ways to use it:** in the browser, in a terminal or from your own JavaScript.

## Use it

### In the browser

Open **[aijacob.github.io/uncrinkle](https://aijacob.github.io/uncrinkle/)** on a phone or computer, add your photos and press Save PDF. Press **Crop** to trim a page by hand: drag any of its four sides or corners. To keep a copy that works offline, download [`docs/index.html`](https://github.com/aijacob/uncrinkle/blob/main/docs/index.html) and double-click it.

### In a terminal

Needs [Node.js](https://nodejs.org) 22 or newer. There is nothing to install first.

```bash
npx uncrinkle page.jpg                   # makes page.pdf
npx uncrinkle 1.jpg 2.jpg -o notes.pdf   # several photos, one PDF
npx uncrinkle ./receipts --separate      # one PDF for each photo in a folder
npx uncrinkle page.jpg --look bw         # black and white, smallest file
npx uncrinkle page.jpg --crop 5,0,10,0   # cut 5% off the top and 10% off the bottom
```

`npx uncrinkle --help` lists the rest. Your photos are never changed, and existing files are kept unless you add `--force`.

### In your code

```bash
npm install uncrinkle
```

```js
import { readFile, writeFile } from 'node:fs/promises';
import { uncrinkle, encodePage, writePdf } from 'uncrinkle';
import { decodeImage, encodeJpeg } from 'uncrinkle/node';

const { img, focal } = decodeImage(await readFile('page.jpg'));
const { image } = uncrinkle(img, { look: 'clean', focal });
await writeFile('page.pdf', writePdf([await encodePage(image, { jpeg: encodeJpeg })]));
```

`uncrinkle()` takes anything shaped like a browser `ImageData`, so the same call works in a web page.

### With a coding agent

Copy [`skills/uncrinkle`](https://github.com/aijacob/uncrinkle/tree/main/skills/uncrinkle) into your agent's skills folder, then ask it to scan a folder of photos.

## Four looks

![The same recipe as a phone photo and in the four looks: clean, gray, black and white, and flattened only](https://raw.githubusercontent.com/aijacob/uncrinkle/main/assets/looks.png)

| Look | What you get | PDF size, from a 2.1 MB photo |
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

These are rendered photos, so real ones will vary. [`bench/`](https://github.com/aijacob/uncrinkle/tree/main/bench) has the scripts to repeat it.

On two real photos of a curled cookbook, the raw photos score 58% and 69%, and `--look gray` scores about 99% on both.

An 8 megapixel photo takes about 3 seconds on a two-core machine, and a 48 megapixel one about 7.

## How it compares

Two well-known open source tools each solve part of this problem:

| | uncrinkle | [page_dewarp](https://github.com/mzucker/page_dewarp) | [noteshrink](https://github.com/mzucker/noteshrink) |
|---|:---:|:---:|:---:|
| Finds the page in the photo | Yes | No | No |
| Corrects the camera angle | Yes | Yes | No |
| Flattens curled pages | Yes | Yes, from the lines of text | No |
| Works on pages without much text | Yes | No | Yes |
| Keeps ink colours | Yes | No | Yes |
| Runs in a browser | Yes | No | No |
| Needs | A browser, or Node.js | Python, OpenCV, SciPy | Python, SciPy, ImageMagick |

page_dewarp is excellent at curved book text: it also scores 99% on the two cookbook photos.

## How it works

1. **Find the paper.** It looks for four edges with paper on one side and something else on the other, then follows each edge as it really bends.
2. **Work out the camera.** Opposite sides of a sheet are parallel, which is enough to recover the viewing angle and the true shape. That is how an A4 page comes out as A4.
3. **Unroll the curl.** The bent edges give the sheet's cross section in 3D. Rolling it out keeps letter widths even near a book's spine.
4. **Level the lines.** Rows of writing are straightened together to fix what the edges could not show.
5. **Even out the light.** It estimates how blank paper would look at every point and divides that away, which removes shadows and yellow light but keeps pen colours and pictures.
6. **Pack it small.** Black and white pages use fax compression, most others a 16-colour palette, and pages with pictures use JPEG.

It is plain JavaScript in [`src/`](https://github.com/aijacob/uncrinkle/tree/main/src), about 1,300 lines. The command line version has one dependency, to read JPEG files.

## What it won't do

- **Iron out sharp folds or crumpled balls of paper.** It fixes tilt, curl and gentle waves. Hard creases stay visible.
- **Split a two-page spread.** Photograph one page at a time.
- **Make the PDF searchable.** Run the result through [OCRmyPDF](https://github.com/ocrmypdf/OCRmyPDF) for that.
- **Always know which way is up.** Upside-down pages are turned for English and languages with a similar mix of tall letters. For others it leaves the page alone: press Turn, or use `--turn 180`.
- **Open HEIC in every browser.** Safari can. The command line reads JPEG and PNG.

If it picks the wrong edges, press **Move corners** and drag the sides and corners into place, or pass `--corners`.

## Questions

### How do I turn a phone photo into a PDF without uploading it?

Open [the web app](https://aijacob.github.io/uncrinkle/), choose your photos and press Save PDF. The work is done by your own browser. The page has a security policy that blocks it from sending data anywhere, and a saved copy works with no internet.

### How do I remove a shadow from a photo of a document?

Add the photo and leave the look on Clean. uncrinkle works out how bright blank paper should be at every point of the page and evens it out, so shadows and yellow light go while pen colours stay.

### Can it flatten a curved book page?

Yes. It follows the bent edges of the page and the lines of writing, then rolls the page out flat. Photograph one page at a time. Sharp creases stay visible.

### Is it a free CamScanner alternative?

For turning photos into clean PDFs, yes. There is no account, watermark, page limit or subscription. It does not have cloud storage, signing or text recognition.

### Does it help text recognition (OCR)?

Yes. On 24 rendered test photos, Tesseract read 29% of the words from the raw photo and 99.8% after uncrinkle. It does not add a text layer itself, so pair it with a tool such as [OCRmyPDF](https://github.com/ocrmypdf/OCRmyPDF).

### Which photos does it open?

JPEG, PNG and WebP, and HEIC in Safari. The command line version reads JPEG and PNG.

## Contributing

A photo it gets wrong is the most useful thing you can send. [Open an issue](https://github.com/aijacob/uncrinkle/issues) and attach it, as long as it has nothing private on it.

```bash
npm install
npm test
npm run build:page   # writes docs/index.html
```

## Credits

Matt Zucker's write-ups on [page dewarping](https://mzucker.github.io/2016/08/15/page-dewarping.html) and [cleaning up notes](https://mzucker.github.io/2016/09/20/noteshrink.html) showed how far simple maths can go. The code here is written from scratch. The cookbook photo is his, under the MIT licence. The typeface is [Atkinson Hyperlegible Next](https://github.com/googlefonts/atkinson-hyperlegible-next), under the Open Font License.

[Apache 2.0 licence](https://github.com/aijacob/uncrinkle/blob/main/LICENSE). Made by [Athul Iyju Jacob](https://athuliyjujacob.com).

**Using uncrinkle in your own project?** If you share it or something built on it, keep the [NOTICE](https://github.com/aijacob/uncrinkle/blob/main/NOTICE) file with it, as the licence asks. A visible credit is optional and always welcome:

```md
[![Made with uncrinkle](https://img.shields.io/badge/made_with-uncrinkle-1f5a4d)](https://github.com/aijacob/uncrinkle)
```
