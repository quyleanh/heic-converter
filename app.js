import createLibheif from "./libheif/libheif.js";

const $ = (selector) => document.querySelector(selector);

const els = {
  drop: $("#drop"),
  input: $("#files"),
  browse: $("#browse"),
  formats: [...document.querySelectorAll('input[name="format"]')],
  quality: $("#quality"),
  qualityValue: $("#q"),
  qualityRow: $("#quality-row"),
  status: $("#status"),
  resultsWrap: $("#results-wrap"),
  results: $("#results"),
  summary: $("#summary"),
  reconvert: $("#reconvert"),
  clear: $("#clear"),
};

const FORMAT_LABELS = { "image/jpeg": "JPG", "image/png": "PNG" };
const HEIC_EXTENSION = /\.(heic|heif|hif)$/i;
const HEIC_MIME = /^image\/hei[cf]/i;
const THUMBNAIL_SIZE = 160;

const state = {
  modulePromise: null,
  decoder: null,
  queue: Promise.resolve(),
  lastFiles: [],
  objectUrls: new Set(),
  busy: false,
};

const selectedFormat = () =>
  document.querySelector('input[name="format"]:checked')?.value || "image/jpeg";

const selectedQuality = () => Number(els.quality.value) / 100;

function setStatus(text, tone = "") {
  els.status.textContent = text;
  els.status.dataset.tone = tone;
}

function syncQualityRow() {
  els.qualityRow.hidden = selectedFormat() !== "image/jpeg";
}

function noteSettingsChanged() {
  if (state.lastFiles.length && !state.busy) {
    setStatus("Settings changed — click Re-convert to apply them.");
  }
}

function updateToolbar() {
  const errors = els.results.querySelectorAll(".item-error").length;
  const converted = els.results.querySelectorAll(".item:not(.item-error)").length;

  const parts = [];
  if (converted) parts.push(`${converted} converted`);
  if (errors) parts.push(`${errors} failed`);
  els.summary.textContent = parts.join(" · ");

  els.resultsWrap.hidden = converted + errors === 0;
  els.reconvert.disabled = state.busy || state.lastFiles.length === 0;
  els.clear.disabled = converted + errors === 0;
}

els.quality.addEventListener("input", () => {
  els.qualityValue.textContent = `${els.quality.value}%`;
});

els.quality.addEventListener("change", noteSettingsChanged);

for (const radio of els.formats) {
  radio.addEventListener("change", () => {
    syncQualityRow();
    noteSettingsChanged();
  });
}

els.browse.addEventListener("click", () => els.input.click());

els.input.addEventListener("change", () => {
  const files = [...els.input.files];
  // Reset so choosing the same file again still fires "change".
  els.input.value = "";
  enqueue(files);
});

// Drag and drop. A depth counter avoids flicker when moving over children.
let dragDepth = 0;
const isFileDrag = (event) =>
  Array.from(event.dataTransfer?.types || []).includes("Files") ||
  (event.dataTransfer?.files?.length ?? 0) > 0;

els.drop.addEventListener("dragenter", (event) => {
  if (!isFileDrag(event)) return;
  event.preventDefault();
  dragDepth += 1;
  els.drop.classList.add("is-dragging");
});

els.drop.addEventListener("dragover", (event) => {
  if (!isFileDrag(event)) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = "copy";
});

els.drop.addEventListener("dragleave", () => {
  if (dragDepth === 0) return;
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) els.drop.classList.remove("is-dragging");
});

els.drop.addEventListener("drop", (event) => {
  if (!isFileDrag(event)) return;
  event.preventDefault();
  dragDepth = 0;
  els.drop.classList.remove("is-dragging");
  enqueue([...event.dataTransfer.files]);
});

// Stop a missed drop from navigating away and discarding the page state.
window.addEventListener("dragover", (event) => {
  if (isFileDrag(event)) event.preventDefault();
});
window.addEventListener("drop", (event) => {
  if (isFileDrag(event)) event.preventDefault();
});

els.clear.addEventListener("click", clearResults);

els.reconvert.addEventListener("click", () => {
  const files = state.lastFiles.slice();
  if (!files.length) return;
  clearResults();
  enqueue(files);
});

function enqueue(fileList) {
  const files = Array.from(fileList || []);
  if (!files.length) return;

  state.queue = state.queue
    .then(() => convert(files))
    .catch((error) => {
      console.error(error);
      state.busy = false;
      document.body.classList.remove("is-busy");
      setStatus(
        "Something went wrong while converting. Reload the page and try again.",
        "error",
      );
      updateToolbar();
    });
}

