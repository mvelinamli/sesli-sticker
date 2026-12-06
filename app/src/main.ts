import "./style.css";
import { zipSync, strToU8 } from "fflate";
import { analyzeAudio, bestWindow, Energy, SLICE_SEC } from "./analysis";
import { encodeSticker, loadFFmpeg, Result } from "./encode";

const MOODS = ["sevinç", "sinir", "hüzün", "şaşkınlık", "ironi", "onay", "ret", "selam"];
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const fileInput = $<HTMLInputElement>("file");
const video = $<HTMLVideoElement>("video");
const cropEl = $<HTMLDivElement>("crop");
const wave = $<HTMLCanvasElement>("wave");
const durInput = $<HTMLInputElement>("dur");

const state = {
  file: null as File | null,
  energy: null as Energy | null,
  duration: 0,
  start: 0,
  dur: 10,
  crop: { cx: 0.5, cy: 0.5 }, // karenin merkezi, video boyutuna oranla
  moods: new Set<string>(),
  result: null as Result | null,
};

const fmt = (s: number) => s.toFixed(1).replace(".", ",");

// --- 1. Video seçimi -------------------------------------------------------
fileInput.addEventListener("change", async () => {
  const file = fileInput.files?.[0];
  if (!file) return;
  state.file = file;
  state.result = null;
  $("result").hidden = true;
  video.src = URL.createObjectURL(file);
  await new Promise((r) => video.addEventListener("loadedmetadata", r, { once: true }));
  state.duration = video.duration;
  $("file-info").textContent = `${file.name} · ${fmt(video.duration)} sn · ${video.videoWidth}×${video.videoHeight}`;
  ["step-trim", "step-tags", "step-make"].forEach((id) => ($(id).hidden = false));

  state.dur = Math.min(10, state.duration);
  durInput.max = String(Math.min(10, state.duration));
  durInput.value = String(state.dur);
  $("dur-out").textContent = `${fmt(state.dur)} sn`;
  state.energy = await analyzeAudio(file);
  state.start = state.energy ? bestWindow(state.energy, state.dur) : 0;
  if (!state.energy) $("range-info").textContent = "Bu videoda ses bulunamadı.";
  state.crop = { cx: 0.5, cy: 0.5 };
  layoutCrop();
  seek();
  drawWave();
  loadFFmpeg().catch((e) => ($("progress").textContent = "ffmpeg yüklenemedi: " + e));
});

// --- 2. Kesit: dalga formu ve pencere ----------------------------------------
function drawWave() {
  const dpr = window.devicePixelRatio || 1;
  const w = wave.clientWidth, h = 64;
  wave.width = w * dpr; wave.height = h * dpr;
  const g = wave.getContext("2d")!;
  g.scale(dpr, dpr);
  g.clearRect(0, 0, w, h);
  const total = state.duration || 1;
  const x0 = (state.start / total) * w, x1 = ((state.start + state.dur) / total) * w;
  g.fillStyle = "rgba(18,140,126,0.15)";
  g.fillRect(x0, 0, x1 - x0, h);
  const s = state.energy?.slices;
  if (s) {
    const bw = w / s.length;
    for (let i = 0; i < s.length; i++) {
      const t = i * SLICE_SEC;
      const inside = t >= state.start && t < state.start + state.dur;
      g.fillStyle = inside ? "#128c7e" : "#b8c4c2";
      const bh = Math.max(1, s[i] * (h - 4));
      g.fillRect(i * bw, (h - bh) / 2, Math.max(1, bw - 0.5), bh);
    }
  }
  g.strokeStyle = "#075e54"; g.lineWidth = 2;
  g.strokeRect(x0 + 1, 1, x1 - x0 - 2, h - 2);
  $("range-info").textContent = `${fmt(state.start)} – ${fmt(state.start + state.dur)} sn`;
}

function clampStart(v: number) {
  return Math.max(0, Math.min(v, state.duration - state.dur));
}

let dragFrom: { x: number; start: number } | null = null;
wave.addEventListener("pointerdown", (e) => {
  wave.setPointerCapture(e.pointerId);
  const t = (e.offsetX / wave.clientWidth) * state.duration;
  // Pencerenin dışına dokunulursa pencere oraya ortalanır, içine dokunulursa sürüklenir
  if (t < state.start || t > state.start + state.dur) state.start = clampStart(t - state.dur / 2);
  dragFrom = { x: e.clientX, start: state.start };
  drawWave(); seek();
});
wave.addEventListener("pointermove", (e) => {
  if (!dragFrom) return;
  const dt = ((e.clientX - dragFrom.x) / wave.clientWidth) * state.duration;
  state.start = clampStart(dragFrom.start + dt);
  drawWave(); seek();
});
wave.addEventListener("pointerup", () => (dragFrom = null));

durInput.addEventListener("input", () => {
  state.dur = Number(durInput.value);
  state.start = clampStart(state.start);
  $("dur-out").textContent = `${fmt(state.dur)} sn`;
  drawWave();
});

$("suggest").addEventListener("click", () => {
  if (!state.energy) return;
  state.start = bestWindow(state.energy, state.dur);
  drawWave(); seek();
});

function seek() { video.currentTime = state.start; }

