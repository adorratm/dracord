const {
  app,
  BrowserWindow,
  ipcMain,
  shell,
  Tray,
  Menu,
  nativeImage,
  screen,
  session,
  desktopCapturer,
  systemPreferences,
  dialog,
  globalShortcut,
} = require('electron');
const path = require('path');
const fs = require('fs');
const { registerGameOverlay } = require('./desktop-overlay');
const { registerWatchPartyAdblock } = require('./desktop-adblock');

// Electron varsayılan cache klasörü Windows'ta kilitlenebiliyor (Access denied).
// ready olmadan önce ayrı userData + GPU disk cache kapat.
app.setName('Dracord');
try {
  app.setPath('userData', path.join(app.getPath('appData'), 'Dracord'));
} catch {
  // ignore
}
app.commandLine.appendSwitch('disable-gpu-shader-disk-cache');
app.commandLine.appendSwitch('disable-gpu-program-cache');
app.commandLine.appendSwitch('disk-cache-size', '1');
// WebRTC STUN DNS (-105): Chromium AsyncDns Windows'ta sık bozuluyor
app.commandLine.appendSwitch('disable-features', 'AsyncDns');
// Windows: Chromium AV1 donanım kodlamayı (WebRTC) varsayılan olarak KAPALI tutar; ekran
// paylaşımında AV1 seçilince işlemciyle kodlanıyor, RTX 40 / RX 7000 / Arc'ta bile 6 fps ve
// bulanık görüntü. Donanım kodlayıcı yoksa uygulama H.264'e düşer (share-codec.ts).
if (process.platform === 'win32') {
  app.commandLine.appendSwitch('enable-features', 'WebRtcAV1HWEncode');
}
// IPv6 AAAA hatalarını azalt (STUN lookup)
app.commandLine.appendSwitch('disable-ipv6');
// Peer join/leave UI tonları jest olmadan da çalsın
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

/** Web istemcisi origin’i — API CORS + YouTube embed Referer için */
const DESKTOP_WEB_ORIGIN = 'https://dracord.com.tr';

/**
 * Renderer origin (localhost:5173 / file://) prod CORS allowlist'te değil → Failed to fetch.
 * API isteklerinde Origin'i web istemcisi gibi gönder.
 *
 * Paketli app file:// yükler; YouTube embed Referer olmadan Error 153 verir.
 * YouTube/Vimeo isteklerine geçerli https Referer enjekte et.
 */
function registerApiOriginBridge() {
  const ses = session.defaultSession;

  ses.webRequest.onBeforeSendHeaders(
    {
      urls: [
        'https://api.dracord.com.tr/*',
        'http://localhost:4000/*',
        'http://127.0.0.1:4000/*',
      ],
    },
    (details, callback) => {
      callback({
        requestHeaders: {
          ...details.requestHeaders,
          Origin: DESKTOP_WEB_ORIGIN,
        },
      });
    },
  );

  ses.webRequest.onBeforeSendHeaders(
    {
      urls: [
        '*://*.youtube.com/*',
        '*://*.youtube-nocookie.com/*',
        '*://*.googlevideo.com/*',
        '*://*.ytimg.com/*',
        '*://*.vimeo.com/*',
        '*://*.vimeocdn.com/*',
      ],
    },
    (details, callback) => {
      const headers = { ...details.requestHeaders };
      for (const name of Object.keys(headers)) {
        if (name.toLowerCase() === 'referer') delete headers[name];
      }
      // file:// / null origin’den gelen isteklerde Referer düşer → Error 153
      headers.Referer = `${DESKTOP_WEB_ORIGIN}/`;
      callback({ requestHeaders: headers });
    },
  );
}

/** Renderer'dan gelen ekran/pencere seçimi (getDisplayMedia öncesi) */
/** @type {{ sourceId: string, systemAudio: boolean } | null} */
let pendingDisplayMediaSelection = null;

/**
 * macOS mikrofon/kamera izni: zaten verildiyse sormaz; ilk seferde sistem penceresini açar.
 * Reddedildiyse Sistem Ayarları › Gizlilik › Mikrofon'u açmayı önerir (tek sefer).
 */
let macPrivacyHintShown = false;
async function ensureMacMediaAccess(mediaTypes) {
  const wanted = [];
  if (mediaTypes.includes('audio')) wanted.push('microphone');
  if (mediaTypes.includes('video')) wanted.push('camera');
  if (!wanted.length) return true;
  for (const kind of wanted) {
    const status = systemPreferences.getMediaAccessStatus(kind);
    if (status === 'granted') continue;
    if (status === 'not-determined') {
      const ok = await systemPreferences.askForMediaAccess(kind);
      if (ok) continue;
    }
    // denied / restricted: macOS bir daha sormaz — kullanıcıyı ayara yönlendir
    if (!macPrivacyHintShown) {
      macPrivacyHintShown = true;
      const pane = kind === 'microphone' ? 'Privacy_Microphone' : 'Privacy_Camera';
      const label = kind === 'microphone' ? 'Mikrofon' : 'Kamera';
      const { response } = await dialog.showMessageBox({
        type: 'warning',
        buttons: ['Ayarları aç', 'Kapat'],
        defaultId: 0,
        message: `Dracord için ${label.toLowerCase()} izni kapalı`,
        detail: `Sistem Ayarları › Gizlilik ve Güvenlik › ${label} bölümünde Dracord'u aç, sonra uygulamayı yeniden başlat.`,
      });
      if (response === 0) void shell.openExternal(`x-apple.systempreferences:com.apple.preference.security?${pane}`);
    }
    return false;
  }
  return true;
}

/**
 * macOS ekran kaydı izni (TCC). Ad-hoc imzalı sürümlerde her güncelleme imzayı değiştirir;
 * listede "açık" görünen eski kayıt yeni sürüm için geçersiz kalır → getSources hata verir
 * ya da yalnızca duvar kağıdını döndürür. Kullanıcıyı doğru ayara yönlendir.
 */
const MAC_SCREEN_PERMISSION_MESSAGE =
  'macOS ekran kaydı izni yok. Sistem Ayarları › Gizlilik ve Güvenlik › Ekran ve Sistem Sesi Kaydı bölümünde Dracord’u aç, sonra Dracord’u tamamen kapatıp yeniden başlat.';
let macScreenHintAt = 0;
async function macScreenPermissionHint() {
  // aynı oturumda art arda pencere açma (10 sn)
  if (Date.now() - macScreenHintAt < 10_000) return;
  macScreenHintAt = Date.now();
  const { response } = await dialog.showMessageBox({
    type: 'warning',
    buttons: ['Ayarları aç', 'Kapat'],
    defaultId: 0,
    message: 'Ekran paylaşımı için macOS izni gerekli',
    detail:
      'Sistem Ayarları › Gizlilik ve Güvenlik › Ekran ve Sistem Sesi Kaydı bölümünde Dracord’u aç.\n\n' +
      'Dracord listede zaten açıksa: güncelleme sonrası eski izin geçersiz kalmış olabilir. ' +
      'Dracord’u seçip “−” ile kaldır, “+” ile tekrar ekle (veya kapatıp aç).\n\n' +
      'Ardından Dracord’u tamamen kapat (⌘Q) ve yeniden aç.',
  });
  if (response === 0) {
    void shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture');
  }
}