async function getModule() {
  if (!state.modulePromise) {
    state.modulePromise = (async () => {
      const response = await fetch("./libheif/libheif.wasm");
      if (!response.ok) {
        throw new Error(`Failed to load libheif.wasm: HTTP ${response.status}`);
      }

      const wasmBinary = new Uint8Array(await response.arrayBuffer());
      const module = await createLibheif({ wasmBinary });
      state.decoder = new module.HeifDecoder();
      return module;
    })().catch((error) => {
      // Allow a later attempt to retry after a transient network failure.
      state.modulePromise = null;
      throw error;
    });
  }

  return state.modulePromise;
}

async function convert(files) {
  const accepted = [];
  let skipped = 0;

  for (const file of files) {
    if (HEIC_EXTENSION.test(file.name) || HEIC_MIME.test(file.type)) {
      accepted.push(file);
    } else {
      skipped += 1;
    }
  }

  if (!accepted.length) {
    setStatus(
      skipped
        ? "Those files aren't HEIC or HEIF. Choose .heic or .heif files."
        : "Choose one or more HEIC or HEIF files.",
      "error",
    );
    return;
  }

  if (!state.modulePromise) {
    setStatus("Loading the HEIC decoder…", "busy");
  }

  try {
    await getModule();
  } catch (error) {
    console.error(error);
    setStatus(
      "Couldn't load the HEIC decoder. Check your connection and reload the page.",
      "error",
    );
    return;
  }

  state.busy = true;
  state.lastFiles = accepted;
  document.body.classList.add("is-busy");
  updateToolbar();

  // Capture settings for the whole batch so changing a control mid-run can't
  // produce a mix of formats.
  const format = selectedFormat();
  const quality = selectedQuality();

  let converted = 0;
  let failed = 0;

  for (let index = 0; index < accepted.length; index += 1) {
    const file = accepted[index];
    const name = accepted.length > 1 ? ` — ${file.name}` : "";
    setStatus(`Converting ${index + 1} of ${accepted.length}${name}…`, "busy");

    try {
      if (!file.size) throw new Error("empty-file");

      const bytes = new Uint8Array(await file.arrayBuffer());
      const image = await decode(bytes);
      const output = await encode(image, format, quality);
      addResult(file, output, image, format);
      converted += 1;
    } catch (error) {
      console.error(`Failed to convert ${file.name}`, error);
      addError(file, describeError(error));
      failed += 1;
    }

    updateToolbar();
  }

  state.busy = false;
  document.body.classList.remove("is-busy");

  const parts = [];
  if (converted) {
    parts.push(`${converted} ${converted === 1 ? "file" : "files"} converted`);
  }
  if (failed) {
    parts.push(`${failed} ${failed === 1 ? "file" : "files"} failed`);
  }
  if (skipped) {
    parts.push(`${skipped} ${skipped === 1 ? "file" : "files"} skipped`);
  }
  setStatus(
    parts.length ? `Done — ${parts.join(", ")}.` : "Done.",
    failed ? "warn" : "ok",
  );
  updateToolbar();
}

async function decode(bytes) {
  const images = state.decoder.decode(bytes) || [];

  if (!images.length) {
    throw new Error("invalid-image");
  }

  // Prefer the primary image; the first top-level item isn't always primary.
  const primary = images.find((image) => image.is_primary?.()) || images[0];

  try {
    const width = primary.get_width();
    const height = primary.get_height();

    if (!width || !height) throw new Error("invalid-image");

    const pixels = new Uint8ClampedArray(width * height * 4);
    const hasAlpha = Boolean(primary.has_alpha_channel?.());

    const result = await new Promise((resolve, reject) => {
      primary.display({ data: pixels, width, height }, (output) => {
        if (output) resolve(output);
        else reject(new Error("decode-failed"));
      });
    });

    return {
      width: result.width || width,
      height: result.height || height,
      data: result.data,
      hasAlpha,
    };
  } finally {
    for (const image of images) {
      try {
        image.free();
      } catch {
        // Ignore double-free / already-released handles.
      }
    }
  }
}

async function encode(image, type, quality) {
  const { width, height, data } = image;

  // JPEG has no alpha channel. Flatten transparent pixels onto white instead
  // of letting the browser encode them as black.
  if (type === "image/jpeg" && image.hasAlpha) {
    for (let i = 0; i < data.length; i += 4) {
      const alpha = data[i + 3] / 255;
      if (alpha < 1) {
        data[i] = Math.round(data[i] * alpha + 255 * (1 - alpha));
        data[i + 1] = Math.round(data[i + 1] * alpha + 255 * (1 - alpha));
        data[i + 2] = Math.round(data[i + 2] * alpha + 255 * (1 - alpha));
        data[i + 3] = 255;
      }
    }
  }

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;

  const context = canvas.getContext("2d");
  if (!context) throw new Error("canvas-failed");

  context.putImageData(new ImageData(data, width, height), 0, 0);

  const blob = await new Promise((resolve, reject) => {
    canvas.toBlob(
      (output) =>
        output ? resolve(output) : reject(new Error("encode-failed")),
      type,
      quality,
    );
  });

  // A small preview avoids decoding the full-resolution blob just to show a
  // 64 px thumbnail, which matters a lot for 48 MP iPhone photos.
  const thumbnail = makeThumbnail(canvas);

  canvas.width = 0;
  canvas.height = 0;

  return { blob, thumbnail };
}

