# Test fixtures

These HEIC/HEIF files are small synthetic images generated locally (FFmpeg test pattern, encoded with Apple's `sips`) specifically for the decoder smoke test. They contain no personal data.

- `sample.heic` — 800x600 baseline image.
- `sample-rotated.heic` — same image with a 90° `irot` rotation, expected output 600x800.
- `sample-alpha.heic` — 800x600 image with a transparent border and an opaque center.

`test/smoke.mjs` decodes all three from the staged `_site/libheif` build. It runs in CI before anything is deployed.
