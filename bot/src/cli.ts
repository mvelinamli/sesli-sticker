// Gönderici bot komutları. Bot sohbet okumaz ve cevap vermez: sadece bu komutlarla, izin verilen
// gruplara gönderir. Hesap kapatma riskini azaltmak için bilerek böyle sınırlandırıldı.
//
//   npm run pair   -- 90XXXXXXXXXX            gönderici numarayla eşleş
//   npm run groups                            numaranın üye olduğu grupları listele
//   npm run send   -- paket.zip [--to JID]    bir paketi gönder
//   npm run watch  -- klasör   [--to JID]     klasöre düşen yeni paketleri sırayla gönder
import { existsSync, readFileSync, readdirSync, renameSync, mkdirSync, watch } from "node:fs";
import { join, extname } from "node:path";
import { connect } from "./connect.js";
import { readBundle } from "./bundle.js";
import { sendSoundSticker } from "./soundSticker.js";

interface Config { allowedGroups: string[]; defaultGroup?: string; minIntervalSec: number }
const CONFIG = new URL("../config.json", import.meta.url).pathname;
const config: Config = existsSync(CONFIG)
  ? JSON.parse(readFileSync(CONFIG, "utf8"))
  : { allowedGroups: [], minIntervalSec: 15 };

const [cmd, ...args] = process.argv.slice(2);
const flag = (name: string) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const positional = args.filter((a, i) => !a.startsWith("--") && !args[i - 1]?.startsWith("--"));

function target(): string {
  const jid = flag("--to") ?? config.defaultGroup;
  if (!jid) throw new Error("Hedef yok: --to <grup JID> ver ya da config.json'da defaultGroup ayarla");
  if (!config.allowedGroups.includes(jid)) throw new Error(`${jid} config.json'daki allowedGroups listesinde değil`);
  return jid;
}

let lastSent = 0;
async function throttle() {
  const wait = lastSent + config.minIntervalSec * 1000 - Date.now();
  if (wait > 0) { console.log(`Hız sınırı: ${Math.ceil(wait / 1000)} sn bekleniyor`); await new Promise((r) => setTimeout(r, wait)); }
  lastSent = Date.now();
}

async function main() {
  switch (cmd) {
    case "pair": {
      const phone = positional[0];
      if (!phone) throw new Error("Kullanım: npm run pair -- 90XXXXXXXXXX");
      const sock = await connect({ pairPhone: phone });
      console.log("Eşleşme tamam:", sock.user?.id);
      process.exit(0);
    }
    case "groups": {
      const sock = await connect();
      const groups = await sock.groupFetchAllParticipating();
      for (const g of Object.values(groups)) console.log(`${g.id}\t${g.subject}\t(${g.participants.length} üye)`);
      console.log("\nGönderilecek grubu config.json'daki allowedGroups'a ekle.");
      process.exit(0);
    }
    case "send": {
      const path = positional[0];
      if (!path) throw new Error("Kullanım: npm run send -- paket.zip [--to JID]");
      const jid = target();
      const bundle = readBundle(path); // önce doğrula, sonra bağlan
      const sock = await connect();
      const id = await sendSoundSticker(sock, jid, bundle.webp, bundle.ogg);
      console.log(`Gönderildi (${id}): ${bundle.meta.title ?? path}`);
      await new Promise((r) => setTimeout(r, 3000)); // olası yeniden deneme istekleri için
      process.exit(0);
    }
    case "watch": {
      const dir = positional[0];
      if (!dir) throw new Error("Kullanım: npm run watch -- klasör [--to JID]");
      const jid = target();
      const done = join(dir, "gonderildi"), bad = join(dir, "hatali");
      mkdirSync(done, { recursive: true }); mkdirSync(bad, { recursive: true });
      const sock = await connect();
      let busy = false;
      const sweep = async () => {
        if (busy) return; busy = true;
        try {
          for (const f of readdirSync(dir).filter((f) => extname(f) === ".zip").sort()) {
            const p = join(dir, f);
            try {
              const bundle = readBundle(p);
              await throttle();
              await sendSoundSticker(sock, jid, bundle.webp, bundle.ogg);
              renameSync(p, join(done, f));
              console.log("Gönderildi:", f);
            } catch (e) {
              renameSync(p, join(bad, f));
              console.error("Hatalı paket:", f, (e as Error).message);
            }
          }
        } finally { busy = false; }
      };
      await sweep();
      watch(dir, () => setTimeout(sweep, 1500)); // dosyanın yazılması bitsin
      console.log(`${dir} izleniyor. Yeni .zip paketleri ${jid} grubuna gönderilecek.`);
      break;
    }
    default:
      console.log("Komutlar: pair, groups, send, watch (ayrıntı için src/cli.ts başındaki açıklama)");
  }
}

main().catch((e) => { console.error("Hata:", e.message); process.exit(1); });