function makeThumbnail(canvas) {
  const scale = Math.min(1, THUMBNAIL_SIZE / Math.max(canvas.width, canvas.height));
  const thumb = document.createElement("canvas");
  thumb.width = Math.max(1, Math.round(canvas.width * scale));
  thumb.height = Math.max(1, Math.round(canvas.height * scale));

  const context = thumb.getContext("2d");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, thumb.width, thumb.height);
  context.drawImage(canvas, 0, 0, thumb.width, thumb.height);

  return thumb.toDataURL("image/jpeg", 0.8);
}

function addResult(file, output, image, type) {
  const extension = type === "image/png" ? "png" : "jpg";
  const name = outputName(file.name, extension);
  const url = URL.createObjectURL(output.blob);
  state.objectUrls.add(url);

  const item = document.createElement("article");
  item.className = "item";

  const thumb = document.createElement("img");
  thumb.className = "thumb";
  thumb.src = output.thumbnail;
  thumb.alt = "";
  thumb.loading = "lazy";
  thumb.decoding = "async";
  thumb.width = 64;
  thumb.height = 64;

  const meta = document.createElement("div");
  meta.className = "meta";

  const title = document.createElement("p");
  title.className = "name";
  title.textContent = name;
  title.title = name;

  const details = document.createElement("p");
  details.className = "details";
  details.textContent = [
    FORMAT_LABELS[type],
    `${image.width}×${image.height}`,
    `${pretty(file.size)} → ${pretty(output.blob.size)}`,
  ].join(" · ");

  meta.append(title, details);

  const link = document.createElement("a");
  link.className = "btn download";
  link.href = url;
  link.download = name;
  link.textContent = "Download";
  link.setAttribute("aria-label", `Download ${name}`);

  item.append(thumb, meta, link);
  els.results.append(item);
}

function addError(file, message) {
  const item = document.createElement("article");
  item.className = "item item-error";

  const icon = document.createElement("span");
  icon.className = "error-icon";
  icon.textContent = "!";
  icon.setAttribute("aria-hidden", "true");

  const meta = document.createElement("div");
  meta.className = "meta";

  const title = document.createElement("p");
  title.className = "name";
  title.textContent = file.name;

  const details = document.createElement("p");
  details.className = "details";
  details.textContent = message;

  meta.append(title, details);
  item.append(icon, meta);
  els.results.append(item);
}

function clearResults() {
  for (const url of state.objectUrls) URL.revokeObjectURL(url);
  state.objectUrls.clear();
  els.results.replaceChildren();
  state.lastFiles = [];
  setStatus("");
  updateToolbar();
}

function outputName(name, extension) {
  if (HEIC_EXTENSION.test(name)) {
    return name.replace(HEIC_EXTENSION, `.${extension}`);
  }

  const dot = name.lastIndexOf(".");
  return `${dot > 0 ? name.slice(0, dot) : name}.${extension}`;
}

function describeError(error) {
  const message = String(error?.message || error || "");

  if (message === "empty-file") return "The file is empty.";
  if (/out of memory|cannot enlarge memory|allocation failed/i.test(message)) {
    return "This image is too large to process in this browser. Try a smaller image or another browser.";
  }
  if (/invalid|corrupt|parse|end of file|no image/i.test(message)) {
    return "This file couldn't be read. It may be damaged or not a valid HEIC/HEIF image.";
  }
  if (/decode|unsupported|not supported/i.test(message)) {
    return "This HEIF file uses a feature the decoder doesn't support.";
  }
  if (/encode|toblob|canvas|imagedata|source width/i.test(message)) {
    return "The browser couldn't create the output image. Try a smaller image or another browser.";
  }

  return "Couldn't convert this file. It may be damaged or use an unsupported HEIF feature.";
}

function pretty(bytes) {
  return bytes < 1048576
    ? `${(bytes / 1024).toFixed(0)} KB`
    : `${(bytes / 1048576).toFixed(1)} MB`;
}

syncQualityRow();
updateToolbar();