async function listDesktopCaptureSources() {
  const mac = process.platform === 'darwin';
  const granted = !mac || systemPreferences.getMediaAccessStatus('screen') === 'granted';
  let sources;
  try {
    // izin yokken de çağır: ilk seferde macOS izin penceresini açar ve Dracord'u listeye ekler
    sources = await desktopCapturer.getSources({
      types: ['screen', 'window'],
      thumbnailSize: { width: 320, height: 180 },
      fetchWindowIcons: true,
    });
  } catch (err) {
    console.warn('[desktop] getSources failed', err);
    if (mac) {
      void macScreenPermissionHint();
      throw new Error(MAC_SCREEN_PERMISSION_MESSAGE);
    }
    throw new Error('Ekran kaynakları alınamadı. Uygulamayı yeniden başlatıp tekrar dene.');
  }
  if (!granted) {
    console.warn('[desktop] screen capture permission not granted');
    void macScreenPermissionHint();
    throw new Error(MAC_SCREEN_PERMISSION_MESSAGE);
  }
  return sources.map((s) => ({
    id: s.id,
    name: s.name,
    displayId: s.display_id || '',
    thumbnail: s.thumbnail && !s.thumbnail.isEmpty() ? s.thumbnail.toDataURL() : '',
    appIcon: s.appIcon && !s.appIcon.isEmpty() ? s.appIcon.toDataURL() : null,
    kind: s.id.startsWith('screen:') ? 'screen' : 'window',
  }));
}

/** getDisplayMedia / ekran paylaşımı — seçici + sistem sesi (loopback) */
function registerMediaCaptureHandlers() {
  const ses = session.defaultSession;

  ses.setPermissionRequestHandler((_wc, permission, callback, details) => {
    const allow = [
      'media',
      'display-capture',
      'mediaKeySystem',
      'fullscreen',
      'notifications',
      'clipboard-sanitized-write',
    ].includes(permission);
    if (!allow) return callback(false);
    // macOS: sistem (TCC) iznini uygulama adına iste; yoksa Chromium kendi isteğini
    // her bağlantıda yeniden tetikler ve "İzin ver" kalıcı olmaz.
    if (process.platform === 'darwin' && permission === 'media') {
      const types = Array.isArray(details && details.mediaTypes) ? details.mediaTypes : ['audio'];
      ensureMacMediaAccess(types).then(callback, () => callback(false));
      return;
    }
    callback(true);
  });

  ses.setPermissionCheckHandler((_wc, permission) => {
    return [
      'media',
      'display-capture',
      'mediaKeySystem',
      'fullscreen',
      'notifications',
      'clipboard-sanitized-write',
    ].includes(permission);
  });

  ipcMain.handle('desktop-capturer:get-sources', async () => listDesktopCaptureSources());

  ipcMain.handle('desktop-capturer:set-selection', (_event, selection) => {
    if (
      !selection ||
      typeof selection.sourceId !== 'string' ||
      !selection.sourceId
    ) {
      pendingDisplayMediaSelection = null;
      return { ok: false };
    }
    pendingDisplayMediaSelection = {
      sourceId: selection.sourceId,
      systemAudio: Boolean(selection.systemAudio),
    };
    return { ok: true };
  });

  ipcMain.handle('desktop-capturer:clear-selection', () => {
    pendingDisplayMediaSelection = null;
    return { ok: true };
  });

  if (typeof ses.setDisplayMediaRequestHandler === 'function') {
    ses.setDisplayMediaRequestHandler(
      async (_request, callback) => {
        try {
          const selection = pendingDisplayMediaSelection;
          pendingDisplayMediaSelection = null;
          const sources = await desktopCapturer.getSources({
            types: ['screen', 'window'],
            thumbnailSize: { width: 0, height: 0 },
            fetchWindowIcons: false,
          });
          if (!sources.length) {
            callback({});
            return;
          }
          const picked = selection
            ? sources.find((s) => s.id === selection.sourceId)
            : null;
          const video = picked || sources.find((s) => s.id.startsWith('screen:')) || sources[0];
          // Uzak kontrol: inject hedefi = paylaşılan ekran/pencere (DPI + çoklu monitör)
          try {
            require('./remote-input').setShareSource({ id: video.id, displayId: video.display_id });
          } catch {
            /* ignore */
          }
          const wantAudio = selection ? selection.systemAudio : true;
          // Windows: loopback = masaüstü/uygulama sesleri (Chrome "sistem sesini paylaş")
          callback({
            video,
            audio: wantAudio && process.platform === 'win32' ? 'loopback' : undefined,
          });
        } catch (err) {
          console.error('[desktop] displayMedia handler', err);
          pendingDisplayMediaSelection = null;
          if (process.platform === 'darwin') void macScreenPermissionHint();
          callback({});
        }
      },
      // Kendi seçicimizi kullanıyoruz (Windows'ta sistem picker yok)
      { useSystemPicker: false },
    );
  }
}

/** Sadece açıkça istenirse Vite; aksi halde paketli ui/ (ERR_CONNECTION_REFUSED önlenir) */
const preferVite = process.env.DRACORD_ELECTRON_DEV === '1';

// Windows: kendi başlık çubuğumuz (küçült/büyüt/kapat uygulamanın üst barında). macOS'ta
// yerel trafik ışıkları kalır. DRACORD_FRAMELESS=true/false ile zorlanabilir.
const frameless =
  process.env.DRACORD_FRAMELESS !== undefined
    ? process.env.DRACORD_FRAMELESS === 'true'
    : process.platform === 'win32';

/** @type {BrowserWindow | null} */
let mainWindow = null;
/** @type {Tray | null} */
let tray = null;
/** @type {boolean} */
let trayEnabled = true;

function systemPrefsFile() {
  return path.join(app.getPath('userData'), 'system-prefs.json');
}

function readStoredSystemPrefs() {
  try {
    const raw = fs.readFileSync(systemPrefsFile(), 'utf8');
    const parsed = JSON.parse(raw);
    return {
      openOnStartup: Boolean(parsed.openOnStartup),
      minimizeToTray:
        parsed.minimizeToTray === undefined ? true : Boolean(parsed.minimizeToTray),
      autoUpdate: parsed.autoUpdate === undefined ? true : Boolean(parsed.autoUpdate),
    };
  } catch {
    return { openOnStartup: false, minimizeToTray: true, autoUpdate: true };
  }
}

function writeStoredSystemPrefs(prefs) {
  try {
    fs.mkdirSync(app.getPath('userData'), { recursive: true });
    fs.writeFileSync(systemPrefsFile(), JSON.stringify(prefs, null, 2), 'utf8');
  } catch (err) {
    console.warn('[system-prefs] write', err);
  }
}

