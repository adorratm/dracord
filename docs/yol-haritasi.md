# Dracord — Yol haritası (2026 Q4 →)

> Çalışma belgesi. Önce **seçim** yapılır, sonra madde madde ilerlenir.
> Durum işaretleri: `[x]` bitti · `[~]` devam · `[ ]` bekliyor · `(?)` karar bekliyor.
> Önceki roadmap (P0–P3, tamamlandı): [gelisim-yapilacaklar.md](./gelisim-yapilacaklar.md)

## İlkeler

1. **Üç platform birlikte:** web (Next.js) · desktop (Electron + desktop-ui/Vite) · mobil (Expo). Bir
   özellik bir platformda yoksa bu belgede açıkça "web/desktop önce" diye yazılır.
2. **Canlıyı bozma:** yeni davranış flag arkasında, varsayılan **off**; `yarn smoke` +
   [native-parity-checklist.md](./native-parity-checklist.md) geçmeden açılmaz.
3. **Ortak kod önce:** UI `packages/ui`, tipler `packages/types`, oyun mantığı `packages/game-core`.
   `apps/web/lib` ↔ `apps/desktop-ui/src/hooks` kopyaları (ör. `use-remote-control.ts` = `useRemoteControl.ts`)
   paylaşılan pakete taşınır.

---

## Faz 0 — Bildirilen hatalar

### 0.1 Keşfet banner'ı okunmuyor `[x]`
- **Neden:** Koyu temada `--color-on-primary-container: #4e2484` (koyu mor) yazı, koyu mavi→mor
  gradyan üstünde. Açık temada beyaz yazı açık gri üstünde. Kontrast ~1.5:1 (WCAG en az 4.5:1).
- **Düzeltme:** Banner metni sabit beyaz + gölge, metnin arkasına soldan koyu perde
  (`from-black/55`). Hem "Topluluğunu bul" hem "Aktivite kısayolları" banner'ı.
- **Dosyalar:** `apps/desktop-ui/src/views/DiscoverPage.tsx`, `apps/web/app/discover/page.tsx`
  (aynı hata webde de vardı). Mobil kendi tema renklerini kullanıyor, etkilenmedi.
- [ ] Görsel kontrol: desktop + web, koyu ve açık tema.

### 0.2 Uzak kontrol — çıkılamıyor + kalite `[~]` (kod tamam, Windows'ta test bekliyor)
Tespit edilen kök nedenler (kod okunarak; canlıda doğrulanacak):

**A. Kontrol eden kişi çıkamıyor** — `packages/ui/src/components/VoiceStage.tsx`
- Kontrol yüzeyi `absolute inset-0 z-[3]`, alttaki "Kontrolü bırak" çubuğu `z-[2]` → buton
  yüzeyin **altında** kalıyor; tıklama butona değil karşı bilgisayara gidiyor.
- `cursor-none` → kendi imlecin görünmüyor.
- `setPointerCapture` alınıyor, bırakılmıyor → fare yüzeye yapışık kalıyor.
- Tüm tuşlar `preventDefault` + karşıya iletiliyor; **Esc dahil** → klavyeden kaçış yok.

Plan:
- [x] Kontrol çubuğu yüzeyin üstünde (`z-[4]`) + yüzeyin tepesinde ayrı **Bırak** şeridi.
- [x] Görünür imleç (`crosshair`), capture `pointerup`/`lostpointercapture`'da bırakılıyor.
- [x] Kaçış: **Esc 0,8 sn basılı tut** veya `Ctrl+Alt+Esc` (kısa Esc karşıya normal gider). Odak kaybında basılı tuşlar bırakılır.
- [x] Üst şerit: "Kontrol ediyorsun · Esc basılı tut = bırak" — `packages/ui/src/components/RemoteControlSurface.tsx`.

**B. Paylaşan kişi** — `apps/desktop/main.js`, `apps/desktop/remote-input.js`
- [x] Global acil durdurma **Ctrl+Shift+F12** (Dracord odakta olmasa da). Önce yerelde inject'i keser, sonra oturumu kapatır.
- [x] Paylaşanın kendi faresi hareket edince kontrolü 1,5 sn durdur (GetCursorPos sapması >12 px; hook gerektirmeden). UI'a `remote-control:user-override` gider.

**C. İmleç yanlış yere gidiyor (yüksek ihtimal)**
- Sınırlar `window.screen`'den alınıyor (DIP), `SetCursorPos` fiziksel piksel istiyor →
  %125/%150 Windows ölçeklemede imleç kayar.
- Paylaşılan kaynak değil, Dracord penceresinin bulunduğu ekran kullanılıyor → çoklu monitörde
  ve **pencere paylaşımında** koordinatlar yanlış.
- [x] Hedef main process'te: ekran → `display_id` eşleşmesi + `dipToScreenRect` (fiziksel piksel); pencere → HWND + DWM görünür sınırları (pencere taşınsa da doğru). PowerShell per-monitor DPI aware v2.

**D. Klavye eksikleri**
- `keyToVk` Shift/Ctrl/Alt/Win, F1–F12, noktalama ve Türkçe karakterleri (ğüşıöç) eşlemiyor;
  `ctrl/alt/shift` bayrakları gönderiliyor ama inject tarafında kullanılmıyor → Ctrl+C gibi kısayollar çalışmaz.
- [x] `KeyboardEvent.code` → **scancode** (SendInput, layout bağımsız: Ctrl/Shift/Alt/Win, F1–F12, numpad, ğüşıöç). Bilinmeyen tuşta `KEYEVENTF_UNICODE`.

