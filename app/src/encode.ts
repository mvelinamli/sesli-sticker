// Tarayıcıda ffmpeg.wasm ile kodlama. Video hiçbir sunucuya gitmez.
import { FFmpeg } from "@ffmpeg/ffmpeg";
import { fetchFile, toBlobURL } from "@ffmpeg/util";
import { addExif, sha256Base64, StickerMeta } from "./exif";

// Kanaldaki gerçek sticker'lar 511-808 KB. Alıcı uygulama bu boyutları oynatıyor.
export const MAX_BYTES = 800_000;
// (fps, kalite) basamakları: en kaliteliden en küçüğe.
const LADDER: [number, number][] = [[20, 70], [18, 60], [15, 55], [15, 45], [12, 45], [10, 40], [10, 30]];

export interface Job {
  file: File;
  start: number;
  dur: number; // ≤ 10
  crop: { size: number; x: number; y: number }; // kaynak piksel cinsinden kare
  meta: Omit<StickerMeta, "sound-sha256">;
}

export interface Result {
  webp: Uint8Array<ArrayBuffer>;
  ogg: Uint8Array<ArrayBuffer>;
  fps: number;
  quality: number;
  meta: StickerMeta;
}

// Promise'i sakla: dosya seçilince arka planda başlayan yükleme ile "Oluştur"a basınca
// istenen yükleme aynı işi paylaşsın (31 MB'lık çekirdek iki kez indirilmesin).
let loading: Promise<FFmpeg> | null = null;

export function loadFFmpeg(onLog?: (s: string) => void): Promise<FFmpeg> {
  loading ??= (async () => {
    const f = new FFmpeg();
    if (onLog) f.on("log", ({ message }) => onLog(message));
    const base = new URL("ffmpeg/", document.baseURI).href;
    await f.load({
      coreURL: await toBlobURL(base + "ffmpeg-core.js", "text/javascript"),
      wasmURL: await toBlobURL(base + "ffmpeg-core.wasm", "application/wasm"),
    });
    return f;
  })().catch((e) => { loading = null; throw e; });
  return loading;
}

async function run(f: FFmpeg, args: string[]) {
  const code = await f.exec(args);
  if (code !== 0) throw new Error("ffmpeg hata kodu " + code + ": " + args.join(" "));
}

async function encodeWebp(f: FFmpeg, job: Job, step: number, start: number, dur: number, out: string) {
  const [fps, q] = LADDER[step];
  const { size, x, y } = job.crop;
  await run(f, [
    "-y", "-ss", String(start), "-t", String(dur), "-i", "in", "-an",
    "-vf", `crop=${size}:${size}:${x}:${y},scale=512:512:flags=lanczos,fps=${fps}`,
    "-c:v", "libwebp_anim", "-loop", "0", "-quality", String(q),
    // 4: 6'ya göre ~10 kat hızlı, dosya yalnızca ~%1 büyük (yerel ffmpeg'de ölçüldü)
    "-compression_level", "4", out,
  ]);
  return (await f.readFile(out)) as Uint8Array;
}

// Boyut tahmini: kesitin ortasından 2 sn'lik bir parçayı kodlayıp saniye başına boyutu
// tüm süreye ölçekliyoruz. Bu sayede uzun kodlamayı sadece seçilen basamak için yapıyoruz.
// Tahmin %10'luk bir güvenlik payıyla kullanılıyor, tutmazsa bir basamak aşağı iniliyor.
async function pickStep(f: FFmpeg, job: Job, progress: (s: string) => void): Promise<number> {
  const probe = Math.min(2, job.dur);
  const probeStart = job.start + Math.max(0, (job.dur - probe) / 2);
  let lo = 0, hi = LADDER.length - 1, best = LADDER.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    progress(`Boyut tahmini: basamak ${mid + 1}/${LADDER.length}`);
    const bytes = (await encodeWebp(f, job, mid, probeStart, probe, "probe.webp")).length;
    const estimate = (bytes / probe) * job.dur * 1.1;
    if (estimate <= MAX_BYTES) { best = mid; hi = mid - 1; } else lo = mid + 1;
  }
  return best;
}

export async function encodeSticker(job: Job, progress: (s: string) => void): Promise<Result> {
  const f = await loadFFmpeg();
  await f.writeFile("in", await fetchFile(job.file));
  let step = await pickStep(f, job, progress);
  let webp: Uint8Array;
  for (;;) {
    progress(`Görüntü kodlanıyor (${LADDER[step][0]} fps, kalite ${LADDER[step][1]})`);
    webp = await encodeWebp(f, job, step, job.start, job.dur, "out.webp");
    if (webp.length <= MAX_BYTES) break;
    if (step === LADDER.length - 1) throw new Error("Dosya 800 KB'ye sığmadı. Süreyi kısalt.");
    step++;
  }
  progress("Ses kodlanıyor");
  await run(f, [
    "-y", "-ss", String(job.start), "-t", String(job.dur), "-i", "in", "-vn",
    "-af", "loudnorm=I=-16:TP=-1.5", "-ac", "1", "-ar", "48000",
    "-c:a", "libopus", "-b:a", "64k", "out.ogg",
  ]);
  const ogg = new Uint8Array((await f.readFile("out.ogg")) as Uint8Array);
  const meta: StickerMeta = { ...job.meta, "sound-sha256": await sha256Base64(ogg) };
  await Promise.all(["in", "probe.webp", "out.webp", "out.ogg"].map((p) => f.deleteFile(p).catch(() => {})));
  return { webp: addExif(webp, meta), ogg, fps: LADDER[step][0], quality: LADDER[step][1], meta };
}