function quoteDesktopExecArg(p) {
  if (!/[\s"]/.test(p)) return p;
  return `"${String(p).replace(/"/g, '\\"')}"`;
}

/** Windows: paket yolu; Linux: ~/.config/autostart; macOS: login items */
function loginItemLaunchOptions() {
  if (process.platform !== 'win32') return {};
  if (app.isPackaged) {
    return { path: process.execPath, args: [] };
  }
  // Dev: electron.exe + apps/desktop dizini
  return { path: process.execPath, args: [path.resolve(__dirname)] };
}

function linuxAutostartPath() {
  const home = app.getPath('home');
  return path.join(home, '.config', 'autostart', 'dracord.desktop');
}

function applyLinuxAutostart(enabled) {
  const desktopPath = linuxAutostartPath();
  if (!enabled) {
    try {
      fs.unlinkSync(desktopPath);
    } catch {
      /* yoksa sorun değil */
    }
    return;
  }
  fs.mkdirSync(path.dirname(desktopPath), { recursive: true });
  const exec = app.isPackaged
    ? quoteDesktopExecArg(process.execPath)
    : `${quoteDesktopExecArg(process.execPath)} ${quoteDesktopExecArg(path.resolve(__dirname))}`;
  const iconCandidate = path.join(__dirname, 'build', 'icon.png');
  const iconLine = fs.existsSync(iconCandidate) ? `Icon=${iconCandidate}\n` : '';
  fs.writeFileSync(
    desktopPath,
    `[Desktop Entry]
Type=Application
Version=1.0
Name=Dracord
Comment=Dracord
Exec=${exec}
${iconLine}Terminal=false
Categories=Network;InstantMessaging;
X-GNOME-Autostart-enabled=true
StartupNotify=false
`,
    'utf8',
  );
}

function applyOpenAtLogin(enabled) {
  const on = Boolean(enabled);
  if (process.platform === 'linux') {
    applyLinuxAutostart(on);
    return;
  }
  // macOS + Windows
  const launch = loginItemLaunchOptions();
  app.setLoginItemSettings({
    openAtLogin: on,
    openAsHidden: false,
    enabled: true,
    name: 'Dracord',
    ...launch,
  });
}

function isOpenAtLoginEnabled() {
  if (process.platform === 'linux') {
    return fs.existsSync(linuxAutostartPath());
  }
  try {
    const launch = loginItemLaunchOptions();
    const s = app.getLoginItemSettings(launch);
    return Boolean(s.openAtLogin || s.executableWillLaunchAtLogin);
  } catch {
    return readStoredSystemPrefs().openOnStartup;
  }
}

function applySystemPrefs(partial = {}) {
  const current = readStoredSystemPrefs();
  const next = {
    openOnStartup:
      partial.openOnStartup !== undefined
        ? Boolean(partial.openOnStartup)
        : current.openOnStartup,
    minimizeToTray:
      partial.minimizeToTray !== undefined
        ? Boolean(partial.minimizeToTray)
        : current.minimizeToTray,
    autoUpdate:
      partial.autoUpdate !== undefined
        ? Boolean(partial.autoUpdate)
        : current.autoUpdate,
  };
  writeStoredSystemPrefs(next);
  trayEnabled = next.minimizeToTray;
  try {
    applyOpenAtLogin(next.openOnStartup);
  } catch (err) {
    console.warn('[system-prefs] openAtLogin', err);
  }
  return {
    ...next,
    openAtLoginApplied: isOpenAtLoginEnabled(),
  };
}

/** @type {ReturnType<typeof setInterval> | null} */
let updateCheckTimer = null;
/** set by setupAutoUpdater: checks / downloads / installs before the main window opens */
let launchUpdateGate = async () => 'continue';
/** while the launch gate runs, it does the downloading itself */
let launchGateActive = false;
/** true until the main window exists: closing the update splash must not quit the app */
let bootingUi = true;
/** Son manuel kontrol mü — UI “checking” notunu buna bağlar */
let lastUpdateCheckManual = false;

function getAppVersionString() {
  try {
    const v = app.getVersion();
    if (v && String(v).trim()) return String(v).trim();
  } catch {
    /* fallback */
  }
  try {
    return String(require('./package.json').version || '0.0.0');
  } catch {
    return '0.0.0';
  }
}

function sendUpdateEvent(channel, payload) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send(channel, {
    ...payload,
    currentVersion: payload.currentVersion || getAppVersionString(),
    manual: Boolean(payload.manual ?? lastUpdateCheckManual),
  });
}

/**
 * GitHub “latest” asset URL — eski release silinse bile en güncel latest.yml’ye gider.
 * Atom feed / desktop-v* tag semver sorunlarını atlar.
 */
function resolveUpdateFeedUrl() {
  try {
    const pkg = require('./package.json');
    const pub = pkg.build?.publish;
    const conf = Array.isArray(pub) ? pub.find((p) => p && p.provider) || pub[0] : pub;
    if (conf?.provider === 'generic' && conf.url) {
      return String(conf.url).replace(/\/?$/, '/');
    }
    const owner = conf?.owner || 'adorratm';
    const repo = conf?.repo || 'dracord';
    return `https://github.com/${owner}/${repo}/releases/latest/download/`;
  } catch {
    return 'https://github.com/adorratm/dracord/releases/latest/download/';
  }
}

function friendlyUpdateError(err) {
  const msg = err instanceof Error ? err.message : String(err || '');
  const code = err && typeof err === 'object' ? String(err.code || '') : '';
  if (
    code === 'ERR_UPDATER_CHANNEL_FILE_NOT_FOUND' ||
    /Cannot find latest\.yml/i.test(msg)
  ) {
    return 'En güncel release’de latest.yml yok. Yeni bir desktop release yayınla (eski silmek sorun değil).';
  }
  if (
    code === 'ERR_UPDATER_LATEST_VERSION_NOT_FOUND' ||
    /Unable to find latest version|No published versions/i.test(msg)
  ) {
    return 'GitHub’da yayınlanmış release bulunamadı.';
  }
  if (/ENOTFOUND|ECONNREFUSED|EAI_AGAIN|net::ERR|getaddrinfo/i.test(msg)) {
    return 'Güncelleme sunucusuna ulaşılamadı. İnternet bağlantını kontrol et.';
  }
  if (/403|rate limit|API rate/i.test(msg)) {
    return 'GitHub istek limiti. Biraz sonra tekrar dene.';
  }
  if (/404/.test(msg)) {
    return 'Güncelleme dosyası bulunamadı (404). Son release’de Setup + latest.yml olmalı.';
  }
  if (/zaman aşımı|timed? ?out/i.test(msg)) {
    return 'Güncelleme kontrolü zaman aşımına uğradı. Tekrar dene.';
  }
  return msg.split('\n')[0].slice(0, 220) || 'Güncelleme kontrolü başarısız';
}

function setupAutoUpdater() {
  // Sürüm her zaman yanıt versin (updater yüklenmese bile)
  try {
    ipcMain.removeHandler('updater:get-version');
  } catch {
    /* ignore */
  }
  ipcMain.handle('updater:get-version', () => getAppVersionString());

  if (!app.isPackaged) {
    console.log('[updater] skipped (dev / unpackaged)');
    ipcMain.handle('updater:check', () => {
      const ver = getAppVersionString();
      sendUpdateEvent('updater:status', {
        status: 'not-available',
        currentVersion: ver,
        version: ver,
        manual: true,
        dev: true,
      });
      return { ok: true, dev: true, currentVersion: ver };
    });
    ipcMain.handle('updater:download', () => ({ ok: false, error: 'dev' }));
    ipcMain.handle('updater:install', () => ({ ok: false, error: 'dev' }));
    return;
  }

  let autoUpdater;
  try {
    ({ autoUpdater } = require('electron-updater'));
  } catch (err) {
    console.warn('[updater] electron-updater load failed', err);
    ipcMain.handle('updater:check', () => {
      const ver = getAppVersionString();
      sendUpdateEvent('updater:status', {
        status: 'error',
        message: 'Güncelleyici yüklenemedi',
        currentVersion: ver,
        manual: true,
      });
      return { ok: false, error: 'updater_missing', currentVersion: ver };
    });
    ipcMain.handle('updater:download', () => ({ ok: false, error: 'updater_missing' }));
    ipcMain.handle('updater:install', () => ({ ok: false, error: 'updater_missing' }));
    return;
  }

  const feedUrl = resolveUpdateFeedUrl();
  console.log('[updater] feed', feedUrl);
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.allowPrerelease = false;
  autoUpdater.requestHeaders = {
    'User-Agent': `Dracord-Desktop/${getAppVersionString()}`,
  };
  // Generic + /releases/latest/download → silinen eski release’lerden etkilenmez
  autoUpdater.setFeedURL({
    provider: 'generic',
    url: feedUrl,
  });
  // CSC_LINK yokken Windows installer imzasız kalır. publisherName doğrulaması
  // "not signed by the application owner" ile güncellemeyi düşürür.
  // Dosya bütünlüğü latest.yml içindeki sha512 ile kontrol edilir.
  if (process.platform === 'win32') {
    autoUpdater.verifyUpdateCodeSignature = async () => null;
  }

  autoUpdater.on('checking-for-update', () => {
    sendUpdateEvent('updater:status', {
      status: 'checking',
      currentVersion: getAppVersionString(),
      manual: lastUpdateCheckManual,
    });
  });
  autoUpdater.on('update-available', (info) => {
    sendUpdateEvent('updater:status', {
      status: 'available',
      version: info.version,
      releaseNotes: info.releaseNotes ?? null,
      currentVersion: getAppVersionString(),
      manual: lastUpdateCheckManual,
    });
    const prefs = readStoredSystemPrefs();
    if (prefs.autoUpdate && !launchGateActive) {
      void autoUpdater.downloadUpdate().catch((err) => {
        sendUpdateEvent('updater:status', {
          status: 'error',
          message: friendlyUpdateError(err),
          currentVersion: getAppVersionString(),
          manual: lastUpdateCheckManual,
        });
      });
    }
  });
  autoUpdater.on('update-not-available', (info) => {
    sendUpdateEvent('updater:status', {
      status: 'not-available',
      version: info?.version || getAppVersionString(),
      currentVersion: getAppVersionString(),
      manual: lastUpdateCheckManual,
    });
  });
  autoUpdater.on('download-progress', (progress) => {
    sendUpdateEvent('updater:status', {
      status: 'downloading',
      percent: progress.percent,
      transferred: progress.transferred,
      total: progress.total,
      currentVersion: getAppVersionString(),
      manual: lastUpdateCheckManual,
    });
  });
  autoUpdater.on('update-downloaded', (info) => {
    sendUpdateEvent('updater:status', {
      status: 'downloaded',
      version: info.version,
      currentVersion: getAppVersionString(),
      manual: lastUpdateCheckManual,
    });
  });
  autoUpdater.on('error', (err) => {
    // Arka plan kontrolünde UI’yi korkutma; manuel kontrolde göster
    if (!lastUpdateCheckManual) {
      console.warn('[updater] background error', err);
      return;
    }
    sendUpdateEvent('updater:status', {
      status: 'error',
      message: friendlyUpdateError(err),
      currentVersion: getAppVersionString(),
      manual: true,
    });
  });

  const CHECK_TIMEOUT_MS = 45_000;

  const check = async (manual = false) => {
    lastUpdateCheckManual = Boolean(manual);
    const ver = getAppVersionString();
    let settled = false;
    const timeout = new Promise((_, reject) => {
      setTimeout(() => {
        if (!settled) reject(new Error('Güncelleme kontrolü zaman aşımı'));
      }, CHECK_TIMEOUT_MS);
    });
    try {
      const result = await Promise.race([
        autoUpdater.checkForUpdates().finally(() => {
          settled = true;
        }),
        timeout,
      ]);
      const remote = result?.updateInfo?.version || null;
      return { ok: true, currentVersion: ver, version: remote };
    } catch (err) {
      const message = friendlyUpdateError(err);
      if (manual) {
        sendUpdateEvent('updater:status', {
          status: 'error',
          message,
          currentVersion: ver,
          manual: true,
        });
      } else {
        console.warn('[updater] check failed', message);
      }
      return { ok: false, error: message, currentVersion: ver };
    } finally {
      if (!manual) lastUpdateCheckManual = false;
    }
  };

  ipcMain.handle('updater:check', async () => {
    const r = await check(true);
    return {
      ok: r.ok !== false,
      currentVersion: r.currentVersion || getAppVersionString(),
      version: r.version,
      error: r.error,
    };
  });
  ipcMain.handle('updater:download', async () => {
    try {
      await autoUpdater.downloadUpdate();
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error: friendlyUpdateError(err),
      };
    }
  });
  ipcMain.handle('updater:install', () => {
    setImmediate(() => {
      autoUpdater.quitAndInstall(false, true);
    });
    return { ok: true };
  });

  launchUpdateGate = () => runLaunchUpdateGate(autoUpdater);

  // Background checks after start-up (the launch gate already did the first one)
  setTimeout(() => {
    void check(false);
  }, 15 * 60 * 1000);
  if (updateCheckTimer) clearInterval(updateCheckTimer);
  updateCheckTimer = setInterval(() => {
    void check(false);
  }, 4 * 60 * 60 * 1000);
}

