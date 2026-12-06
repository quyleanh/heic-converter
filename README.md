# HEIC Converter

A fast, private, browser-based **HEIC/HEIF to JPEG/PNG converter** powered by [libheif](https://github.com/strukturag/libheif) and WebAssembly.

**Live demo:** https://quyleanh.github.io/heic-converter/

[![Build site and deploy Pages](https://github.com/quyleanh/heic-converter/actions/workflows/pages.yml/badge.svg)](https://github.com/quyleanh/heic-converter/actions/workflows/pages.yml)

Images are decoded **locally in your browser**. The application does not need a conversion server and does not upload selected image files.

## Features

- HEIC / HEIF to JPEG
- HEIC / HEIF to PNG
- Batch file selection
- Drag and drop
- JPEG quality control
- Image preview with dimensions and file-size comparison
- Clear results or re-convert with different settings
- Transparent HEIC images stay transparent in PNG
- Transparent areas are flattened onto white when exporting JPEG
- Friendly messages for damaged, empty, or unsupported files
- Uses the primary image from multi-image HEIF files
- Light and dark theme
- Runs entirely in the browser
- No backend server required
- No image upload required
- Static hosting on GitHub Pages
- Open-source libheif HEIC decoder
- WebAssembly-based decoding
- Automatic build, sanity check, and deployment with GitHub Actions
- Automated libheif update pull requests with a decoder smoke test

## How it works

HEIC decoding is performed using `libheif`, compiled to WebAssembly using Emscripten. The build includes `libde265` for HEVC decoding.

```text
HEIC / HEIF file
       |
       v
File.arrayBuffer()
       |
       v
JavaScript Uint8Array
       |
       v
libheif.js + libheif.wasm
       |
       v
libde265 HEVC decoder
       |
       v
HeifDecoder / HeifImage
       |
       v
RGBA pixel data
       |
       v
HTML Canvas
    /      \
 JPEG      PNG
    \      /
     Download
```

The generated libheif JavaScript module provides the high-level `HeifDecoder` and `HeifImage` classes used by `app.js`.

## Privacy

HEIC Converter is designed so that selected images remain on the user's device.

The browser reads selected files using `File.arrayBuffer()` and passes the image data directly to the WebAssembly decoder. There is no image-upload API in this project.

The browser downloads the application itself, including:

```text
index.html
app.js
style.css
favicon.svg
libheif/libheif.js
libheif/libheif.wasm
```

Downloading the decoder is not the same as uploading the user's image.

> If you fork this project and add analytics, external scripts, APIs, cloud storage, or upload functionality, review those changes before continuing to claim that files never leave the user's device.

## Repository structure

```text
heic-converter/
├── index.html
├── app.js
├── style.css
├── favicon.svg
├── package.json
├── test/
│   ├── smoke.mjs
│   └── fixtures/
├── README.md
├── LICENSE
├── .gitignore
└── .github/
    ├── libheif-version
    ├── actions/
    │   └── build-site/
    │       └── action.yml
    └── workflows/
        ├── pages.yml
        └── libheif-update.yml
```

`.github/libheif-version` is the single source of truth for the libheif release used by the production build.

The repository does not contain the complete source for libheif, libde265, or Emscripten. They are obtained at build time by GitHub Actions.

## Build architecture

When deployment starts, GitHub Actions creates a temporary Linux runner and prepares approximately this environment:

```text
GitHub Actions runner
|
├── your repository
|   ├── index.html
|   ├── app.js
|   ├── style.css
|   └── favicon.svg
|
├── Emscripten SDK
|   ├── emcc
|   ├── em++
|   └── WebAssembly toolchain
|
└── upstream-libheif/
    ├── libheif source
    ├── headers
    ├── post.js
    ├── build-emscripten.sh
    └── libde265 build
```

After compilation, the GitHub Pages artifact contains only the files needed by the website:

```text
_site/
├── index.html
├── app.js
├── style.css
├── favicon.svg
└── libheif/
    ├── libheif.js
    └── libheif.wasm
```

The temporary build environment is discarded after the workflow finishes.

# Fork and deploy your own version

## 1. Fork the repository

Click **Fork** at the top of the GitHub repository.

Alternatively:

```bash
git clone https://github.com/quyleanh/heic-converter.git
cd heic-converter
```

## 2. Enable GitHub Pages

Open your fork and go to:

```text
Settings -> Pages
```

Under **Build and deployment**, select:

```text
Source: GitHub Actions
```

Do not use `Deploy from a branch`, because this project first needs GitHub Actions to compile libheif to WebAssembly.

The scheduled libheif update workflow is restricted to the canonical repository. In a fork, update `.github/libheif-version` manually, or remove the repository guard in `.github/workflows/libheif-update.yml`.

## 3. Run the workflow

The workflow is located at:

```text
.github/workflows/pages.yml
```

A push to `main` triggers it automatically. You can also open **Actions**, select the workflow, and choose **Run workflow**.

The first build can take several minutes because Emscripten, libde265, and libheif have to be prepared and compiled.

## 4. Open your site

If your GitHub username is `YOUR-USERNAME` and the repository is named `heic-converter`, the URL will normally be:

```text
https://YOUR-USERNAME.github.io/heic-converter/
```

For example:

```text
https://quyleanh.github.io/heic-converter/
```

## What GitHub Actions does

```text
Checkout repository
       |
       v
Read .github/libheif-version
       |
       v
Install Emscripten SDK
       |
       v
Clone pinned libheif release
       |
       v
Build libde265
       |
       v
Build libheif
       |
       v
Compile/link with Emscripten
       |
       v
libheif.js + libheif.wasm
       |
       v
Create _site/
       |
       v
Verify required artifacts + WASM magic bytes
       |
       v
Decode smoke test (normal, rotated, alpha)
       |
       v
Upload Pages artifact (main only)
       |
       v
Deploy GitHub Pages (main only)
```

Pull requests run the same build and smoke test, but never deploy. This means an incompatible libheif release cannot replace the live site: the deployment only happens after the build and decoder checks pass on `main`.

## Automated libheif updates

The live site uses a pinned libheif release. A separate scheduled workflow, `.github/workflows/libheif-update.yml`, checks upstream every Monday:

```text
Read pinned version
       |
       v
Ask GitHub for the latest libheif release
       |
       v
Same or older? ---- yes ----> stop
       |
       no
       v
Build candidate with Emscripten
       |
       v
Run decoder smoke test
       |
       v
Pass? ---- no ----> workflow fails, no PR, site unchanged
       |
       yes
       v
Open/update a pull request that bumps .github/libheif-version
```

The smoke test in `test/smoke.mjs` checks that the generated module still exposes `HeifDecoder`/`HeifImage` and decodes three synthetic fixtures:

- a normal 800x600 image,
- a 90°-rotated image that must decode to 600x800,
- an image with an alpha channel and known transparent/opaque pixels.

If upstream changes its Emscripten build process or JavaScript wrapper, the candidate build or smoke test fails before a pull request is opened. When the pull request is merged, `pages.yml` rebuilds and tests the new version again before deploying.

### Repository setting for update PRs

The scheduled workflow uses the repository's `GITHUB_TOKEN` to open pull requests. In the repository settings, enable:

```text
Settings -> Actions -> General -> Workflow permissions
[ ] Read and write permissions
[x] Allow GitHub Actions to create and approve pull requests
```

If that option is unavailable, use a fine-grained personal access token instead, or run the workflow manually and create the pull request yourself.

Because the pull request is opened with `GITHUB_TOKEN`, GitHub may not start a separate pull-request workflow for it. The candidate build and smoke test already ran in the update workflow and are linked from the pull request; merging the pull request triggers a fresh build and smoke test before deployment.

You can run the update check manually from **Actions -> Check for libheif updates -> Run workflow**. Enable `dry_run` to build and smoke-test the latest release without opening a pull request.

## Updating libheif manually

The pinned release is stored in one place:

```text
.github/libheif-version
```

It currently contains `v1.23.7`. To move to another release, change that file and open a pull request:

```bash
printf 'v1.24.0\n' > .github/libheif-version
git add .github/libheif-version
git commit -m "chore: update libheif to v1.24.0"
git push
```

A push to `main` triggers the build, smoke test, and deployment. Use the automated update workflow when possible; it performs the candidate build and smoke test before creating the pull request.

Do not track upstream `master`. New libheif releases may change the Emscripten build script or the JavaScript wrapper, and the smoke test exists to catch that before deployment.

### Test after updating libheif

The automated checks cover the decoder path:

```text
[x] libheif and libde265 compile with Emscripten
[x] libheif.js and libheif.wasm are present
[x] libheif.wasm starts with the WebAssembly magic bytes
[x] HeifDecoder and HeifImage are exported
[x] a normal 800x600 HEIC decodes
[x] a 90-degree-rotated HEIC decodes to 600x800
[x] an HEIC with an alpha channel decodes correctly
```

Before merging a libheif update, also verify in a browser:

```text
[ ] iPhone HEIC files convert
[ ] Multiple files convert
[ ] JPEG output works
[ ] PNG output works
[ ] JPEG quality control works
[ ] Preview and Download work
[ ] Browser Console has no errors
```

Ideally test files from more than one device or iOS version. The smoke test deliberately uses tiny synthetic fixtures; it is a compatibility check, not a replacement for real-device testing.

A future libheif release may change its Emscripten build process or JavaScript API. If that happens, the build action or `app.js` may need to be updated.

## Emscripten compatibility notes

The shared build action, `.github/actions/build-site/action.yml`, contains a small amount of compatibility handling for the browser build.

### Disable upstream tests

For this static browser decoder, upstream unit tests are not required. The build action disables them using:

```text
BUILD_TESTING=OFF
```

This also avoids native thread-detection requirements that can be inappropriate for this single-threaded WebAssembly build.

### C++ final link

libheif is written in C++, so the final Emscripten link needs the C++ runtime. The build action currently handles this using the Emscripten C++ linker setting required by the toolchain used for this build.

When upgrading libheif or Emscripten, review these compatibility adjustments because a future upstream release may no longer require them.

## Why use libde265?

HEIC images commonly store image data using HEVC/H.265. This build uses libde265 for HEVC decoding.

HEIC Converter only needs:

```text
HEIC -> decode -> RGBA
```

It does not need to encode JPEG or PNG back into HEIC, so an HEIC encoder such as x265 is not required for the main use case.

JPEG and PNG output are produced by the browser after decoding:

```text
libheif
   |
   v
RGBA
   |
   v
Canvas
  /    \
JPEG   PNG
```

## Why there is no custom C++ bridge

An early version of this project experimented with a custom `src/heif_bridge.cpp` file. It is no longer required.

The upstream libheif Emscripten build already provides a JavaScript wrapper through its `post.js` file. The generated module exposes:

```text
HeifDecoder
HeifImage
```

The application can therefore use the upstream browser API directly:

```javascript
const decoder = new M.HeifDecoder();
const images = decoder.decode(bytes);
const image = images[0];
```

The resulting architecture is:

```text
app.js
   |
   v
HeifDecoder / HeifImage
   |
   v
upstream post.js
   |
   v
libheif C API
   |
   v
libheif.wasm
   |
   v
libde265
```

## How external C/C++ headers are found

If you inspect C/C++ code associated with libheif or Emscripten, you may see headers such as:

```cpp
#include <emscripten/bind.h>
#include <emscripten/val.h>
#include <libheif/heif.h>
#include <vector>
#include <cstring>
```

Those files do not all have to be stored in this repository.

The C/C++ compiler searches configured **include paths**:

- `<vector>` and `<cstring>` come from the C++ standard library/toolchain.
- `<emscripten/bind.h>` and `<emscripten/val.h>` come from the Emscripten SDK installed by GitHub Actions.
- `<libheif/heif.h>` comes from the libheif source cloned during the workflow.

Compiler options such as the following add directories to the header search path:

```text
-I/path/to/upstream-libheif/include
-I/path/to/upstream-libheif/include/libheif
-I/path/to/upstream-libheif/libheif
```

This is why an application repository does not need to contain all external headers itself.

## Why the WASM file is loaded manually

The application explicitly downloads:

```text
./libheif/libheif.wasm
```

using `fetch()` and provides it when initializing the generated libheif module:

```javascript
const response = await fetch('./libheif/libheif.wasm');
const wasmBinary = new Uint8Array(await response.arrayBuffer());

const M = await createLibheif({ wasmBinary });
```

This avoids relying on synchronous WASM loading behavior from generated JavaScript and works well with static hosting such as GitHub Pages.

## Local development

Serve the project through HTTP rather than opening `index.html` directly through `file://`.

For example:

```bash
python3 -m http.server 8000
```

Then open:

```text
http://localhost:8000/
```

Note that a fresh checkout does not automatically contain the generated `libheif.js` and `libheif.wasm` files. They are normally generated during GitHub Actions. For a fully local test, build or copy the generated artifacts into:

```text
libheif/libheif.js
libheif/libheif.wasm
```

### Run the decoder smoke test

The smoke test reads the staged site, not the root `libheif/` directory. After copying the artifacts, stage them and run:

```bash
mkdir -p _site/libheif
cp index.html app.js style.css favicon.svg _site/
cp libheif/libheif.js libheif/libheif.wasm _site/libheif/
npm test
```

There are no dependencies to install. The test requires Node.js 20 or newer and the three fixtures in `test/fixtures/`.

# Troubleshooting

## `libheif.wasm` returns 404

Open DevTools and check **Network**.

The browser should successfully request:

```text
./libheif/libheif.wasm
```

The deployed artifact should contain:

```text
_site/libheif/libheif.wasm
```

## `sync fetching of the wasm failed`

This project's `app.js` explicitly preloads the WASM file and supplies it as `wasmBinary` when creating the libheif module.

If you modify initialization code, keep that behavior unless your newer Emscripten build handles asynchronous WASM loading correctly for your deployment configuration.

## `HeifDecoder` is missing

Verify that `libheif.js` and `libheif.wasm` came from the same build and that the upstream `post.js` JavaScript wrapper was included.

Check the browser Console. A working module should expose objects such as:

```text
HeifDecoder
HeifImage
```

## Build fails with a Threads error

If CMake reports something similar to:

```text
Could NOT find Threads
```

confirm that the browser production build disables upstream tests with:

```text
BUILD_TESTING=OFF
```

## Build reports missing x265, AOM, JPEG, or other codecs

Not every missing optional codec is a problem.

For this project's main use case, the important requirement is HEIC decoding through an HEVC decoder such as libde265.

HEIC encoding is not required. JPEG and PNG output are produced by the browser Canvas API.

## `/favicon.ico` returns 404

The site now declares `favicon.svg`, so modern browsers request that file instead. A stale `/favicon.ico` request in the Console does not affect image conversion.

# Known limitations

- Output is 8-bit through the browser Canvas API. HDR or wide-gamut HEIC photos may look slightly different after conversion.
- EXIF metadata, GPS location, and capture dates are not copied to the output files.
- Extremely large images may hit a browser's canvas size or memory limit. The app reports a friendly error instead of failing silently.
- HEIF files that rely on codecs not compiled into the build (for example, AV1) cannot be decoded.
- The first conversion downloads the decoder (`libheif.js` and `libheif.wasm`) and can take a moment on a slow connection.

# Security

Image parsers process untrusted binary input, so keep libheif reasonably current and monitor upstream security releases.

However, do not blindly update production to every new commit. The automated update workflow uses this procedure:

```text
New libheif release
       |
       v
Weekly update workflow resolves it
       |
       v
Build candidate with Emscripten
       |
       v
Run decoder smoke test
       |
       v
Open a pull request with the version bump
       |
       v
Review release notes
       |
       v
Merge
       |
       v
pages.yml rebuilds, smoke-tests, and deploys
```

If the candidate build or smoke test fails, no pull request is opened and the live site stays on the previous release. A failed production build never replaces the deployed site.

# Licensing

The original HEIC Converter application code is provided under the license in `LICENSE`.

Third-party software retains its own licenses. Review the licenses of at least:

- libheif
- libde265
- Emscripten
- any additional codec library you choose to enable

Do not assume that all optional codec libraries supported by libheif have the same license.

# Credits

HEIC Converter is built using the open-source [strukturag/libheif](https://github.com/strukturag/libheif) project and Emscripten/WebAssembly.

# Contributing

Issues and pull requests are welcome.

Useful contributions include:

- Browser compatibility improvements
- Better handling of unusual HEIF files
- Batch-conversion improvements
- Better error messages
- UI/UX improvements
- Accessibility improvements
- Performance improvements
- Automated tests
- Mobile-browser testing
- Documentation improvements

When changing the decoder or build pipeline, please verify both JPEG and PNG conversion with representative HEIC files.

## Maintainer notes

The most important project files are:

```text
app.js
```

Browser-side conversion logic.

```text
.github/libheif-version
```

The pinned libheif release used by production and pull-request builds.

```text
.github/actions/build-site/action.yml
```

Shared Emscripten/libheif build, staging, artifact verification, and decoder smoke test.

```text
.github/workflows/pages.yml
```

Builds every push and pull request; deploys to GitHub Pages only from `main`.

```text
.github/workflows/libheif-update.yml
```

Weekly check for a newer libheif release. Builds and smoke-tests the candidate before opening a pull request.

```text
test/smoke.mjs
test/fixtures/
```

Small synthetic HEIC fixtures and the decoder compatibility test.

```text
index.html
style.css
```

The web interface.

These are generated by CI and normally should not be edited manually:

```text
_site/libheif/libheif.js
_site/libheif/libheif.wasm
```

When updating libheif, change `.github/libheif-version` (or merge the automated update PR), let GitHub Actions rebuild and run the smoke test, and test the resulting site with real iPhone photos before considering the upgrade complete.
