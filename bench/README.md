# Repeating the results

```bash
pip install numpy scipy opencv-python pillow      # and install Tesseract
python3 bench/make_photos.py bench/out/photos
node bench/run.js bench/out/photos bench/out/clean clean
python3 bench/score.py bench/out/photos bench/out/clean
```

`make_photos.py` renders 24 photos of pages with known text and random tilt, curl, shadow and background. `score.py` runs Tesseract on each image and prints the share of words read correctly. Numbers in the README are from Tesseract 5.3.4 with its default page mode.

The cookbook scores compare Tesseract's output with a transcript corrected by hand. The two photos are in the [page_dewarp](https://github.com/mzucker/page_dewarp/tree/master/example_input) repository.