let stopTimer = 0;
$("play").addEventListener("click", () => {
  video.muted = false;
  video.currentTime = state.start;
  video.play();
  clearTimeout(stopTimer);
  stopTimer = window.setTimeout(() => video.pause(), state.dur * 1000);
});

// --- Kare kırpma --------------------------------------------------------------
function cropPixels() {
  const vw = video.videoWidth, vh = video.videoHeight;
  const size = Math.min(vw, vh) & ~1; // çift sayı: yuv420p için
  const x = Math.round(Math.max(0, Math.min(vw - size, state.crop.cx * vw - size / 2)));
  const y = Math.round(Math.max(0, Math.min(vh - size, state.crop.cy * vh - size / 2)));
  return { size, x, y };
}

function layoutCrop() {
  const { size, x, y } = cropPixels();
  const k = video.clientWidth / video.videoWidth; // ekran pikseli / kaynak pikseli
  Object.assign(cropEl.style, { width: `${size * k}px`, height: `${size * k}px`, left: `${x * k}px`, top: `${y * k}px` });
}

let cropDrag: { x: number; y: number; cx: number; cy: number } | null = null;
cropEl.addEventListener("pointerdown", (e) => {
  cropEl.setPointerCapture(e.pointerId);
  cropDrag = { x: e.clientX, y: e.clientY, ...state.crop };
});
cropEl.addEventListener("pointermove", (e) => {
  if (!cropDrag) return;
  state.crop.cx = cropDrag.cx + (e.clientX - cropDrag.x) / video.clientWidth;
  state.crop.cy = cropDrag.cy + (e.clientY - cropDrag.y) / video.clientHeight;
  const { size, x, y } = cropPixels(); // sınırlara kenetle
  state.crop.cx = (x + size / 2) / video.videoWidth;
  state.crop.cy = (y + size / 2) / video.videoHeight;
  layoutCrop();
});
cropEl.addEventListener("pointerup", () => (cropDrag = null));
window.addEventListener("resize", () => { if (state.file) { layoutCrop(); drawWave(); } });

// --- 3. Etiketler ----------------------------------------------------------
for (const m of MOODS) {
  const b = document.createElement("button");
  b.textContent = m;
  b.className = "chip";
  b.addEventListener("click", () => {
    state.moods.has(m) ? state.moods.delete(m) : state.moods.add(m);
    b.classList.toggle("on");
  });
  $("moods").appendChild(b);
}

// --- 4. Oluştur ve dışa aktar ----------------------------------------------
$("make").addEventListener("click", async () => {
  if (!state.file) return;
  const btn = $<HTMLButtonElement>("make");
  btn.disabled = true;
  const t0 = performance.now();
  try {
    state.result = await encodeSticker(
      {
        file: state.file,
        start: state.start,
        dur: state.dur,
        crop: cropPixels(),
        meta: {
          "sticker-pack-id": crypto.randomUUID(),
          "sticker-pack-name": "Sesli Sticker",
          "sticker-pack-publisher": "sesli-sticker",
          emojis: [$<HTMLInputElement>("emoji").value || "🔊"],
        },
      },
      (s) => ($("progress").textContent = s + "…"),
    );
    const r = state.result;
    $<HTMLImageElement>("out-img").src = URL.createObjectURL(new Blob([r.webp], { type: "image/webp" }));
    $<HTMLAudioElement>("out-audio").src = URL.createObjectURL(new Blob([r.ogg], { type: "audio/ogg" }));
    $("out-info").textContent =
      `${Math.round(r.webp.length / 1000)} KB · ${r.fps} fps · kalite ${r.quality} · ses ${Math.round(r.ogg.length / 1000)} KB`;
    $("progress").textContent = `Hazır (${((performance.now() - t0) / 1000).toFixed(0)} sn).`;
    $("result").hidden = false;
  } catch (e) {
    $("progress").textContent = "Hata: " + (e as Error).message;
  } finally {
    btn.disabled = false;
  }
});

function bundle(): File {
  const r = state.result!;
  const meta = {
    ...r.meta,
    title: $<HTMLInputElement>("title").value,
    source: $<HTMLInputElement>("source").value,
    moods: [...state.moods],
    created_at: new Date().toISOString(),
  };
  const zip = zipSync(
    { "sticker.webp": r.webp, "sound.ogg": r.ogg, "meta.json": strToU8(JSON.stringify(meta, null, 2)) },
    { level: 0 }, // içerik zaten sıkıştırılmış
  );
  const name = (meta.title || "sesli-sticker").replace(/[^\p{L}\p{N}]+/gu, "-").slice(0, 40) + ".zip";
  return new File([zip], name, { type: "application/zip" });
}

$("download").addEventListener("click", () => {
  const f = bundle();
  const a = document.createElement("a");
  a.href = URL.createObjectURL(f);
  a.download = f.name;
  a.click();
});

$("share").addEventListener("click", async () => {
  const f = bundle();
  if (navigator.canShare?.({ files: [f] })) {
    await navigator.share({ files: [f], title: f.name }).catch(() => {});
  } else {
    $("download").click();
  }
});

if ("serviceWorker" in navigator && import.meta.env.PROD) {
  navigator.serviceWorker.register("sw.js");
}
