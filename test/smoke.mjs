import assert from "node:assert/strict";
import { copyFile, readFile, rm } from "node:fs/promises";

const wasmBinary = new Uint8Array(
  await readFile(new URL("../_site/libheif/libheif.wasm", import.meta.url)),
);

// The generated libheif.js is an ES module. Load a temporary .mjs copy so the
// repository does not need a package.json with "type": "module", which breaks
// Emscripten's autoconf run tests during the build.
const source = new URL("../_site/libheif/libheif.js", import.meta.url);
const temporary = new URL(
  "../_site/libheif/libheif.smoke-test.mjs",
  import.meta.url,
);

await copyFile(source, temporary);

let createLibheif;
try {
  ({ default: createLibheif } = await import(temporary.href));
} finally {
  await rm(temporary, { force: true });
}

assert.equal(
  typeof createLibheif,
  "function",
  "libheif.js has no default export",
);

const module = await createLibheif({ wasmBinary });

const version = module.heif_get_version();
assert.match(version, /^\d+\.\d+\.\d+/, "unexpected libheif version");
assert.equal(typeof module.HeifDecoder, "function", "HeifDecoder is missing");
assert.equal(typeof module.HeifImage, "function", "HeifImage is missing");

console.log(`libheif ${version}`);

const decoder = new module.HeifDecoder();

async function decodeFixture(name) {
  const bytes = new Uint8Array(
    await readFile(new URL(`./fixtures/${name}`, import.meta.url)),
  );
  const images = decoder.decode(bytes);

  assert.ok(images.length > 0, `${name}: no images decoded`);

  const image = images.find((candidate) => candidate.is_primary()) || images[0];
  const width = image.get_width();
  const height = image.get_height();
  const hasAlpha = image.has_alpha_channel();

  try {
    const pixels = new Uint8ClampedArray(width * height * 4);
    const output = await new Promise((resolve, reject) => {
      image.display({ data: pixels, width, height }, (result) =>
        result ? resolve(result) : reject(new Error(`${name}: display failed`)),
      );
    });

    return {
      width: output.width || width,
      height: output.height || height,
      data: output.data,
      hasAlpha,
    };
  } finally {
    for (const candidate of images) {
      try {
        candidate.free();
      } catch {
        // Already released; nothing to do in the smoke test.
      }
    }
  }
}

const sample = await decodeFixture("sample.heic");
assert.equal(sample.width, 800, "sample width");
assert.equal(sample.height, 600, "sample height");
assert.equal(sample.data.length, sample.width * sample.height * 4, "sample RGBA size");
assert.ok(sample.data.some((value) => value !== 0), "sample decoded to all zeros");
console.log(`ok  sample.heic ${sample.width}x${sample.height}`);

const rotated = await decodeFixture("sample-rotated.heic");
assert.equal(rotated.width, 600, "rotated width");
assert.equal(rotated.height, 800, "rotated height");
assert.ok(rotated.data.some((value) => value !== 0), "rotated decoded to all zeros");
console.log(`ok  sample-rotated.heic ${rotated.width}x${rotated.height}`);

const alpha = await decodeFixture("sample-alpha.heic");
assert.equal(alpha.width, 800, "alpha width");
assert.equal(alpha.height, 600, "alpha height");
assert.equal(alpha.hasAlpha, true, "alpha channel not detected");

const alphaAt = (x, y) => alpha.data[(y * alpha.width + x) * 4 + 3];
assert.equal(alphaAt(20, 20), 0, "transparent corner is not transparent");
assert.equal(alphaAt(400, 300), 255, "opaque center is not opaque");
console.log(`ok  sample-alpha.heic ${alpha.width}x${alpha.height} (alpha)`);

console.log("Smoke test passed.");