/** small frameless window shown while the launch update runs */
function createUpdateSplash() {
  const icon = loadAppIcon();
  const win = new BrowserWindow({
    width: 320,
    height: 360,
    frame: false,
    resizable: false,
    movable: true,
    show: false,
    center: true,
    skipTaskbar: false,
    backgroundColor: '#11131e',
    title: 'Dracord',
    ...(icon ? { icon } : {}),
    webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true, javascript: true },
  });
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>
    html,body{margin:0;height:100%;background:radial-gradient(ellipse at 50% 0%,#2d1b4e 0%,#11131e 60%);color:#f8f8f2;font-family:system-ui,sans-serif;-webkit-app-region:drag;user-select:none}
    .w{height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px}
    h1{margin:0;font-size:30px;letter-spacing:.12em;font-weight:900}
    .p{color:#bd93f9}.g{color:#50fa7b}
    #t{font-size:14px;color:#c9c9d6;text-align:center;padding:0 24px;min-height:20px}
    .bar{width:200px;height:6px;border-radius:3px;background:#2a2c3d;overflow:hidden}
    #b{height:100%;width:0;background:#bd93f9;transition:width .2s}
    .spin #b{width:35%;animation:s 1.1s ease-in-out infinite}
    @keyframes s{0%{transform:translateX(-100%)}100%{transform:translateX(300%)}}
  </style></head><body><div class="w"><h1><span class="p">DR</span><span class="g">ACO</span><span class="p">RD</span></h1>
  <div id="t">Güncellemeler kontrol ediliyor…</div><div class="bar spin" id="bar"><div id="b"></div></div></div>
  <script>window.set=(t,p)=>{document.getElementById('t').textContent=t;const bar=document.getElementById('bar');
  if(typeof p==='number'){bar.classList.remove('spin');document.getElementById('b').style.width=Math.max(2,Math.min(100,p))+'%'}else{bar.classList.add('spin');document.getElementById('b').style.width=''}}</script>
  </body></html>`;
  void win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
  win.once('ready-to-show', () => {
    if (!win.isDestroyed()) win.show();
  });
  const set = (text, percent) => {
    if (win.isDestroyed()) return;
    void win.webContents
      .executeJavaScript(`window.set && window.set(${JSON.stringify(String(text))}, ${typeof percent === 'number' ? percent : 'undefined'})`)
      .catch(() => undefined);
  };
  return { win, set, close: () => !win.isDestroyed() && win.close() };
}

/**
 * Every launch of a closed app (signed in or not): look for an update before the main window
 * opens; if there is one, download it with a progress bar and install it — the installer
 * runs silently and starts Dracord again. A slow or failed check never blocks the start:
 * after a short wait the app opens and the update keeps downloading in the background
 * (installed when the app quits). Windows only (macOS needs a signed build to self-update).
 * @returns {Promise<'continue' | 'installing'>}
 */
async function runLaunchUpdateGate(autoUpdater) {
  if (process.platform !== 'win32') return 'continue';
  if (!readStoredSystemPrefs().autoUpdate) return 'continue';
  // started hidden at login (tray): no splash, the background check handles it
  if (process.argv.includes('--hidden')) return 'continue';
  const CHECK_MS = 10_000;
  const DOWNLOAD_MS = 4 * 60 * 1000;
  const splash = createUpdateSplash();
  launchGateActive = true;
  const timeout = (ms) => new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms));
  const onProgress = (p) => {
    const pct = Math.round(p.percent || 0);
    const mb = (n) => (n / 1048576).toFixed(1);
    splash.set(`Güncelleme indiriliyor… %${pct}${p.total ? ` (${mb(p.transferred)} / ${mb(p.total)} MB)` : ''}`, pct);
  };
  try {
    const result = await Promise.race([autoUpdater.checkForUpdates(), timeout(CHECK_MS)]);
    const remote = result?.updateInfo?.version;
    const newer = Boolean(remote) && result?.isUpdateAvailable === true;
    if (!newer) {
      splash.close();
      return 'continue';
    }
    splash.set(`Yeni sürüm ${remote} indiriliyor…`, 0);
    autoUpdater.on('download-progress', onProgress);
    await Promise.race([autoUpdater.downloadUpdate(), timeout(DOWNLOAD_MS)]);
    splash.set('Güncelleme yükleniyor — Dracord birazdan yeniden açılacak…');
    await new Promise((r) => setTimeout(r, 600));
    // silent installer, then start the app again
    setImmediate(() => autoUpdater.quitAndInstall(true, true));
    return 'installing';
  } catch (err) {
    console.warn('[updater] launch gate', err?.message || err);
    splash.close();
    // keep downloading in the background; installed on quit
    if (readStoredSystemPrefs().autoUpdate) void autoUpdater.downloadUpdate().catch(() => undefined);
    return 'continue';
  } finally {
    autoUpdater.removeListener('download-progress', onProgress);
    launchGateActive = false;
  }
}

function resolveAppIconPath() {
  const candidates = [
    path.join(__dirname, 'build', process.platform === 'win32' ? 'icon.ico' : 'icon.png'),
    path.join(__dirname, 'build', 'icon.png'),
    path.join(__dirname, 'icon.png'),
  ];
  return candidates.find((p) => fs.existsSync(p)) ?? null;
}

function loadAppIcon() {
  const iconPath = resolveAppIconPath();
  if (!iconPath) return undefined;
  const img = nativeImage.createFromPath(iconPath);
  return img.isEmpty() ? undefined : img;
}

function resolveLocalUiFile() {
  const candidates = [
    path.join(__dirname, 'ui', 'index.html'),
    path.join(__dirname, '..', 'desktop-ui', 'dist', 'index.html'),
    path.join(process.resourcesPath || __dirname, 'ui', 'index.html'),
  ];
  return candidates.find((p) => fs.existsSync(p)) ?? null;
}

function probeUrl(url, timeoutMs = 600) {
  return new Promise((resolve) => {
    try {
      const u = new URL(url);
      const lib = u.protocol === 'https:' ? require('https') : require('http');
      const req = lib.get(url, { timeout: timeoutMs }, (res) => {
        res.resume();
        resolve(true);
      });
      req.on('error', () => resolve(false));
      req.on('timeout', () => {
        req.destroy();
        resolve(false);
      });
    } catch {
      resolve(false);
    }
  });
}

async function resolveUiEntry() {
  if (process.env.DRACORD_APP_URL) {
    return { type: 'url', value: process.env.DRACORD_APP_URL };
  }
  if (preferVite) {
    const vite = 'http://127.0.0.1:5173';
    if (await probeUrl(vite)) return { type: 'url', value: vite };
    const file = resolveLocalUiFile();
    if (file) {
      console.warn('Vite 5173 kapalı — paketli ui/ yükleniyor');
      return { type: 'file', value: file };
    }
    return { type: 'url', value: vite };
  }
  const file = resolveLocalUiFile();
  if (file) return { type: 'file', value: file };
  const vite = 'http://127.0.0.1:5173';
  if (await probeUrl(vite)) return { type: 'url', value: vite };
  return { type: 'file', value: path.join(__dirname, 'ui', 'index.html') };
}

function applyUiEntry(win, entry) {
  if (entry.type === 'file') {
    void win.loadFile(entry.value);
  } else {
    void win.loadURL(entry.value);
  }
}

function loadUi(win) {
  void resolveUiEntry().then((entry) => applyUiEntry(win, entry));
}

/** Google OAuth için ayrı pencere — sistem tarayıcı sekmesi kapanmaz sorununu önler */
let oauthWindow = null;

function closeOAuthWindow() {
  if (oauthWindow && !oauthWindow.isDestroyed()) {
    try {
      oauthWindow.close();
    } catch {
      /* ignore */
    }
  }
  oauthWindow = null;
}

function handleDeepLink(rawUrl) {
  if (!rawUrl || !rawUrl.startsWith('dracord://')) return;
  closeOAuthWindow();
  const payload = rawUrl.replace(/^dracord:\/\//, '');
  const hash = `/auth/callback?electron=1&payload=${encodeURIComponent(payload)}`;
  if (mainWindow) {
    showMainWindow();
    void resolveUiEntry().then((entry) => {
      if (entry.type === 'file') {
        void mainWindow.loadFile(entry.value, { hash });
      } else {
        void mainWindow.loadURL(`${entry.value.replace(/\/$/, '')}/#${hash}`);
      }
    });
  }
}

