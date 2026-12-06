// Gönderici numaraya "bağlı cihaz" olarak bağlanır. Oturum anahtarları auth/ klasöründe durur:
// bu klasör hesaba tam erişim demektir, kimseyle paylaşma, depoya ekleme (.gitignore'da).
import makeWASocket, { Browsers, DisconnectReason, fetchLatestBaileysVersion, useMultiFileAuthState, type WASocket } from "baileys";
import pino from "pino";

export const AUTH_DIR = new URL("../auth/", import.meta.url).pathname;

export async function connect(opts: { pairPhone?: string; restarting?: boolean } = {}): Promise<WASocket> {
  const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
  const { version } = await fetchLatestBaileysVersion();
  const sock = makeWASocket({
    version,
    auth: state,
    logger: pino({ level: process.env.LOG_LEVEL ?? "warn" }),
    // Eşleştirme kodunda tarayıcı adı WhatsApp'ın tanıdığı bir değer olmalı: platform kimliği bu
    // addan türetiliyor ("Desktop" bilinmeyen bir ad, telefon eşleşmeyi reddedebiliyor).
    browser: Browsers.macOS("Chrome"),
    // Davranış kuralları: tam geçmişi çekme, çevrimiçi görünme. Bot sadece gönderir.
    // Not: geçmiş senkronu tamamen kapatılmıyor; Baileys 7 ilk senkrondaki LID eşlemelerine ihtiyaç duyuyor.
    syncFullHistory: false,
    markOnlineOnConnect: false,
  });
  sock.ev.on("creds.update", saveCreds);

  if (!opts.restarting && !state.creds.registered && !opts.pairPhone) {
    throw new Error("Henüz eşleştirilmedi. Önce: npm run pair -- 90XXXXXXXXXX");
  }

  let codeRequested = false;
  sock.ev.on("connection.update", async ({ connection, qr }) => {
    if (process.env.LOG_LEVEL) console.log("bağlantı:", connection ?? "-", qr ? "(qr hazır)" : "");
    // Kod, sunucuyla el sıkışma bitince (ilk "qr" olayı) istenmeli; daha erken istenirse eşleşme düşebiliyor
    if (qr && opts.pairPhone && !opts.restarting && !codeRequested) {
      codeRequested = true;
      const code = await sock.requestPairingCode(opts.pairPhone.replace(/\D/g, ""));
      console.log(`\nEşleştirme kodu: ${code.match(/.{1,4}/g)?.join("-")}\n` +
        "WhatsApp Business > Ayarlar > Bağlı cihazlar > Cihaz bağla > Bunun yerine telefon numarasıyla bağla\n" +
        "Kodu girene kadar bu pencereyi kapatma.\n");
    }
  });

  return new Promise<WASocket>((resolve, reject) => {
    sock.ev.on("connection.update", ({ connection, lastDisconnect }) => {
      if (connection === "open") resolve(sock);
      if (connection === "close") {
        const code = (lastDisconnect?.error as any)?.output?.statusCode;
        // Eşleştirmeden hemen sonra WhatsApp bağlantıyı bir kez yeniden başlatır (515)
        if (code === DisconnectReason.restartRequired) connect({ restarting: true }).then(resolve, reject);
        else if (code === DisconnectReason.timedOut && opts.pairPhone && !state.creds.registered) reject(new Error("Kod zamanında girilmedi. auth/ klasörünü silip tekrar dene."));
        else reject(new Error("Bağlantı kapandı: " + (code === DisconnectReason.loggedOut ? "oturum kapatıldı (auth/ silinip yeniden eşleştirilmeli)" : code)));
      }
    });
  });
}
