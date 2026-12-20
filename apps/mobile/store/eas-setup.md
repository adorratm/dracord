# Mağaza yayını — Google Play + App Store (EAS)

Native klasörler (`android/`, `ios/`) artık **git'te değil**: EAS her derlemede `app.json` + eklentilerden
üretir (Expo CNG). Yerelde emülatör için: `npx expo prebuild --clean` (ilk sefer ya da native bağımlılık değişince).

## 1. Bir kez: EAS projesi

```bash
cd apps/mobile
npx eas-cli@latest login            # Expo hesabın
npx eas-cli@latest init             # app.json → extra.eas.projectId yazılır
npx eas-cli@latest update:configure # app.json → updates.url yazılır
```

Sonra `app.json` → `updates.enabled: true` yap (OTA için). `runtimeVersion` artık
`{ "policy": "appVersion" }`: her `version` (0.2.0 …) kendi OTA kanalını alır, eski mağaza sürümü yeni native koda
uymayan güncelleme almaz.

## 2. Google Play

1. Play Console → **Uygulama oluştur** → paket adı `com.dracord.mobile`.
2. Service account JSON: `apps/mobile/secrets/google-play-service-account.json` (gitignore'da).
   Play Console → **Kullanıcılar ve izinler** → bu service account e-postasını davet et → *Sürümleri yönet* izni.
3. **İlk AAB elle yüklenmeli** (Google API ile ilk yüklemeye izin vermiyor):
   ```bash
   npx eas-cli build -p android --profile production
   ```
   Çıkan `.aab` dosyasını Play Console → Test → **Dahili test** → yeni sürüm → yükle.
4. Sonrakiler otomatik: `npx eas-cli submit -p android --profile production --latest`
   (eas.json: `track: internal`, `releaseStatus: draft` — Play Console'dan incelemeye gönderirsin).
5. Formlar: Veri güvenliği → `privacy-labels.md`; Ön plan hizmeti türleri (mikrofon, kamera, medya oynatma,
   medya yansıtma) için kısa video/açıklama iste; hedef kitle 13+; içerik derecelendirme anketi; hesap silme URL'si
   `https://dracord.com.tr/settings/account-status`.

CI (GitHub Actions `mobile-build.yml`, `--auto-submit`) için service account'u bir kez EAS'a yükle:
`npx eas-cli credentials -p android` → *Google Service Account* → JSON'u seç. Böylece buluttaki gönderim dosyayı aramaz.

## 3. App Store

1. Apple Developer → Identifiers → App ID `com.dracord.mobile`: **Sign In with Apple**, **Push Notifications** açık.
2. App Store Connect → **Yeni uygulama** (paket kimliği aynı, SKU `dracord-mobile`).
3. Derle + gönder (sertifika/profili EAS kendisi oluşturur, Apple hesabınla giriş ister):
   ```bash
   npx eas-cli build -p ios --profile production
   npx eas-cli submit -p ios --profile production --latest
   ```
   İlk `submit` App Store Connect uygulamasını sorar; kalıcı olsun diye `eas.json` → `submit.production.ios`'a
   `ascAppId` (App Store Connect › Uygulama Bilgileri › Apple ID) ve `appleTeamId` ekleyebilirsin.
4. **Şifreleme (export compliance):** uygulama uçtan uca şifreli DM (X25519 / tweetnacl) içeriyor. App Store Connect
   "standart dışı şifreleme kullanıyor musunuz?" diye sorar; uygun yanıtı sen ver (yanıtı kalıcı yapmak istersen
   `ios.infoPlist.ITSAppUsesNonExemptEncryption` ekle).
5. İnceleme notları: test hesabı (e-posta + şifre) ver — Google/Apple ile giriş dışında **Passkey** de var; inceleyici
   için bir demo sunucusu ve ses kanalı bırak. Hesap silme: Ayarlar › Hesap Durumu.
6. Gizlilik etiketleri → `privacy-labels.md`. Uygulama-düzeyi privacy manifest `app.json` → `ios.privacyManifests`.

## 4. Sürüm numaraları

`eas.json` → `appVersionSource: remote` + `autoIncrement`: build numarası / versionCode EAS'ta tutulur ve her
production derlemede artar. Görünen sürüm `app.json` → `version` (şu an 0.2.0).

## Kontrol listesi

- [ ] `eas init` + `update:configure` (projectId ve updates.url doldu)
- [ ] Play: ilk AAB elle dahili teste, sonra `eas submit`
- [ ] Play: Veri güvenliği, ön plan hizmeti beyanı, içerik derecelendirme, hedef kitle
- [ ] iOS: App ID yetenekleri (Apple ile giriş, Push), App Store Connect kaydı
- [ ] iOS: şifreleme beyanı, test hesabı, ekran görüntüleri (6.9" ve 6.5" iPhone, 13" iPad — `supportsTablet: true`)
- [ ] İki mağaza: gizlilik `https://dracord.com.tr/legal/privacy`, destek e-postası
