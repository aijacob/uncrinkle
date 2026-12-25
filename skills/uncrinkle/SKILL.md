---
name: uncrinkle
description: Turn phone photos of paper (documents, receipts, notes, book pages) into flat, clean, small PDFs on this computer. Use when someone wants photos scanned, straightened, cropped to the page, freed of shadows, or merged into one PDF, or when text recognition fails on a crooked photo.
---

# uncrinkle

Needs Node.js 22 or newer. Reads JPEG and PNG. Never changes the original photos and uploads nothing.

1. Pick the command.
   - One photo: `npx -y uncrinkle page.jpg`
   - Several photos into one PDF, in the order given: `npx -y uncrinkle a.jpg b.jpg -o out.pdf`
   - A folder, sorted by name, into one PDF: `npx -y uncrinkle ./folder -o out.pdf`. Add `--separate` for one PDF each.
2. Pick a look: `clean` (default), `gray` (best before text recognition), `bw` (smallest), `photo` (flatten only).
3. Add `--json` and read the result for each file:
   - `pageFound: false` means the whole photo was used. Look at the photo. If a page is visible, find its corners in pixels and rerun with `--corners "x,y x,y x,y x,y"`, clockwise from top left.
   - To trim edges off the flat page, add `--crop top,right,bottom,left` in percent, for example `--crop 5,0,10,0`.
   - `turned` is how far it was rotated. If the result is sideways or upside down, rerun with `--turn 90`, `180` or `270`.
4. Look at the output before saying it is done. For text recognition use `--png --look gray`.

Existing files are kept: a new name such as `page-2.pdf` is used unless `--force` is given. Only use `--force` when the person agrees.

It fixes tilt, curl, gentle waves and shadows. It does not remove sharp creases, split two-page spreads or add a text layer. HEIC photos need converting to JPEG first.