**E. Gecikme / akıcılık**
- Her olay: socket → API → socket → IPC → PowerShell `ConvertFrom-Json`. Fare hareketi 30 Hz.
- [x] Fare hareketi socket **volatile** (tıkanınca birikmez), 60 Hz. Satır tabanlı protokol (JSON parse yok).
- [x] LiveKit veri kanalı: girdiler artık doğrudan paylaşanın kimliğine gider (hareket kayıplı, tık/tuş güvenilir), sunucuya uğramaz. Paylaşan yalnız sunucunun onayladığı kontrol edenden (LiveKit'in doğruladığı kimlik) ve oturum etkinken gelen veriyi uygular; girdi ayrıca daraltılır. Kontrol eden önce ping atar: paylaşan yanıt verirse doğrudan, vermezse (eski sürüm) ya da 6 sn susarsa/gönderim düşerse sunucu yolu — karışık sürümlerde kontrol kopmaz. Kontrol çubuğunda ölçülen gecikme (ms) ya da "sunucu" görünür. Mobil kontrol eden sunucu yolunu kullanmaya devam eder.
- [x] `mouse_event/keybd_event` yerine `SendInput`. (Native modül/koffi gerekirse sonra.)

**F. Görüntü kalitesi**
- `adaptiveStream: true` izleyicide küçük öğe için düşük katman seçebiliyor; 1080p yayında
  ikinci katman yalnızca h720.
- ≥30 FPS'de `contentHint: 'motion'` → metin bulanıklaşır (uzak kontrolde metin önemli).
- Codec belirtilmemiş (VP8 varsayılan).
- [x] Kontrol aktifken izleyicide `source` kalite zorlanır (`setRemoteControlQualityBoost`), bitince kullanıcının ayarına döner (ayar değişmez).
- [x] Kontrol edilirken paylaşanda canlı `contentHint='detail'` + `maintain-resolution` (`setRemoteControlSharerDetail`).
- [x] Codec denemesi: Ayarlar'da Otomatik (VP8) / H.264 / VP9 SVC / AV1 SVC (VP8 yedekli).
- [x] Yayına "istatistik" katmanı (çözünürlük, fps, bitrate, kayıp, RTT, codec, sınırlayan).

**Test:** `node apps/desktop/scripts/remote-input-smoke.js` (Windows) → imleç ortaya gitmeli.
Manuel: %150 ölçekli ekranda tık konumu · pencere paylaşımı · Ctrl+C/V · ğüş · Esc basılı · Ctrl+Shift+F12.

**G. Platform kapsamı**
- Karar (2026-11-09): **önce Windows sağlamlaştırılır**, ardından:
- [~] Mobil **kontrol eden**: mobil **web** hazır (dokunuş/uzun bas/sürükle/iki parmak). Expo uygulaması sonraki adım.
- [x] macOS **kontrol edilen** (`remote-input-mac.js`: JXA + CGEvent, Accessibility izni; şimdilik yalnız tüm ekran paylaşımı). Test: `node apps/desktop/scripts/remote-input-smoke-mac.js`.
- Karar (2026-11-09): **hiçbir şey ertelenmiyor** — 0.2 başladı.

---

## Faz 1 — Optimizasyon ve sağlamlık

- [x] **Ortak hook'ları pakete taşı:** (`@dracord/ui/voice`, `@dracord/ui/screen-share`; uzak kontrol zaten pakette) web ↔ desktop-ui kopya dosyaları (`use-remote-control`, ses/ekran ayarları) → `packages/*`.
- [x] **Performans bütçesi:** (`scripts/bundle-budget.mjs`, Desktop E2E işinde; mobil soğuk açılış ölçümü açık) desktop açılış süresi, web LCP/INP, mobil soğuk açılış; her sürümde ölçüm.
- [x] **Bundle diyeti:** (desktop ana parça 3.0 → 1.6 MB; ayarlar/keşfet/oyun paneli lazy; web oyun görünümü dinamik) web/desktop-ui chunk analizi, oyunlar ve ağır modüller lazy.
- [x] **Bağlantı dayanıklılığı:** (uyku/ağ değişiminde socket yoklaması, ses odasına otomatik geri dönüş) socket/LiveKit yeniden bağlanma senaryoları (uyku, ağ değişimi, mobil arka plan).
- [x] **E2E smoke:** (web Playwright + Desktop E2E Windows/Linux; ses/ekran/uzak kontrol E2E açık) Playwright (web) + Windows desktop E2E — giriş, mesaj, ses, ekran paylaşımı, uzak kontrol.
- [x] **Erişilebilirlik/kontrast taraması:** (herkese açık + oturumlu ekranlar, koyu/açık; CI'da) tüm ekranlar koyu+açık tema (`ui-ux-pro-max`, `frontend-a11y`).
- [x] **Hata görünürlüğü:** kendi sunucumuzda istemci hata raporlama (Yönetim › İstemci hataları).
- [x] Repo temizliği: test dosyaları kaldırıldı (`tts-smoke.mp3` son kalan); cookie dosyaları gitignore'da,
  artık panelden giriliyor (Yönetim › Müzik botu).

---

## Faz 2 — Oyun platformu altyapısı (COOMBIE için zemin)

Hedef: Dracord içinde **gerçek zamanlı** oyun odaları; web/mobil/desktop fark etmeksizin
arkadaşlarla oynama. COOMBIE Dracord'da **ücretsiz** kalır; Steam sürümü ayrı dağıtım, ortak kod.

Gözlem: Mevcut aktiviteler (okey, tavla, bilardo, blackjack, trivia, words, watch party)
**sıra tabanlı CAS state** ile çalışıyor (`packages/game-core/activity-sync.ts`). COOMBIE
(PROTOCOL-Z: NestJS + socket.io + three.js, aynı Yarn 4/TS 6 yığını) ise gerçek zamanlı aksiyon →
farklı bir taşıma katmanı ister.

- [x] **Dracord Embedded SDK** (`@dracord/embedded-sdk`, protokol v1 + `verifyDracordToken`): iframe/webview içindeki oyuna kimlik,
  oda üyeleri, davet, ses kanalı durumu, `postMessage` köprüsü. Harici geliştiricilere de açılabilir.
- [x] **Oyun odası (lobby) modeli:** (hazırım, host başlatır / herkes hazır olunca başlar, izleyici, davet linki) ses kanalına bağlı oda, hazır ol, host, izleyici, davet linki.
- [x] **Gerçek zamanlı taşıma — karar: oyunun kendi sunucusu.** COOMBIE API (socket.io) oyunu
  yönetir; Dracord kimlik (kısa ömürlü oyun token'ı), oda, davet ve ses kanalını sağlar.
  Aynı sunucu Steam sürümüne de hizmet eder.
- [~] **Girdi soyutlama:** klavye/fare ve mobil sanal joystick + jiroskop COOMBIE'de var; **gamepad yok** (oyun tarafı iş).
- [x] **Profilde oyun:** profil kartında oyun başına galibiyet/oyun ve turnuva zaferleri ("oynuyor" durumu zaten var). Başarımlar/sunucu skor tablosu açık.
- [x] **Mobil performans profili:** oyun HUD'unda grafik kalitesi (Otomatik dinamik çözünürlük / Yüksek / Ultra / Düşük), telefonda 3x DPR, en yüksek anizotropi, Android GPU katmanı.

### COOMBIE oyun içi notlar (oyun tarafında yapılacak — şimdilik park)
- ~~Boss'lar ve özel yetenekleri yok.~~ Boss evreleri eklendi (2026-11).
- Başlangıçta çok fazla spawn.
- Silah hasarı / zombi canı dengesizliği çok yüksek (başta çok mermi gidiyor).
- Zombiler oyun ilerledikçe güçlenmeli (dalga/zamanla ölçeklenen can, hız, hasar).

---

## Faz 3 — Yeni özellik menüsü (seçim yapılacak)

Mevcutta var olanlar (tekrar önerilmedi): forum/thread, anket, TOTP 2FA, etkinlik/RSVP, stage,
Nitro, sticker, Spotify, müzik botu, watch party, bot platformu, keşfet, otomod.

Etiket: Etki **Y/O/D** · Efor **S/M/L** · Platform **W/D/M**

### A. İletişim
| # | Özellik | Etki | Efor | Platform |
| --- | --- | --- | --- | --- |
| A1 | Sesli mesaj (DM/kanal, dalga formu, hız) | Y | M | W/D/M |
| A2 | Soundboard (sunucu ses efektleri, ses kanalında) | Y | M | W/D/M |
| A3 | Klip kaydı — son 30 sn oyun/ekran (desktop) | Y | L | D (W kısıtlı) |
| A4 | Ekran paylaşımında çizim/işaretleme | O | M | W/D |
| A5 | Mesaj zamanlama + hatırlatıcıya dönüştür | O | S | W/D/M |
| A6 | Ses kanalı durum metni ("Valorant ranked") | O | S | W/D/M |
| A7 | Canlı altyazı / transkript (ses kanalı) | O | L | W/D/M |

### B. Topluluk
| # | Özellik | Etki | Efor | Platform |
| --- | --- | --- | --- | --- |
| B1 | Seviye/XP + rol ödülleri (bot gerekmeden) | Y | M | W/D/M |
| B2 | Sunucu istatistik paneli (aktiflik, büyüme) | O | M | W/D |
| B3 | Sunucu tanıtım sayfası + vanity URL | O | M | W |
| B4 | Sunucu rozetleri / profil vitrini | O | S | W/D/M |

### C. Oyun ve aktivite
| # | Özellik | Etki | Efor | Platform |
| --- | --- | --- | --- | --- |
| C1 | Faz 2 altyapısı + COOMBIE odası | Y | L | W/D/M |
| C2 | Turnuva modu (braket, okey/tavla/bilardo) | O | M | W/D/M |
| C3 | Haftalık meydan okuma / sezon skor tablosu | O | M | W/D/M |
| C4 | Oyun overlay iyileştirme (FPS, sesli kişiler) | O | M | D |

### D. Yapay zekâ (Draco)
| # | Özellik | Etki | Efor | Platform |
| --- | --- | --- | --- | --- |
| D1 | "Ne kaçırdım?" kanal özeti | Y | M | W/D/M |
| D2 | AI destekli moderasyon (toksisite skoru → otomod) | O | M | sunucu |
| D3 | Mesaj çevirisi (tek tık) | O | S | W/D/M |
| D4 | Draco asistan bot (sunucu SSS, komutlar) | O | M | W/D/M |

### E. Güvenlik ve hesap
| # | Özellik | Etki | Efor | Platform |
| --- | --- | --- | --- | --- |
| E1 | Passkey (WebAuthn) ile giriş | O | M | W/D/M |
| E2 | Oturum/cihaz yönetimi (uzaktan çıkış) | O | S | W/D/M |
| E3 | Uçtan uca şifreli DM (opsiyonel) | O | L | W/D/M |

---

## Kararlar (2026-11-09)

- **Her şey yapılacak**, ertelenen madde yok; sıra yalnızca uygulama sırasıdır.
- **Yapay zekâ bütçesi: 0 ₺.** Sunucuya model/API maliyeti eklenmez. Kurallar:
  - Çeviri/özet **istemci cihazında** çalışır (tarayıcı yerleşik Translator/Summarizer API varsa o;
    yoksa `transformers.js` ile küçük açık model, isteğe bağlı indirme, önbellekli).
  - Cihaz desteklemiyorsa **yapay zekâsız yedek**: "Ne kaçırdım" = bahsetmeler + en çok tepki alanlar +
    sabitlenenler + bağlantılar (sunucuda basit SQL, maliyetsiz).
  - Moderasyon (D2): mevcut otomod + kelime/regex + spam skorlaması; model yok.
- **Oyun SDK'sı herkese açık.** Herkes geliştirir ve test eder (geliştirici modu / kendi sunucusunda
  test kanalı); **Dracord'da yayın kararı admin'de** (`admin.dracord.com.tr` → Oyunlar → İnceleme).
  Geliştirici dokümantasyonu Mintlify'da (`docs/mintlify`) ayrıntılandırılır.

## İlk dalga (karar 2026-11-09: dört grubun hepsi)

Sıralama önerisi — küçük ve bağımsız olanlar önce, büyük altyapı paralel:

| Sıra | Madde | Neden bu sırada |
| --- | --- | --- |
| 1 | A6 ses kanalı durumu · A5 mesaj zamanlama · D3 çeviri | Küçük (S), hızlı kazanım, her platformda |
| 2 | B1 seviye/XP + rol ödülü | Topluluğu canlı tutar; mevcut mesaj/ses olaylarına bağlanır |
| 3 | A1 sesli mesaj · A2 soundboard | Orta efor, mevcut upload + LiveKit altyapısını kullanır |
| 4 | D1 "Ne kaçırdım?" özeti | Cihaz üstü AI + yapay zekâsız yedek |
| 5 | C1 Embedded SDK + oyun odası (lobby) | Büyük; 1–4 ile paralel yürüyebilir |
| 6 | B2 istatistik · C2 turnuva · A3 klip · A4 çizim · D2/D4 | Sonraki dalga adayları |

## Dalga 1 durumu

### A6 Ses kanalı durum metni `[x]` (kod tamam · test bekliyor)
- Kanaldaki herkes ayarlar/temizler (≤100 karakter, 1,5 sn hız sınırı); kanal boşalınca otomatik silinir,
  boş kanala ilk giren eski durumu görmez. Redis'te (`voice:status:*`, 12 sa TTL) — **DB değişikliği yok**.
- Soket: `voice:channel-status` (ack'li) · `VOICE_SYNC.statusByChannel`.
- UI: kanal listesinde üye avatarlarının üstünde satır (web/desktop/mobil) · ses odası başlığında
  düzenlenebilir çip (web/desktop) · mobil ses odasında düzenleme alanı.
- Dosyalar: `voice-presence.service.ts`, `chat.gateway.ts`, `socket-broadcast.service.ts`,
  `packages/ui/.../VoiceChannelStatusChip.tsx`, `use-voice-channel-status.ts`, mobil `VoiceRoom.tsx`, `ChannelList.tsx`.

### A5 Mesaj zamanlama `[x]` (kod tamam · test bekliyor)
- `scheduled_messages` tablosu (migration `1762700000000-ScheduledMessages`; schema-sync de oluşturur).
- REST: `POST/GET /channels/:id/scheduled-messages`, `GET /users/me/scheduled-messages`,
  `PATCH|DELETE /users/me/scheduled-messages/:id`, `POST …/:id/send-now`.
- Gönderim mevcut 20 sn `REMINDERS_TICK` içinde; Redis kuyruğu yoksa doğrudan. `pending → sending`
  atomik geçişi → çoklu API instance'ta çift gönderim yok; çöken gönderim 5 dk sonra yeniden denenir.
- Gönderim anında izin + otomod yeniden kontrol; kalıcı hata → kullanıcıya SİSTEM bildirimi.
- Sınırlar: ≥1 dk, ≤30 gün, kullanıcı başına 25 bekleyen.
- UI: web/desktop `+` menüsü → **Mesajı zamanla** (hazır seçenekler + özel saat), giriş kutusunun
  üstünde bekleyenler çubuğu (Şimdi gönder / İptal). Mobil: gönder tuşuna **uzun bas** veya araç
  çubuğundaki ⏰ → sayfa. Thread / forum gönderilerinde kapalı.

### D3 Mesaj çevirisi `[x]` (kod tamam · test bekliyor) — **0 ₺**
- Chrome 138+ / Edge 148+ masaüstü web: tarayıcı yerleşik **Translator + LanguageDetector** (cihaz üstü,
  metin cihazdan çıkmaz; dil paketi ilk kullanımda iner, ilerleme gösterilir). Sonuç mesajın altında,
  "Orijinali göster".
- Desteklemeyen her yer (Electron desktop, Firefox, Safari, mobil): **Çevir** → Google Çeviri
  sayfası/uygulaması kullanıcının cihazında açılır.
- [x] Electron/Firefox'ta cihaz üstü çeviri (transformers.js + opus-mt, Web Worker, onaylı indirme).
- [x] Mobilde cihaz üstü çeviri: Google ML Kit (dil tespiti + çeviri, model ilk kullanımda ~30 MB iner, metin cihazdan çıkmaz). Yeni mağaza sürümünde; eskisinde Google Çeviri'ye açılmaya devam eder.

### Test listesi (Dalga 1)
- [ ] İki kullanıcı aynı ses kanalında: biri durum yazar → diğerinin kanal listesinde anında görünür; herkes çıkınca kaybolur.
- [ ] Mesajı 2 dk sonraya zamanla → gönderilir, çubuktan düşer; "Şimdi" ve "İptal" çalışır; izni olmayan kanalda bildirim gelir.
- [ ] Chrome'da yabancı dilde mesaj → Çevir → dil paketi iner → Türkçe çıktı; Electron'da harici sayfa açılır.

## Dalga 2 durumu

### B1 Seviye / XP `[x]` (kod tamam · test bekliyor)
- Tablolar: `member_levels`, `guild_level_configs` (migration `1762710000000-MemberLevels`).
- Mesaj: 15–25 XP, kişi başı **60 sn cooldown** (atomik SQL, çoklu instance güvenli). Ses: dakika × 4 XP,
  oturum bitince (en fazla 240 dk), AFK kanalı ve "XP yok" kanalları hariç. Bot hariç.
- Eğri: `5n² + 50n + 100` (`levelFromXp` ortak). Seviye atlama → rol ödülleri + SİSTEM bildirimi + `level:up` soketi.
- REST: `GET /guilds/:id/levels/leaderboard|me|members/:userId|config`, `PATCH …/config`, `POST …/config/resync-rewards`.
- UI: web/desktop kanal paneli → **Seviyeler** (lider tablosu + senin seviyen); sunucu ayarları → **Seviyeler**
  (aç/kapa, XP aralığı, ses XP, bildirim, rol ödülleri, XP'siz kanallar, geriye dönük ödül). Mobil: sunucu menüsü → Seviyeler.
- Varsayılan **açık** (yan etkisi yalnız bildirim); sunucu ayarından kapatılabilir.

### A1 Sesli mesaj `[x]` (kod tamam · test bekliyor)
- Ek tipine `voice`, `durationSec`, `waveform` (sunucuda `sanitizeVoiceAttachment` ile sınırlanır). En fazla 5 dk.
- Web/desktop: metin boşken gönder tuşu **mikrofona** dönüşür → kayıt şeridi (süre, seviye, iptal, gönder).
  MediaRecorder (opus/webm; Safari mp4). Oynatıcı: dalga formu, sarma, 1/1,5/2× hız.
- Mobil: expo-audio (m4a), aynı oynatıcı. **Ses kanalındayken mobil kayıt kapalı** (LiveKit ses oturumuyla çakışmasın).
- Düzeltme: `audio/webm` ekler yanlışlıkla video sanılıyordu (`isVideo`).

### A2 Soundboard `[x]` (kod tamam · test bekliyor)
- `guild_sounds` (migration `1762720000000-GuildSounds`). Sunucu başına 24 ses, ≤5,5 sn, ≤512 KB; URL yalnız
  kendi `sounds/<kullanıcı>/` yüklemen olabilir. Yönetim: MANAGE_GUILD.
- Çalma: soket `soundboard:play` (kanalda olmalı, sağır değil, kişi başı 2 sn). Her dinleyici **kendi cihazında**
  çalar (LiveKit'e karışmaz → sunucu yükü yok), kişisel soundboard ses düzeyi, aynı anda en fazla 3.
- UI: web/desktop ses odası kontrol çubuğunda 🎛 düğmesi (çal, ses düzeyi, ekle/sil). Mobil: ses odasında
  ses çipleri (çalma); ekleme web/desktop'tan.

### D1 "Ne kaçırdım?" `[x]` (kod tamam · test bekliyor) — **0 ₺**
- `GET /channels/:id/catchup` — son okumadan (veya açılıştaki okunmamış sayısından) bu yana: bahsetmeler + sana
  yanıtlar, en çok tepki alanlar, sabitlenenler, anketler, bağlantılar, en aktifler. Kural tabanlı, model yok.
- Chrome/Edge'de **Summarizer API** varsa "Yapay zekâ ile özetle (cihazında)" — mesajlar cihazdan çıkmaz.
- UI: kanal başlığında 📝 (15+ okunmamışta vurgulu), mesaja atla. Mobil: kanal başlığı → sayfa.

### Test listesi (Dalga 2)
- [ ] 2 mesaj arka arkaya → yalnız ilki XP; 5. seviyede ödül rolü gelir, bildirim düşer.
- [ ] Seste 3 dk kal, çık → ses dakikası/XP artar; AFK kanalında artmaz.
- [ ] Web'de sesli mesaj kaydet/gönder → mobilde oynat (ve tersi); 1,5× hız.
- [ ] Soundboard'a 3 sn mp3 ekle → kanaldakiler duyar, kanal dışı duymaz, sağır olan duymaz.
- [ ] 20+ okunmamış kanala gir → "Ne kaçırdım?" bahsetme ve öne çıkanları gösterir.

## C1 Oyun platformu + SDK + admin onayı `[x]` (kod tamam · test bekliyor)

**Akış:** herkes oyun oluşturur (taslak) → kendisi + testçiler sunucularda test eder → **incelemeye gönder** →
`admin.dracord.com.tr/games` onaylar / reddeder / askıya alır → onaylı oyun herkesin ses kanalı oyun listesinde.
Onaylı oyunun **adı veya adresi** değişirse otomatik yeniden incelemeye düşer.

- API (`apps/api/src/games`): tablolar `game_apps`, `game_sessions` (migration `1762730000000-GamePlatform`).
  - Geliştirici: `GET /games/mine`, `POST /games`, `PATCH|DELETE /games/:id`, `POST /games/:id/submit|secret|testers`.
  - Oturum: `GET /games/catalog`, `GET /games/sessions`, `POST /games/:id/sessions`, `POST /games/sessions/:sid/join|leave|launch`.
    Ses kanalında olmak zorunlu; ses kanalından çıkan oyuncu oturumdan düşer; son oyuncu çıkınca biter.
  - Oyun sunucusu: `POST /v1/games/verify` (`Authorization: Game <secret>`) → kimlik + oturum. Token 10 dk, oyuna özel `aud`.
  - Admin: `GET /games/admin/list`, `POST /games/admin/:id/review` (platform admin). Karar geliştiriciye bildirim olarak gider.
- `packages/embedded-sdk` (`@dracord/embedded-sdk`, npm'e açık, bağımlılıksız): `ready()`, oturum/token/görünürlük
  olayları, `setStatus` (ses kanalı durumu), `toast`, `openInvite`, `openExternal`, `close`; sunucu yardımcısı `verifyDracordToken`.
- Host: web/desktop ses odası kontrol çubuğunda 🎮 (başlat / katıl), oyun sahneyi kaplayan sandbox iframe
  (`GameFrame`: yalnız oyun origin'i + kendi iframe'i, token yalnız oyun origin'ine). Mobil: ses odasında oyun
  şeridi + tam ekran WebView köprüsü (oyun origin'ine kilitli gezinme).
- Geliştirici portalı: web **Ayarlar → Gelişmiş → Oyunlarım** (oluştur, düzenle, testçiler, gizli anahtar, gönder).
- Admin: **Oyunlar** sayfası (sekmeler, kontrol listesi, sandbox önizleme, onay/red/askı + gerekçe).
- Mintlify: `docs/mintlify/games/*` — genel bakış, hızlı başlangıç, SDK, doğrulama, çok oyunculu (COOMBIE örneği),
  mobil, yayın kuralları. Root `docs/docs.json` nav + `/games/*` yönlendirmeleri. `yarn docs:check` geçiyor.
- [x] `@dracord/embedded-sdk` npm publish (`publish-embedded-sdk.yml`, NPM_TOKEN ile manuel).
- [x] OpenAPI'ye `/v1/games/verify` eklendi.
- [x] COOMBIE'ye `connectFromDracord` entegrasyonu (oyun reposunda).

### Test listesi (C1)
- [ ] Ayarlar → Gelişmiş → Oyunlarım → Yeni oyun (`http://localhost:5173`) → anahtar bir kez görünür.
- [ ] Ses kanalı → 🎮 → oyun TEST etiketiyle görünür → başlat → iframe'de `ready()` bağlamı gelir.
- [ ] Testçi olmayan kullanıcı taslak oyuna katılamaz; testçi katılabilir.
- [ ] Oyun sunucusu `verify` ile 200; yanlış anahtar / süresi dolmuş token 401.
- [ ] İncelemeye gönder → admin onay → başka kullanıcının listesinde görünür; ad değişince yeniden incelemede.
- [ ] Mobilde mobil platformlu oyun açılır, "Çık" oturumdan düşürür.

## Kalan işler (2026-11-09 itibarıyla — sıradaki oturumda buradan devam)

Tamamlananlar: Faz 0.1 banner · 0.2 uzak kontrol (Windows) · Dalga 1 (A6, A5, D3) · Dalga 2 (B1, A1, A2, D1) · C1 oyun platformu.
Hepsi **kod tamam, canlıda test bekliyor** — test listeleri yukarıda.

### Öncelik 1 — yarım kalan kenarlar
- [x] Uzak kontrol: **Expo uygulamasında kontrol eden** — mobil artık ekran paylaşımını da gösteriyor (`voice/ScreenShareViewer.tsx`): dokun = tık, uzun bas = sağ tık, sürükle, iki parmak = kaydır, ⌨ klavye, tam ekran. Cihazda test bekliyor.
- [x] Uzak kontrol: **macOS kontrol edilen** (kod tamam, Mac'te test bekliyor; pencere paylaşımı henüz desteklenmiyor).
- [x] Uzak kontrol: paylaşanın fiziksel faresi oynayınca kontrolü geçici durdur.
- [x] Çeviri: Electron/Firefox/Safari'de cihaz üstü — `packages/ui/src/lib/translate-local.ts`: transformers.js 3.8.1 (jsDelivr, npm bağımlılığı yok) + opus-mt, Web Worker; ilk kullanımda boyut gösterip onay ister (→en ~110 MB, →tr ~300 MB ek). Hedef dil: tr/en. Mobil uygulama hâlâ tarayıcıya yönlendirir.
- [x] Soundboard: mobilde ses ekleme — Sunucu menüsü › **Sesler** sekmesi: mikrofondan ≤5 sn kayıt, dinle, sil (dosya seçici native modül ister → OTA'yı bozmamak için kayıt; dosyadan ekleme web/desktop'ta).
- [x] `@dracord/embedded-sdk` npm publish workflow (`.github/workflows/publish-embedded-sdk.yml`, manuel, `NPM_TOKEN` secret) + OpenAPI'ye `/v1/games/verify` (`game` güvenlik şeması, `GameTokenClaims`).
- [~] COOMBIE: Dracord köprüsü + sunucu doğrulaması + oturum başına ortak oda (oyun reposu, `docs/dracord.md`). Kalan: maç ağ kodu (oyun tarafıyla birlikte) ve oyunu portalda kaydet + `DRACORD_GAME_SECRET` (senin hesabınla).

### Öncelik 2 — Faz 3 menüsünün kalanı
- [x] B2 Sunucu istatistik paneli — `GET guilds/:id/stats?days=7|30|90` (MANAGE_GUILD, 5 dk önbellek). Mesajlar mevcut tablodan (geçmiş dahil); katılan/ayrılan + ses dakikası yeni `guild_stats_daily` sayaçlarından (bu sürümden itibaren). Web/desktop: Sunucu ayarları › İstatistikler; mobil: Sunucu menüsü › İstatistik.
- [x] B3 Sunucu tanıtım sayfası + özel adres — `dracord.com.tr/s/<adres>` (SSR, OG önizleme) ve `/invite/<adres>` süresiz davet. Ayar: web Sunucu ayarları › Tanıtım sayfası, desktop ayrı sekme (MANAGE_GUILD). Sayfa yalnız açıkça açılırsa görünür; mesaj göstermez, yalnız kilitsiz/izin kısıtı olmayan metin kanalı adları. Ayrıca: girişsiz davet açılınca girişten sonra davete dönülür; `returnUrl` açık yönlendirme (`//`) kapatıldı.
- [x] B4 Sunucu rozeti + profil vitrini — yönetici rozet etiketi (2–5 harf) + emoji belirler (Tanıtım sayfası bölümü); üye Ayarlar › Profil'de bir sunucu rozetini seçer; profil kartında (web/desktop/mobil) rozet + o sunucudaki seviye görünür. Üyelikten çıkınca / rozet kalkınca otomatik gizlenir. API: `showcase/*`.
- [x] C2 Turnuva modu — tek eleme 1v1 (tavla, bilardo, bowling, kelime, bilgi yarışması, harici oyun). Kayıt → rastgele tohum + otomatik bye → maç hazır bildirimi → iki oyuncu sonucu bildirir (uyuşursa ya da kaybeden kabul ederse biter; uyuşmazsa düzenleyiciye bildirim) → şampiyon bildirimi. Canlı güncelleme `tournament:update`. Web/desktop: sunucu menüsü › Turnuvalar (oluştur/yönet); mobil: Sunucu menüsü › Turnuva (oluştur/katıl/bildir/yönet, oyun odasına git).
  - [x] Okey 4'lü masa, lig (round-robin), çift eleme (C6). Okey sonucu da artık oyundan otomatik alınır (101 cezada elenen; masada tek kişi kalınca kazanan). Maç kartında **Oyun odasına git** (sunucuda o oyunun odası varsa).
- [x] C3 Haftalık görevler + sezon — her sunucuya her hafta 3 görev (mesaj / ses dakikası / XP; kademe hafta+sunucuya göre belirlenimli), tamamlanınca "Ödülü al" ile bir kez bonus XP (seviye atlatır). Haftalık ve aylık sezon skor tablosu (puan = kazanılan XP + görev ödülü), geçen sezonun ilk üçü. Yeni `member_weekly_stats` + `challenge_claims`; seviye sistemi kapalıysa kapalı. Web/desktop: Seviyeler penceresi; mobil: Seviyeler sekmesi. Sayım bu sürümden itibaren başlar.
- [x] C4 Oyun overlay iyileştirme — konuşan HUD artık sayfayı yeniden yüklemiyor (titreme yok, yerinde güncelleme); konum (4 köşe), aynı anda 1–6 kişi, aç/kapat; kendi mikrofon kapalı / sağır uyarısı; isteğe bağlı CPU/RAM/saat göstergesi. Ayar: Masaüstü › Ayarlar › Overlay › Konuşan HUD.
  - [x] Oyun FPS'i (Windows): Intel PresentMon 2.6.0 (MIT, SHA-256 sabit, derlemede indirilir) HUD'da en çok kare sunan oyunun FPS'ini gösterir. Yalnız seste + ayar açıkken çalışır. İzin yoksa tek seferlik "Etkinleştir" (Performance Log Users, SID ile — her dilde) → oturum yeniden açılınca izinsiz. Ayar: Masaüstü › Ayarlar › Overlay › Oyun FPS'i.
- [x] A3 Klip kaydı (desktop) — ses kanalında ekran paylaşımı varken kontrol çubuğunda **Klip**: arabelleği açar; "Klibi kaydet" ya da **Ctrl+Shift+K** (oyundayken de) son 30–60 sn'yi `Videolar/Dracord Klipleri` klasörüne .webm olarak yazar. Kendi paylaşımın ya da izlediğin paylaşım (görüntü + paylaşım sesi). İki kademeli MediaRecorder; ek kodlama yok. İzlenen paylaşımda kalite izlediğin kaliteyle aynıdır.
  - [x] Paylaşımsız oyun penceresinden klip, kırpma, kanala gönderme (C7).
- [x] A4 Ekran paylaşımına çizim — paylaşımın sol altında kalem: 6 renk, "çizimlerimi sil"; çizgiler herkeste canlı görünür, ~3,5 sn sonra solar (lazer kalem). Yalnız aynı ses kanalındakilere gider (sunucu doğrular, saniyede 40 mesaj sınırı). Desktop'ta paylaşan kişi çizimleri **kendi gerçek ekranında** da görür (şeffaf, tıklanamaz, yakalamaya girmeyen pencere; ekran paylaşımı — pencere paylaşımında yok). Mobil: çizimleri görür (çizim yok).
- [x] A7 Canlı altyazı (cihaz üstü, bütçe 0) — ses kontrol çubuğunda **Altyazı**: "Altyazıları göster" (izleyen) ve "Konuşmamı altyazıla" (konuşan, ayrı onay). Tanıma konuşanın cihazında: Chrome/Edge masaüstünde Web Speech `processLocally` (SODA dil paketi), Electron/Firefox'ta Whisper-base (~80 MB, bir kez, onaylı; transformers.js Worker, basit VAD ile parçalı). Bulut tanıma hiç kullanılmaz; yalnız metin aynı ses kanalına gider, saklanmaz; susturunca durur. Mobil: altyazıları görür.
  - [x] Altyazı + çeviri: **Altyazıları çevir** — başkalarının kesinleşen altyazısı cihazında senin diline çevrilir (Chrome/Edge yerleşik çevirmen, Electron/Firefox'ta opus-mt); orijinal altta küçük görünür.
  - [x] Mobilde kendi konuşmanı altyazılama (expo-speech-recognition; iOS'ta görüşmenin ses oturumunu paylaşır) + başkalarının altyazısını cihazda çevirme. **Yeni mağaza sürümü (0.2.0) ile gelir**; eski sürümde düğme görünmez (OTA güvenli, runtimeVersion değişmedi). Bazı cihazlar görüşme sırasında mikrofonu tanımaya vermeyebilir → açık hata mesajı.
- [x] D2 Otomatik moderasyon (model yok) — sunucu başına: yasaklı kelime/ifade (Türkçe + leet + aralıklı yazım normalize; kelime parçası yanlış pozitifine karşı sınırlı eşleşme) ve düzenli ifade (ReDoS riskli kalıplar reddedilir); spam: hız (10 sn), tekrar (30 sn), etiket, bağlantı, büyük harf, başka sunucu daveti, zalgo; tekrarlayan ihlalde otomatik zaman aşımı; rol/kanal muafiyeti (mesaj yönetenler ve botlar her zaman muaf); "Dene" kutusu; son 500 olay günlüğü. Ayar: Sunucu ayarları › Otomatik moderasyon (web), Moderasyon sekmesi (desktop). Not: hız/tekrar sayaçları API süreç belleğinde (çok örnekte örnek başına).
- [x] D4 Draco yardımcı bot (kural tabanlı, model yok) — `/draco <soru>` (Dracord özellikleri bilgi tabanı, 20 konu), `/sss <soru>` (sunucunun kendi SSS'i; soru + anahtar kelime eşleşmesi, Türkçe ek kırpma), `/zar [2d6]`, `/yazitura`, `/sec a | b | c`, `/seviye`. Yöneticiler Sunucu ayarları › **SSS ve Draco**'dan soru/cevap ekler; isteğe bağlı "?" ile biten mesaja güçlü eşleşmede otomatik yanıt (kanal başına dakikada bir, kanal seçilebilir). Komutlar slash listesinde görünür (web/desktop/mobil).
- [x] E2 Oturum / cihaz yönetimi — erişim belirteci artık oturum kimliği (`sid`) taşıyor ve her istekte doğrulanıyor (30 sn önbellek) → oturum kapatılınca belirteç anında geçersiz; soket bağlantıları da düşer ve istemci otomatik çıkış yapar. Yenilemede oturum kimliği korunur (yalnız belirteç döner). Cihaz bilgisi (tarayıcı/uygulama, işletim sistemi, son kullanım, IP son kısmı gizli). Ayarlar › Şifre ve Güvenlik › Oturumlar (web/desktop), Hesap Durumu (mobil): tek tek ya da "diğer tüm cihazlardan çıkış". "Çıkış yap" artık sunucudaki oturumu da kapatıyor. Eski sürüm belirteçleri (sid'siz) süresi dolana dek (≤7 gün) çalışır.
- [x] E1 Passkey (WebAuthn) — web: giriş ekranında **Passkey ile giriş yap**, Ayarlar › Şifre ve Güvenlik › Passkey'ler (ekle / adlandır / sil, en fazla 10). Sunucu doğrulaması @simplewebauthn/server (MIT); challenge 5 dk'lık imzalı durum belirtecinde, tek kullanımlık; kullanıcı doğrulaması zorunlu (passkey girişinde TOTP istenmez); sayaç geri gidişi reddedilir. Desktop (file:// kökeni) ve mobil (native modül → OTA bozulur) şimdilik yok. Ayar: WEBAUTHN_RP_ID / WEBAUTHN_ORIGINS (isteğe bağlı).
- [x] E3 Uçtan uca şifreli DM — isteğe bağlı (sohbet başına), çok cihazlı: X25519 cihaz anahtarları + mesaj başına anahtar (tweetnacl), 1:1 ve grup DM, güvenlik kodu, cihaz değişikliği uyarısı, ayarlarda cihaz listesi. Sınırlar: yalnız metin; arama/düzenleme/şikâyet içeriği yok; yeni cihaz eski mesajları okuyamaz. Mobil için yeni build gerekir (expo-crypto).

### Öncelik 3 — Faz 1 optimizasyon ve sağlamlık
- [x] Kopya kod ortak pakete: `useRemoteControl`, `buildSidebarCategories`, ayar bileşenleri (`SettingsPage/Section/Toggle/Select/Note/Slider`) artık `@dracord/ui`'da; web ve desktop-ui kopyaları silindi. Mobil için DOM'suz giriş `@dracord/ui/core` (`useScheduledMessages`, `useVoiceChannelStatuses`) — mobil kopyalar kaldırıldı. `Draco`, `NotificationBell`, `GuildEventsModal`, `AppTour` de `@dracord/ui`'da birleşti (2026-11-26): desktop etkinliklerde ilgilen (RSVP) + sahne etkinliği, hatırlatma erteleme kazandı; web Draco'su benzersiz SVG kimlikleri aldı.
- [x] E2E smoke (web) — `apps/e2e` (Playwright): herkese açık sayfalar (canlıya karşı 7/7 geçti), oturumlu sohbet (mesaj, Ctrl+V görsel yükleme, tam ekran önizleme) ve bağlantı kopması testleri. `yarn e2e:public` / `yarn e2e`; her dağıtımdan sonra `.github/workflows/e2e-smoke.yml`. Oturumlu testler için test hesabı + `E2E_REFRESH_TOKEN` + `E2E_CHANNEL` gerekir (bkz. `apps/e2e/README.md`).
  - [ ] Sonraki: Windows desktop E2E (Electron), ses/ekran paylaşımı/uzak kontrol (iki hesap + LiveKit gerektirir).
- [~] Performans — web ölçümü (canlı, 10 Mbps/40 ms): her herkese açık sayfa ~520 KB (sıkıştırılmış) / 1,8 MB JS indiriyordu; en büyük parça LiveKit (~600 KB) kök layout'tan geliyordu. Ana sayfa LCP 5,5 sn (oturum kontrolü bitene kadar yalnız maskot).
  - [x] LiveKit + ses sağlayıcısı (`VoiceGate`/`VoiceShell`) yalnız uygulama sayfalarında tembel yüklenir, bir kez yüklenince bağlı kalır (arama kopmaz); herkese açık sayfada boşta önceden ısıtılır.
  - [x] Ctrl+K araması yalnız oturum açıkken yüklenir; `@dracord/ui` `sideEffects: false` + `optimizePackageImports`.
  - [x] Ana sayfa içeriği oturum kontrolünü beklemeden sunucudan gelir (LCP).
  - [x] Yeniden ölçüm (2026-11-26, canlı, 10 Mbps/40 ms): giriş LCP 0,8 sn, indirme 0,5 sn, JS ~450 KB (önce ~520). Ana sayfada asıl yük ikon fontuydu (Material Symbols tüm eksenleriyle **3,9 MB**) → yalnız kullanılan FILL ekseni: **453 KB** (−%88). Desktop'ta FILL'siz font dolu ikonları boş gösteriyordu, o da düzeldi.
  - [ ] Desktop açılış süresi (Windows) ve mobil soğuk açılış: gerçek cihazda ölçülmeli.
- [x] Bağlantı dayanıklılığı — **hata düzeltildi:** socket.io v4'te `reconnect` Socket'te değil Manager'da yayıldığı için `onSocketReconnect` hiç çalışmıyordu ve yeniden bağlanınca kanal odalarına geri katılınmıyordu (açık kanala canlı mesaj gelmiyordu). SDK artık katılınan kanalları izleyip her yeniden bağlantıda tekrar katılıyor; sunucu bağlantıyı kendisi keserse (süresi dolmuş belirteç) belirteci yenileyip bağlanıyor; uyanma / `online` / sekme görünür olunca beklemeden bağlanıyor; mobilde AppState `active` aynı işi yapıyor. Açık sohbet (web/desktop/mobil) yeniden bağlanınca son 50 mesajı çekip kaçırılanları ekliyor (`mergeLatestMessages`).
- [x] Erişilebilirlik/kontrast taraması — herkese açık sayfalar (ana sayfa, giriş, indirme) koyu+açık temada axe WCAG 2 A/AA: **0 ihlal**; kalıcı test `apps/e2e/tests/a11y.public.spec.ts`. Uygulama içi kod taraması: adsız simge düğmesi 3 → 0, etiketsiz form alanı 13 → 0 (aria-label). Kalan: oturumlu ekranların axe taraması (test hesabı ile `signed-in` projesine eklenecek).
- [x] Repo temizliği: `apps/desktop` deneme betikleri/günlükleri ve `apps/mobile/console.log(m.width` (boş) depodan çıkarıldı, `.gitignore`'a eklendi. Kökteki `youtube-cookies.*` zaten gitignore'da ve depoda yok (yerel dosyan, dokunulmadı).

## Faz 4 — Yeni özellikler (karar 2026-11-18: hepsi)

Hepsi varsayılan kapalı/opsiyonel açılır, üç platform birlikte; ücretli AI yok. Sıra:

**Dalga 1** ✅
- [x] A8 Bas-konuş + sustur/sağırlaştır kısayolları — Ayarlar › Ses: ses etkinliği / bas-konuş, tuş ya da fare yan tuşu, bırakma gecikmesi, tık sesi. Windows masaüstünde oyun öndeyken de (PowerShell `GetAsyncKeyState`, native modül yok; kısayollar `globalShortcut`, yalnız ses kanalındayken). Web: sekme içi. Mobil: basılı tut düğmesi.
- [x] E5 KVKK — "Verilerimi indir" (tek JSON, akışlı, 10 dk'da bir); hesap silme 14 gün bekler, tüm cihazlardan çıkış, her yerde "Silmeyi iptal et"; süre dolunca otomatik silinir (sunucu sahipleri bekletilir).
- [x] E4 QR ile giriş — web/desktop giriş ekranında kendini yenileyen QR; telefonda dracord.com.tr/qr/… ya da uygulama (dracord://qr/…) onaylar; QR yalnız bilet kimliği taşır, oturum yalnız bekleyen cihaza bir kez verilir.
- [x] B5 Katılış ekranı (kurallar + sorular → rol + kanal önerisi) + tepki rolleri; yalnız temel izinli roller dağıtılabilir.
- [x] C5 Takım ara ilanları — oyun, kişi, rank, ses kanalı, süre; satır kilidiyle katılım, canlı güncelleme.

**Dalga 2** ✅
- [x] B7 Çekiliş (adil kripto çekiliş, erken bitir, yeniden çek) + doğum günü kutlaması (gün/ay, isteğe bağlı, 09:00 TR, günün rolü).
- [x] B8 Yavaş mod + duyuru kanalı takibi (Dracord-Bot kaynağıyla kopyalar).
- [x] B9 Yıldız panosu.
- [x] G1 Kanal medya galerisi (görsel/video/dosya, mesaja git).
- [x] B6 Destek talebi (özel kanal, ekip rolleri, kayıt kanalı, kapat/yeniden aç).
- [x] Ek: kenar çubuğu araçları tek ikon satırı; dar ekranda kanal başlığı "⋮" menüsü; seste olmayan üyeyi sürükleyince "Katıl / Şimdi değil" çağrısı (zorla bağlama yok); masaüstü/mobil moderatör taşımasını izler.

**Dalga 3** ✅
- [x] A9 RNNoise — masaüstünde gürültü engelleme artık gerçekten çalışıyor (önceden yalnız bayrak değişiyordu); web'de Güçlü (DeepFilterNet) / Hafif (RNNoise) seçimi, RNNoise yedek. Wasm satır içi (file:// uyumlu).
- [x] A10 Kamera arka planı — bulanık (hafif/çok) ya da 5 hazır arka plan; cihazda işlenir (MediaPipe, @livekit/track-processors).
- [x] F1 Profil süsleri — 8 avatar süsü + 5 profil efekti, ücretsiz, yalnız CSS.
- [x] E6 Passkey masaüstü/mobil — dracord.com.tr/auth/passkey-handoff sistem tarayıcısında doğrular, oturum dracord://oauth ile uygulamaya döner (OTA güvenli).
- [x] G2 Mobil veri tasarrufu — görseller dokununca, önizleme görselsiz, aramada düşük video katmanı + 24 kbps mikrofon (elle açılır; hücresel algılama native modül ister).

**Dalga 4** ✅
- [x] G3 Beyaz tahta — her kanalda ortak 16:9 tahta (kalem, fosforlu, sürükleyerek silgi, 8 renk, 3 kalınlık, geri al, PNG, temizle); canlı. Temizleme Mesajları yönet izni (DM'de herkes). Web/desktop başlıkta + ⋮, mobil parmakla çizim.
- [x] C6 Turnuva devamı — biçimler: tek eleme, lig (puan durumu, ikili averaj), 4'lü masa (okey; masa kazananı üst tura). Tavla/bilardo/bowling'de maçın oyuncuları sunucunun oyun kanalında oynayınca sonuç kendiliğinden işlenir ("sonuç oyundan"). Çift eleme yapılmadı (lig onun yerine).
- [x] C7 Klip devamı (desktop) — paylaşım/ses gerekmeden oyun penceresinden klip (Ayarlar › Overlay › Klipler; yalnız yerel), düzenleyici: kırp, kırpılmışı kaydet, kanala gönder (50 MB üstü küçültülür).
- [x] F2 Sunucu abonelikleri — para Dracord'dan geçmez: sahip kademe (rol, avantaj, fiyat metni, kendi https ödeme sayfası) tanımlar; üyeliği elle (süreli/süresiz) ya da kodla verir; rol otomatik verilir, süre dolunca alınır. Web/desktop; mobil: Sunucu menüsü › Abonelik.

## Faz 5 — Yeni özellikler (karar 2026-11-26: hepsi)

Hepsi isteğe bağlı, ücretli API yok, mevcut mobil sürümleri bozmaz (yeni kanal türü / native modül eklenmedi).

- [x] **Yıl Özeti (Dracord Wrapped)** — `GET users/me/recap?year=`: mesaj, ses saati, en çok yazılan sunucu/kanal/kişi, tepkiler, oyun ve turnuvalar, ay ay etkinlik, "kişilik". Hikâye kartları + paylaşılabilir görsel (web/desktop), metin paylaşımı (mobil). Aralıkta banner. Ayarlar › Seri ve Yıl Özeti. 6 saat önbellek, yeni indeksler.
- [x] **Günlük seri** — mesaj atmak ya da 5+ dk seste kalmak günü sayar (İstanbul gece yarısı). Her 7 günde bir dondurucu (en fazla 2) kaçırılan günü kurtarır. Rozetler 3/7/14/30/50/100/200/365 gün; profil kartında 🔥 seri + rozet. Kullanıcı başı günde en fazla bir DB yazımı.
- [x] **Mahalle (konumlu ses)** — ses kanalında 2B harita (meydan, çay bahçesi, kahvehane, park, sahil); yanına yürüdüğünü yüksek, uzaktakini kısık duyarsın (12–45% mesafe, yumuşak düşüş). Konum yalnız aynı kanaldakilere gider, saklanmaz. Girmeyenler tam ses duyar/duyulur. Web/desktop (kontrol çubuğu › Mahalle); mobil: ses odası başlığında 🏘️ (dokun/sürükle ile yürü, kazanç LiveKit izine `setVolume` ile uygulanır — yeni mağaza sürümü).
- [x] **Sunucu yedeği ve şablonlar** — roller (izinleriyle), kategoriler, kanallar ve rol bazlı kanal izinleri JSON olarak iner; aynı sunucuya geri yüklenir (yalnız ekler, aynı adlıları atlar) ya da "bu yapıyla yeni sunucu" / "dosyadan yeni sunucu". Mesaj ve üye girmez. Geri yükleme yalnız sahip; dakikada bir.
- [x] **Görev panosu (kanban)** — her metin kanalında **Pano**: sütunlar (yöneticiler), kartlar (yazabilen herkes), sürükle-bırak, atama, etiket, son tarih, "benim kartlarım"; canlı. Mobilde sütun sekmeleri + dokun-taşı. Yeni kanal türü yerine sekme: eski mobil sürümler bozulmaz.
- [x] **COOMBIE ↔ Dracord** — oyun bitince skor/leş/süre/MVP profile işlenir (en iyi puan rozeti); solo ya da MVP koşu ses kanalı sohbetine bot mesajı. Oyun sunucusu `DRACORD_GAME_SECRET` ile imzalar (istemcide sır yok).
- [x] **Odak zamanlayıcısı (Pomodoro)** — kanal başına ortak sayaç (25/5, 50/10, 90/15; her 4 turda uzun mola); evre başlangıç anından hesaplanır (sunucu zamanlayıcısı yok, yeniden başlatmaya dayanıklı). Zil (web/desktop), titreşim (mobil).
- [x] **Yayın bildirimleri** — YouTube (RSS, anahtar gerekmez: yeni video/yayın), Twitch (Helix; `TWITCH_CLIENT_ID/SECRET`) ve **Kick** (resmî public API; `KICK_CLIENT_ID/SECRET`, kick.com/settings/developer — ücretsiz, kapsam gerekmez). Sunucu ayarları › Yayın bildirimleri; özel mesaj şablonu, "Dene". Birden çok API kopyasında satır sahiplenme ile tek bildirim.
- [x] Dağıtım düzeltmesi: tablo listesi `head` ile kesilince SIGPIPE deploy'u düşürüyordu → yalnız tablo sayısı yazılıyor.

### Test listesi (Faz 5)
- [ ] İki hesap aynı ses kanalında Mahalle'yi açar; biri uzaklaşınca ses kısılır, yaklaşınca açılır.
- [ ] Pano: iki pencerede kart taşı → diğerinde anında görünür.
- [ ] Odak: biri başlatır, diğer kullanıcıda aynı sayaç ve evre değişiminde zil.
- [ ] YouTube kanalı ekle → bir sonraki videoda bot mesajı; Twitch için anahtarlar eklenince canlı yayın.
- [ ] Sunucu yedeğini indir, "dosyadan yeni sunucu" ile kur; roller/kanallar/izinler aynı mı.
- [ ] Yıl Özeti kartları ve paylaşım görseli; Aralık banner'ı.
- [ ] Seri: iki gün üst üste mesaj → 2 günlük seri; profil kartında 🔥.
- [ ] COOMBIE: Dracord'dan açılan koşu bitince profilde oyun satırı ve en iyi puan.

## Karar bekleyen sorular

1. ~~Faz 0.2 hemen mi?~~ → beklemede. Kaçış kısayolu tercihi başlarken sorulacak.
2. ~~Uzak kontrol kapsamı~~ → önce Windows, sonra mobil kontrol eden + macOS kontrol edilen.
3. ~~İlk dalga~~ → dört grup; sıra yukarıda (onay bekliyor).
4. ~~COOMBIE taşıma~~ → oyunun kendi sunucusu.
5. ~~SDK kapsamı~~ → herkese açık, yayın onayı admin'de.
6. ~~AI bütçesi~~ → 0; cihaz üstü + yedek.

## Değişiklik günlüğü
- 2026-11-08 — Belge oluşturuldu. Keşfet banner kontrastı düzeltildi (web + desktop).
  `.claude/` altına caveman, ui-ux-pro-max ve ECC (seçilmiş) yetenekleri eklendi.
- 2026-11-09 — Kararlar işlendi: ilk dalga 4 grup, COOMBIE kendi sunucusu.
- 2026-11-09 — Her şey yapılacak; AI bütçesi 0 (cihaz üstü); SDK açık + admin onayı. Uzak kontrol (Windows) kodu tamamlandı.
- 2026-11-09 — Dalga 1 (A6 ses durumu, A5 zamanlama, D3 çeviri) kodu tamamlandı; typecheck: api/web/desktop-ui/mobile/ui/sdk temiz.
- 2026-11-09 — Dalga 2 (B1 seviye/XP, A1 sesli mesaj, A2 soundboard, D1 ne kaçırdım) kodu tamamlandı; typecheck temiz.
- 2026-11-09 — C1 oyun platformu: API + embedded SDK + web/desktop/mobil host + geliştirici portalı + admin onay + Mintlify belgeleri.
- 2026-11-09 — Öncelik 1 kapandı: mobil uzak kontrol (kontrol eden + ekran izleme), macOS kontrol edilen, fiziksel fare önceliği, mobil soundboard kaydı, embedded-sdk publish + OpenAPI, Electron/Firefox çevirisi, COOMBIE köprüsü (oyun reposunda).
- 2026-11-18 — Bildirilen hatalar: (1) ses kanalına katılırken "could not establish signal connection" —
  istemciler artık LiveKit'e önce `rtc.dracord.com.tr`, olmazsa aynı sunucuya `api.dracord.com.tr/livekit`
  (nginx `/livekit/` → livekit, `LIVEKIT_FALLBACK_URLS`) üzerinden bağlanıyor, listeyi kısa bir aradan sonra
  bir kez daha deniyor ve sonunda anlaşılır bir Türkçe mesaj gösteriyor (`connectVoiceWithFallback`,
  `@dracord/sdk`; web/desktop/mobil). (2) Masaüstü Google girişi: uygulama içi pencere kalıyor (Electron
  izleri user agent'tan çıkarıldı, sayfa yüklenemezse uyarı) + giriş ekranında **"ya da tarayıcıda aç"**:
  varsayılan tarayıcıda giriş, `dracord://` bağlantısıyla uygulamaya dönüş. Desktop için yeni sürüm gerekir.
- 2026-11-18 — Masaüstü: Google girişinden sonra "Failed to fetch" — giriş bilgisi artık hemen saklanıyor,
  profil isteği ağ hatasında 5 kez deneniyor; olmazsa "Tekrar dene / Giriş ekranı". Açılışta ağ hatası
  oturumu silmiyor (yalnız sunucu reddederse). `withNetworkRetry` / `isNetworkFailure` (`@dracord/sdk`).
- 2026-11-18 — Masaüstü açılış güncellemesi (Windows): uygulama her açılışta (giriş yapılmamış olsa da) ana
  pencereden önce küçük bir pencerede güncellemeyi kontrol ediyor; yeni sürüm varsa ilerleme çubuğuyla indirip
  sessiz kuruyor ve yeniden açılıyor. Kontrol 10 sn / indirme 4 dk'yı aşarsa uygulama açılır, indirme arka
  planda sürer, kapatınca kurulur. Ayar: Sistem › Otomatik güncelleme. COOMBIE işi nginx'i yalnız değişince yeniler.
- 2026-11-19 — Dalga 4 kapandı (G3, C6, C7, F2). Müzik: YouTube "Mix" bağlantıları (list=RD…) tek şarkıya
  indiriliyor ("This playlist type is unviewable" hatası); proxy + YouTube cookie artık **Yönetim › Müzik botu**
  sayfasından girilir (.env'yi ezer, 30 sn'de devreye girer, son deneme sonucu görünür). Müzik botu artık her
  deploy'da CI'da derlenip güncelleniyor. Masaüstü güncellemeleri artık fark indirmesi yapıyor (latest*.yml tag
  adreslerine işaret ediyor; önceden her sürümde ~150 MB'ın tamamı iniyordu).
- 2026-11-26 — Faz 5 (8 özellik) + kalanlar: okey sonucu oyundan, maç odasına git, altyazı çevirisi, 4 kopya bileşen
  ortak pakete, ikon fontu 3,9 MB → 453 KB, deploy SIGPIPE düzeltmesi. Birim testleri: seri, odak, Mahalle, yayın akışı, okey sonucu.
- 2026-11-27 — Kick yayın bildirimleri; Next.js 16.4.6 (7 orta düzey güvenlik açığı kapandı); masaüstü sürümü artık
  ortak paket değişikliklerinde de çıkar; oyun FPS'i (PresentMon); mobil kendi altyazın + cihaz üstü çeviri
  (mağaza sürümü 0.2.0, elle tetiklenen "Mobile store build" iş akışı); Mac mikrofon izni ve avatar halkası düzeltmeleri.