/**
 * desktop-done veya dracord:// URL’sinden oturumu tamamla ve OAuth penceresini kapat.
 * @returns {boolean}
 */
function finishOAuthFromUrl(urlString) {
  if (!urlString || typeof urlString !== 'string') return false;
  try {
    if (urlString.startsWith('dracord://')) {
      handleDeepLink(urlString);
      return true;
    }
    const u = new URL(urlString);
    // Spotify OAuth tamamlandı — pencereyi kapat, ayarlar yenilesin
    if (
      u.pathname.includes('/oauth/spotify-done') ||
      (u.pathname.includes('/settings/connections') &&
        (u.searchParams.get('spotify') === 'ok' ||
          u.searchParams.get('spotify') === 'error'))
    ) {
      closeOAuthWindow();
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('oauth:spotify-done', {
          status: u.searchParams.get('status') || u.searchParams.get('spotify') || 'ok',
        });
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.focus();
      }
      return true;
    }
    if (!u.pathname.includes('/auth/desktop-done')) return false;
    const q = new URLSearchParams();
    for (const key of [
      'accessToken',
      'refreshToken',
      'challengeToken',
      'error',
      'reason',
    ]) {
      const v = u.searchParams.get(key);
      if (v) q.set(key, v);
    }
    if ([...q.keys()].length === 0) return false;
    handleDeepLink(`dracord://oauth?${q.toString()}`);
    return true;
  } catch {
    return false;
  }
}

