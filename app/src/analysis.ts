// Ses enerjisine göre en iyi kesit penceresini bulur.
//
// Fikir: sesi 100 ms'lik dilimlere böl, her dilimin RMS enerjisini hesapla.
// İstenen uzunluktaki pencereyi baştan sona kaydır ve her konum için bir skor hesapla:
//   skor = penceredeki ortalama enerji − λ · (pencerenin kenarlarındaki enerji)
// İlk terim "en çok şey söylenen" kısmı seçer. İkinci terim kesitin bir kelimenin
// ortasından başlamasını ya da bitmesini cezalandırır. Toplamlar önek toplamı (prefix sum)
// ile tutulduğu için her konumun skoru O(1), bütün tarama O(n).

export const SLICE_SEC = 0.1;

export interface Energy {
  slices: Float32Array; // 0..1 arası normalize edilmiş RMS
  duration: number; // saniye
}

export async function analyzeAudio(file: Blob): Promise<Energy | null> {
  const buf = await file.arrayBuffer();
  const Ctx = window.AudioContext || (window as any).webkitAudioContext;
  const ctx: AudioContext = new Ctx();
  let audio: AudioBuffer;
  try {
    audio = await ctx.decodeAudioData(buf);
  } catch {
    return null; // sessiz video ya da çözülemeyen ses
  } finally {
    ctx.close();
  }
  const per = Math.max(1, Math.round(audio.sampleRate * SLICE_SEC));
  const n = Math.ceil(audio.length / per);
  const slices = new Float32Array(n);
  const chans = Array.from({ length: audio.numberOfChannels }, (_, c) => audio.getChannelData(c));
  let max = 0;
  for (let i = 0; i < n; i++) {
    let sum = 0, count = 0;
    for (let j = i * per; j < Math.min((i + 1) * per, audio.length); j++) {
      let v = 0;
      for (const ch of chans) v += ch[j];
      v /= chans.length;
      sum += v * v; count++;
    }
    const rms = Math.sqrt(sum / Math.max(1, count));
    slices[i] = rms;
    if (rms > max) max = rms;
  }
  if (max > 0) for (let i = 0; i < n; i++) slices[i] /= max;
  return { slices, duration: audio.duration };
}

export function bestWindow(e: Energy, windowSec: number, lambda = 0.5): number {
  const n = e.slices.length;
  const w = Math.min(n, Math.round(windowSec / SLICE_SEC));
  if (w >= n) return 0;
  const prefix = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) prefix[i + 1] = prefix[i] + e.slices[i];
  const edge = (i: number) => (e.slices[Math.max(0, i - 1)] + e.slices[i]) / 2;
  let best = 0, bestScore = -Infinity;
  for (let s = 0; s + w <= n; s++) {
    const mean = (prefix[s + w] - prefix[s]) / w;
    const score = mean - lambda * (edge(s) + edge(s + w - 1)) / 2;
    if (score > bestScore) { bestScore = score; best = s; }
  }
  return best * SLICE_SEC;
}
