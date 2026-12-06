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
    browser: Browsers.macOS("Desktop"),
    // Davranış kuralları: geçmişi çekme, çevrimiçi görünme. Bot sadece gönderir.
    syncFullHistory: false,
    markOnlineOnConnect: false,
    shouldSyncHistoryMessage: () => false,
  });
  sock.ev.on("creds.update", saveCreds);

  if (opts.restarting) {
    // eşleştirme sonrası yeniden başlatma: kod isteme, kontrol etme
  } else if (opts.pairPhone && !state.creds.registered) {
    await new Promise((r) => setTimeout(r, 2000)); // soket hazır olsun
    const code = await sock.requestPairingCode(opts.pairPhone.replace(/\D/g, ""));
    console.log(`\nEşleştirme kodu: ${code.match(/.{1,4}/g)?.join("-")}\n` +
      "WhatsApp Business > Ayarlar > Bağlı cihazlar > Cihaz bağla > Telefon numarasıyla bağla\n");
  } else if (!state.creds.registered) {
    throw new Error("Henüz eşleştirilmedi. Önce: npm run pair -- 90XXXXXXXXXX");
  }

  return new Promise<WASocket>((resolve, reject) => {
    sock.ev.on("connection.update", ({ connection, lastDisconnect }) => {
      if (connection === "open") resolve(sock);
      if (connection === "close") {
        const code = (lastDisconnect?.error as any)?.output?.statusCode;
        // Eşleştirmeden hemen sonra WhatsApp bağlantıyı bir kez yeniden başlatır (515)
        if (code === DisconnectReason.restartRequired) connect({ restarting: true }).then(resolve, reject);
        else reject(new Error("Bağlantı kapandı: " + (code === DisconnectReason.loggedOut ? "oturum kapatıldı (auth/ silinip yeniden eşleştirilmeli)" : code)));
      }
    });
  });
}