function openOAuthWindow(rawUrl) {
  if (typeof rawUrl !== 'string' || rawUrl.length > 2048) {
    return { ok: false, error: 'invalid_url' };
  }
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { ok: false, error: 'invalid_url' };
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, error: 'protocol' };
  }

  closeOAuthWindow();
  const icon = loadAppIcon();
  oauthWindow = new BrowserWindow({
    width: 560,
    height: 740,
    minWidth: 420,
    minHeight: 560,
    parent: mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined,
    modal: false,
    show: true,
    autoHideMenuBar: true,
    backgroundColor: '#11131e',
    title: 'Dracord — Google ile giriş',
    ...(icon ? { icon } : {}),
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  });

  const wc = oauthWindow.webContents;
  // Google treats an embedded app browser with suspicion (blank / "this browser may not be
  // secure" pages). Present the plain Chrome this window really is: drop the app and
  // Electron tokens from the user agent.
  try {
    const clean = wc
      .getUserAgent()
      .split(' ')
      .filter((tok) => !/^(Electron|dracord[\w.-]*|Dracord[\w.-]*)\//.test(tok) && !tok.startsWith(`${app.getName()}/`))
      .join(' ');
    wc.setUserAgent(clean);
  } catch {
    /* keep the default */
  }
  // the page could not load or the window's renderer died: tell the app, which offers the browser
  const notifyFailed = (reason) => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('oauth:window-failed', { reason });
  };
  wc.on('did-fail-load', (_e, code, desc, url, isMainFrame) => {
    if (isMainFrame && code !== -3 /* aborted: our own redirect handling */) notifyFailed(`${code} ${desc}`.slice(0, 120));
  });
  wc.on('render-process-gone', (_e, d) => notifyFailed(d?.reason || 'gone'));
  const onNav = (_event, url) => {
    if (finishOAuthFromUrl(url)) return;
  };
  wc.on('will-redirect', (event, url) => {
    if (
      url.startsWith('dracord://') ||
      url.includes('/auth/desktop-done') ||
      url.includes('/oauth/spotify-done')
    ) {
      event.preventDefault();
      finishOAuthFromUrl(url);
    }
  });
  wc.on('will-navigate', (event, url) => {
    if (url.startsWith('dracord://')) {
      event.preventDefault();
      finishOAuthFromUrl(url);
      return;
    }
    if (url.includes('/oauth/spotify-done')) {
      event.preventDefault();
      finishOAuthFromUrl(url);
      return;
    }
    if (url.includes('/auth/desktop-done')) {
      // Sayfa yüklensin diye engelleme; did-navigate ile kapat
    }
  });
  wc.on('did-navigate', onNav);
  wc.on('did-navigate-in-page', onNav);

  oauthWindow.on('closed', () => {
    oauthWindow = null;
  });

  void oauthWindow.loadURL(parsed.toString());
  return { ok: true };
}

/** Görünür tepsi ikonu — 1x1 şeffaf piksel Windows’ta “kaybolmuş” gibi durur */
function trayNativeImage() {
  const size = process.platform === 'darwin' ? 22 : 32;
  const base = loadAppIcon();
  if (base && !base.isEmpty()) {
    return base.resize({ width: size, height: size });
  }
  // 16x16 mor kare (Dracord tonu) — en kötü ihtimal görünür kalsın
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAANElEQVQ4T2NkYGD4z0ABYBzVMKoBBg0MDAz/GdH5o5pGNcCgAQwMDIz/8enHBaMaRjXA0AAAijIEAWd7r7QAAAAASUVORK5CYII=',
    'base64',
  );
  const img = nativeImage.createFromBuffer(png);
  return img.isEmpty() ? nativeImage.createEmpty() : img.resize({ width: size, height: size });
}

/** Gizli / küçültülmüş / ekran dışı pencereyi görev çubuğuna + öne getir */
function showMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow();
    return;
  }
  try {
    // hide() görev çubuğundan düşürür — her zaman geri al
    mainWindow.setSkipTaskbar(false);
    if (mainWindow.isMinimized()) mainWindow.restore();
    if (!mainWindow.isVisible()) mainWindow.show();

    const bounds = mainWindow.getBounds();
    const display = screen.getDisplayMatching(bounds);
    const area = display?.workArea;
    if (area) {
      const onScreen =
        bounds.x + bounds.width > area.x + 40 &&
        bounds.y + bounds.height > area.y + 40 &&
        bounds.x < area.x + area.width - 40 &&
        bounds.y < area.y + area.height - 40;
      if (!onScreen) mainWindow.center();
    }

    mainWindow.show();
    mainWindow.focus();
    if (process.platform === 'win32') {
      // Windows bazen show() sonrası arkada bırakıyor
      mainWindow.setAlwaysOnTop(true);
      mainWindow.moveTop();
      mainWindow.setAlwaysOnTop(false);
      mainWindow.flashFrame(true);
      setTimeout(() => {
        try {
          if (mainWindow && !mainWindow.isDestroyed()) mainWindow.flashFrame(false);
        } catch {
          /* ignore */
        }
      }, 1500);
    }
  } catch (err) {
    console.warn('[showMainWindow]', err);
    try {
      mainWindow.setSkipTaskbar(false);
      mainWindow.show();
      mainWindow.focus();
    } catch {
      /* ignore */
    }
  }
}

function createTray() {
  if (tray) return;
  tray = new Tray(trayNativeImage());
  tray.setToolTip('Dracord');
  tray.setContextMenu(
    Menu.buildFromTemplate([
      {
        label: 'Göster',
        click: () => showMainWindow(),
      },
      {
        label: 'Çıkış',
        click: () => {
          trayEnabled = false;
          app.quit();
        },
      },
    ]),
  );
  // Windows: tek tık da göster (çift tık her zaman güvenilir değil)
  tray.on('click', () => showMainWindow());
  tray.on('double-click', () => showMainWindow());
}

function createWindow() {
  // File / Edit / View / Window menüsünü kaldır
  Menu.setApplicationMenu(null);

  const icon = loadAppIcon();
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 960,
    minHeight: 640,
    frame: !frameless,
    titleBarStyle: frameless ? 'hidden' : 'default',
    // çerçevesizken de kenarlardan boyutlandırma, Aero Snap ve gölge kalsın
    thickFrame: true,
    resizable: true,
    autoHideMenuBar: true,
    backgroundColor: '#11131e',
    title: 'Dracord',
    // Hemen göster → Windows görev çubuğunda anında ikon
    show: true,
    skipTaskbar: false,
    ...(icon ? { icon } : {}),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  if (icon && process.platform === 'darwin') {
    app.dock?.setIcon(icon);
  }

  // Odak / ekran-dışı düzeltme
  mainWindow.once('ready-to-show', () => showMainWindow());
  setTimeout(() => {
    if (mainWindow && !mainWindow.isDestroyed()) showMainWindow();
  }, 800);

  loadUi(mainWindow);

  // Uygulama içi <a target=_blank> / window.open → sistem tarayıcısı
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https:') || url.startsWith('http:')) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  // Renderer crash / blank screen teşhisi (DRACORD_DEBUG=1)
  if (process.env.DRACORD_DEBUG === '1') {
    mainWindow.webContents.openDevTools({ mode: 'detach' });
    mainWindow.webContents.on('console-message', (event) => {
      console.log('[renderer]', event.message);
    });
    mainWindow.webContents.on('did-fail-load', (_e, code, desc, url) => {
      console.error('[did-fail-load]', code, desc, url);
    });
  }

  mainWindow.on('close', (e) => {
    if (trayEnabled && tray) {
      // hide() görev çubuğundan siler — minimize ile çubukta kalsın
      e.preventDefault();
      mainWindow.setSkipTaskbar(false);
      mainWindow.minimize();
    }
  });

  // başlık çubuğundaki büyüt/geri al simgesi için
  const sendMaximized = () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.webContents.send(
      'window:maximized-changed',
      mainWindow.isMaximized() || mainWindow.isFullScreen(),
    );
  };
  for (const ev of ['maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen']) {
    mainWindow.on(ev, sendMaximized);
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  createTray();
}

function registerProtocol() {
  if (process.defaultApp) {
    if (process.argv.length >= 2) {
      app.setAsDefaultProtocolClient('dracord', process.execPath, [
        path.resolve(process.argv[1]),
      ]);
    }
  } else {
    app.setAsDefaultProtocolClient('dracord');
  }
}

function registerWindowIpc() {
  ipcMain.handle('shell:open-external', async (_event, rawUrl) => {
    if (typeof rawUrl !== 'string' || rawUrl.length > 2048) {
      return { ok: false, error: 'invalid_url' };
    }
    // Spotify native: spotify:track:… (URL ctor bazı ortamlarda garip parse eder)
    if (/^spotify:[a-z]+:[a-zA-Z0-9]+/i.test(rawUrl.trim())) {
      try {
        await shell.openExternal(rawUrl.trim());
        return { ok: true };
      } catch (err) {
        console.warn('[shell:open-external] spotify', err);
        return { ok: false, error: 'open_failed' };
      }
    }
    let parsed;
    try {
      parsed = new URL(rawUrl);
    } catch {
      return { ok: false, error: 'invalid_url' };
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return { ok: false, error: 'protocol' };
    }
    try {
      await shell.openExternal(parsed.toString());
      return { ok: true };
    } catch (err) {
      console.warn('[shell:open-external]', err);
      return { ok: false, error: 'open_failed' };
    }
  });

  // Google sign-in in the default browser instead (the in-app window is closed first). The
  // sign-in ends on dracord.com.tr/auth/desktop-done, which hands the session back through
  // the dracord:// link.
  ipcMain.handle('shell:open-oauth-browser', async (_event, rawUrl) => {
    if (typeof rawUrl !== 'string' || rawUrl.length > 2048) return { ok: false, error: 'invalid_url' };
    let parsed;
    try {
      parsed = new URL(rawUrl);
    } catch {
      return { ok: false, error: 'invalid_url' };
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return { ok: false, error: 'protocol' };
    closeOAuthWindow();
    try {
      await shell.openExternal(parsed.toString());
      return { ok: true };
    } catch (err) {
      console.warn('[shell:open-oauth-browser]', err);
      return { ok: false, error: 'open_failed' };
    }
  });

  ipcMain.handle('shell:open-oauth', async (_event, rawUrl) => {
    try {
      return openOAuthWindow(rawUrl);
    } catch (err) {
      console.warn('[shell:open-oauth]', err);
      return { ok: false, error: 'open_failed' };
    }
  });

  // Ayarlar › Ekran paylaşımı codec'i › Donanımı test et: GPU'nun video kodlama profilleri
  ipcMain.handle('gpu:encode-info', async () => {
    const pick = (obj, depth = 0, out = {}) => {
      if (!obj || typeof obj !== 'object' || depth > 4) return out;
      for (const [k, v] of Object.entries(obj)) {
        if (/encod/i.test(k)) out[k] = v;
        else if (v && typeof v === 'object') pick(v, depth + 1, out);
      }
      return out;
    };
    let complete = null;
    try {
      complete = await app.getGPUInfo('complete');
    } catch (err) {
      complete = { error: String(err) };
    }
    const devices = Array.isArray(complete?.gpuDevice)
      ? complete.gpuDevice.map((d) => ({ active: d.active, vendorId: d.vendorId, deviceId: d.deviceId, driverVersion: d.driverVersion }))
      : [];
    return {
      app: app.getVersion(),
      electron: process.versions.electron,
      chrome: process.versions.chrome,
      av1HwFlag: process.platform === 'win32',
      featureStatus: app.getGPUFeatureStatus(),
      devices,
      encode: pick(complete),
    };
  });

  ipcMain.on('window:is-frameless', (event) => {
    event.returnValue = frameless;
  });

  ipcMain.handle('window:is-maximized', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    return Boolean(win && (win.isMaximized() || win.isFullScreen()));
  });

  ipcMain.on('window-minimize', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    win?.minimize();
  });

  ipcMain.on('window-maximize', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win) return;
    if (win.isMaximized()) {
      win.unmaximize();
    } else {
      win.maximize();
    }
  });

  ipcMain.on('window-close', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win) return;
    if (trayEnabled) {
      // hide() görev çubuğunu düşürüyordu — minimize ile kalsın
      win.setSkipTaskbar(false);
      win.minimize();
    } else {
      win.close();
    }
  });

  // Eski send API (geriye dönük)
  ipcMain.on('system-prefs', (_event, prefs) => {
    if (!prefs || typeof prefs !== 'object') return;
    applySystemPrefs(prefs);
  });

  ipcMain.handle('system-prefs:set', (_event, prefs) => {
    if (!prefs || typeof prefs !== 'object') {
      return { ok: false, error: 'invalid' };
    }
    const applied = applySystemPrefs(prefs);
    return { ok: true, ...applied };
  });

  /** A8 — ses kısayolları (sustur/sağırlaştır) + Windows'ta oyundayken de çalışan bas-konuş */
  try {
    const voiceHotkeys = require('./voice-hotkeys');
    voiceHotkeys.registerVoiceHotkeys({ ipcMain, getMainWindow: () => mainWindow });
    app.on('will-quit', () => voiceHotkeys.shutdownVoiceHotkeys());
  } catch (err) {
    console.warn('[voice-hotkeys]', err);
  }

  /** Uzak kontrol — OS input inject (Windows) */
  const remoteInput = require('./remote-input');
  /** @type {{ x: number, y: number, width: number, height: number } | null} */
  let remoteShareBounds = null;
  ipcMain.handle('remote-control:set-bounds', (_e, bounds) => {
    if (
      bounds &&
      typeof bounds.width === 'number' &&
      typeof bounds.height === 'number'
    ) {
      remoteShareBounds = {
        x: Number(bounds.x) || 0,
        y: Number(bounds.y) || 0,
        width: bounds.width,
        height: bounds.height,
      };
      remoteInput.setRendererBounds(remoteShareBounds);
      return { ok: true };
    }
    remoteShareBounds = null;
    remoteInput.setRendererBounds(null);
    return { ok: true, cleared: true };
  });

  /** Paylaşan tarafta kontrol aktif mi — global acil durdurma kısayolu (Dracord odakta olmasa da) */
  remoteInput.setUserOverrideListener(() => {
    try {
      mainWindow?.webContents.send('remote-control:user-override');
    } catch {
      /* ignore */
    }
  });
  const REMOTE_STOP_ACCEL = 'CommandOrControl+Shift+F12';
  let remoteStopRegistered = false;
  const unregisterRemoteStop = () => {
    if (!remoteStopRegistered) return;
    try {
      globalShortcut.unregister(REMOTE_STOP_ACCEL);
    } catch {
      /* ignore */
    }
    remoteStopRegistered = false;
  };
  // ── Klip kaydı (A3) ──
  const CLIP_ACCEL = 'Control+Shift+K';
  let clipHotkeyOn = false;
  const clipsDir = () => path.join(app.getPath('videos'), 'Dracord Klipleri');
  ipcMain.handle('clips:set-armed', (_e, payload) => {
    const armed = Boolean(payload && payload.armed);
    if (armed && !clipHotkeyOn) {
      try {
        clipHotkeyOn = globalShortcut.register(CLIP_ACCEL, () => {
          try {
            mainWindow?.webContents.send('clips:hotkey');
          } catch {
            /* ignore */
          }
        });
      } catch {
        clipHotkeyOn = false;
      }
    } else if (!armed && clipHotkeyOn) {
      try {
        globalShortcut.unregister(CLIP_ACCEL);
      } catch {
        /* ignore */
      }
      clipHotkeyOn = false;
    }
    return { ok: true, accelerator: clipHotkeyOn ? CLIP_ACCEL : null };
  });
  ipcMain.handle('clips:save', async (_e, payload) => {
    try {
      const data = payload && payload.data;
      if (!(data instanceof Uint8Array) && !(data instanceof ArrayBuffer)) return { ok: false, error: 'bad_data' };
      const buf = Buffer.from(data instanceof ArrayBuffer ? new Uint8Array(data) : data);
      if (buf.length < 1024 || buf.length > 1024 * 1024 * 1024) return { ok: false, error: 'bad_size' };
      // Dosya adı yalnız güvenli karakterler; klasör dışına çıkamaz
      const base = String((payload && payload.name) || 'klip')
        .replace(/[^a-zA-Z0-9ğüşıöçĞÜŞİÖÇ _-]+/g, '')
        .trim()
        .slice(0, 60) || 'klip';
      const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
      const dir = clipsDir();
      await fs.promises.mkdir(dir, { recursive: true });
      const file = path.join(dir, `${base} ${stamp}.webm`);
      await fs.promises.writeFile(file, buf);
      return { ok: true, path: file };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'write_failed' };
    }
  });
  ipcMain.handle('clips:open-folder', async (_e, filePath) => {
    try {
      const dir = clipsDir();
      await fs.promises.mkdir(dir, { recursive: true });
      const p = typeof filePath === 'string' && path.resolve(filePath).startsWith(path.resolve(dir)) ? filePath : null;
      if (p) shell.showItemInFolder(p);
      else await shell.openPath(dir);
      return { ok: true };
    } catch {
      return { ok: false };
    }
  });

  ipcMain.handle('remote-control:set-active', (_e, payload) => {
    const active = Boolean(payload && payload.active);
    if (active) {
      remoteInput.setEnabled(true);
      if (!remoteStopRegistered) {
        try {
          remoteStopRegistered = globalShortcut.register(REMOTE_STOP_ACCEL, () => {
            remoteInput.setEnabled(false);
            unregisterRemoteStop();
            try {
              mainWindow?.webContents.send('remote-control:emergency-stop');
            } catch {
              /* ignore */
            }
          });
        } catch {
          remoteStopRegistered = false;
        }
      }
      return { ok: true, accelerator: remoteStopRegistered ? REMOTE_STOP_ACCEL : null };
    }
    unregisterRemoteStop();
    remoteInput.releaseAll();
    remoteInput.setEnabled(true);
    return { ok: true };
  });
  app.on('will-quit', () => {
    unregisterRemoteStop();
    remoteInput.disposeRemoteInput();
  });
  ipcMain.handle('remote-control:inject', (_e, ev) => {
    try {
      return remoteInput.injectRemoteInput(ev || {}, remoteShareBounds);
    } catch (e) {
      return {
        ok: false,
        error: e instanceof Error ? e.message : String(e),
      };
    }
  });

  /** Steam / Epic / manuel oyun algılama + kütüphane */
  const desktopGames = require('./desktop-games');
  ipcMain.handle('presence:detect-games', async () => {
    try {
      return await desktopGames.detectRunningGames();
    } catch (e) {
      return {
        ok: false,
        games: [],
        error: e instanceof Error ? e.message : String(e),
      };
    }
  });
  ipcMain.handle('games:scan-library', async () => {
    try {
      return await desktopGames.scanGameLibrary();
    } catch (e) {
      return {
        ok: false,
        games: [],
        error: e instanceof Error ? e.message : String(e),
      };
    }
  });
  ipcMain.handle('games:import-scan', async () => {
    try {
      return await desktopGames.importScanToRegistered();
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  });
  ipcMain.handle('games:get-registered', () => {
    try {
      return desktopGames.getRegistered();
    } catch (e) {
      return { ok: false, games: [], error: e instanceof Error ? e.message : String(e) };
    }
  });
  ipcMain.handle('games:add-manual', async (_e, entry) => {
    try {
      return await desktopGames.addManualGame(entry || {});
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  });
  ipcMain.handle('games:rename', (_e, payload) => {
    try {
      return desktopGames.renameRegisteredGame(
        String(payload?.appId || ''),
        String(payload?.name || ''),
      );
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  });
  ipcMain.handle('games:remove', (_e, appId) => {
    try {
      return desktopGames.removeRegisteredGame(String(appId || ''));
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  });
  ipcMain.handle('games:set-enabled', (_e, payload) => {
    try {
      return desktopGames.setGameEnabled(
        String(payload?.appId || ''),
        Boolean(payload?.enabled),
      );
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  });
  ipcMain.handle('games:pick-exe', async () => {
    try {
      const win = mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined;
      const res = await dialog.showOpenDialog(win, {
        title: 'Oyun exe seç',
        filters: [{ name: 'Uygulama', extensions: ['exe'] }],
        properties: ['openFile'],
      });
      if (res.canceled || !res.filePaths?.[0]) {
        return { ok: false, canceled: true };
      }
      const exePath = res.filePaths[0];
      const suggestedName = path.basename(exePath, path.extname(exePath));
      // Seçince doğrudan listeye ekle (ikon exe'den)
      const added = await desktopGames.addManualGame({
        exePath,
        name: suggestedName,
      });
      return {
        ok: Boolean(added?.ok),
        canceled: false,
        exePath,
        name: suggestedName,
        games: added?.games,
        error: added?.error,
      };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  });

  ipcMain.handle('system-prefs:get', () => {
    const stored = readStoredSystemPrefs();
    return {
      ...stored,
      openAtLoginApplied: isOpenAtLoginEnabled(),
    };
  });
}

function registerDealerTtsIpc() {
  const { synthesizeDealerTts } = require('./dealer-tts');
  ipcMain.handle('dealer-tts:synthesize', async (_event, text) => {
    try {
      return await synthesizeDealerTts(text);
    } catch (err) {
      console.warn('[dealer-tts] ipc hata', err);
      return { ok: false, error: 'exception' };
    }
  });
}

const gotLock = app.requestSingleInstanceLock();

if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    const deepLink = argv.find((arg) => arg.startsWith('dracord://'));
    if (deepLink) handleDeepLink(deepLink);
    showMainWindow();
  });

  app.whenReady().then(async () => {
    if (process.platform === 'win32') {
      app.setAppUserModelId('com.dracord.desktop');
    }
    // Kayıtlı “başlangıçta aç” tercihini OS’e yeniden uygula
    try {
      const stored = readStoredSystemPrefs();
      trayEnabled = stored.minimizeToTray;
      applyOpenAtLogin(stored.openOnStartup);
    } catch (err) {
      console.warn('[system-prefs] boot', err);
    }
    registerApiOriginBridge();
    registerMediaCaptureHandlers();
    registerDealerTtsIpc();
    registerProtocol();
    registerWindowIpc();
    try {
      registerWatchPartyAdblock();
    } catch (err) {
      console.warn('[adblock]', err);
    }
    // Sürüm IPC’sini pencere açılmadan kaydet (UI “…” takılı kalmasın)
    setupAutoUpdater();
    // Her açılışta (giriş yapılmamış olsa da): önce güncelleme — varsa indir ve kur.
    const gate = await launchUpdateGate().catch(() => 'continue');
    if (gate === 'installing') return;
    createWindow();
    bootingUi = false;
    try {
      registerGameOverlay({
        showMainWindow,
        getMainWindow: () => mainWindow,
      });
    } catch (err) {
      console.warn('[overlay]', err);
    }
    try {
      require('./annotation-overlay').registerAnnotationOverlay({
        getShareDisplayBounds: () => require('./remote-input').getShareDisplayBounds(),
      });
    } catch (err) {
      console.warn('[annotations]', err);
    }

    app.on('activate', () => {
      if (!mainWindow || mainWindow.isDestroyed()) {
        createWindow();
      } else {
        showMainWindow();
      }
    });
  });

  app.on('open-url', (event, url) => {
    event.preventDefault();
    handleDeepLink(url);
  });

  app.on('window-all-closed', () => {
    // the launch update splash closed before the main window opened: not a quit
    if (bootingUi && (!mainWindow || mainWindow.isDestroyed())) return;
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });

  app.on('before-quit', () => {
    try {
      require('./presentmon').stop();
    } catch {
      /* yoksay */
    }
    trayEnabled = false;
  });
}
