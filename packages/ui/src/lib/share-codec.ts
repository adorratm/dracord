/**
 * Ekran paylaşımı codec seçimi (A/B denemesi). auto = LiveKit varsayılanı (VP8 simulcast).
 * H.264 çoğu GPU'da donanımla kodlanır (düşük işlemci); VP9/AV1 SVC aynı bit hızında daha net,
 * desteklemeyen izleyiciler için VP8 yedek akış yayınlanır.
 */
export type ShareCodec = 'auto' | 'h264' | 'vp9' | 'av1';
export const SHARE_CODECS: Array<{ id: ShareCodec; label: string; hint: string }> = [
  { id: 'auto', label: 'Otomatik (VP8)', hint: 'En uyumlu' },
  { id: 'h264', label: 'H.264', hint: 'Donanım kodlama, düşük işlemci' },
  { id: 'vp9', label: 'VP9 (SVC)', hint: 'Daha net metin, daha çok işlemci' },
  { id: 'av1', label: 'AV1 (SVC)', hint: 'En verimli; yeni ekran kartı ister' },
];
const KEY = 'dracord.share-codec';

export function loadShareCodec(): ShareCodec {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'h264' || v === 'vp9' || v === 'av1' ? v : 'auto';
  } catch {
    return 'auto';
  }
}

export function saveShareCodec(c: ShareCodec) {
  try {
    localStorage.setItem(KEY, c);
  } catch {
    /* ignore */
  }
}

/** Bu tarayıcı codec'i gönderebiliyor mu */
export function canSendCodec(c: ShareCodec): boolean {
  if (c === 'auto') return true;
  try {
    const caps = typeof RTCRtpSender !== 'undefined' ? RTCRtpSender.getCapabilities?.('video') : null;
    if (!caps) return false;
    return caps.codecs.some((x) => x.mimeType.toLowerCase() === `video/${c}`);
  } catch {
    return false;
  }
}

/** setScreenShareEnabled yayın seçeneklerine eklenecek alanlar */
export function shareCodecPublishOptions(c: ShareCodec = loadShareCodec()): { videoCodec?: 'h264' | 'vp9' | 'av1'; backupCodec?: boolean } {
  if (c === 'auto' || !canSendCodec(c)) return {};
  if (c === 'h264') return { videoCodec: 'h264' };
  return { videoCodec: c, backupCodec: true };
}

type ShareCap = { width: number; height: number; frameRate: number; maxBitrate: number };

/** Kodlayıcı donanımda mı (GPU)? mediaCapabilities yoksa null = bilinmiyor */
async function hardwareEncode(codec: 'h264' | 'vp9' | 'av1', cap: ShareCap, scalabilityMode?: string): Promise<boolean | null> {
  const mc = typeof navigator !== 'undefined' ? navigator.mediaCapabilities : undefined;
  if (!mc?.encodingInfo) return null;
  const contentType = codec === 'h264' ? 'video/H264' : codec === 'vp9' ? 'video/VP9' : 'video/AV1';
  try {
    const info = await mc.encodingInfo({
      type: 'webrtc',
      video: {
        contentType,
        width: cap.width,
        height: cap.height,
        bitrate: cap.maxBitrate,
        framerate: cap.frameRate,
        ...(scalabilityMode ? { scalabilityMode } : {}),
      },
    } as MediaEncodingConfiguration);
    return info.supported ? info.powerEfficient : false;
  } catch {
    return null;
  }
}

export type ResolvedShareCodec = {
  options: { videoCodec?: 'h264' | 'vp9' | 'av1'; backupCodec?: boolean; scalabilityMode?: 'L1T3' };
  /** gerçekte kullanılan codec */
  used: ShareCodec;
  /** kullanıcıya gösterilecek not (seçilen codec yerine başka biri kullanıldıysa) */
  note?: string;
};

/**
 * Seçilen codec'i paylaşım başlamadan doğrula.
 * VP9/AV1 GPU'da kodlanamıyorsa yazılımla (işlemci) kodlanır: yüksek çözünürlükte 5-6 fps ve
 * bulanık görüntü. O durumda donanımlı H.264'e düş. Donanım kodlayıcılar uzamsal SVC
 * (L3T3) desteklemez — istenirse Chromium yine yazılıma döner — bu yüzden L1T3 (yalnız zamansal).
 */
export async function resolveShareCodec(cap: ShareCap, choice: ShareCodec = loadShareCodec()): Promise<ResolvedShareCodec> {
  if (choice === 'auto' || !canSendCodec(choice)) return { options: {}, used: 'auto' };
  if (choice === 'h264') return { options: { videoCodec: 'h264' }, used: 'h264' };
  const hw = await hardwareEncode(choice, cap, 'L1T3');
  if (hw === null) return { options: shareCodecPublishOptions(choice), used: choice };
  if (hw) return { options: { videoCodec: choice, backupCodec: true, scalabilityMode: 'L1T3' }, used: choice };
  const name = choice === 'av1' ? 'AV1' : 'VP9';
  if (canSendCodec('h264') && (await hardwareEncode('h264', cap)) !== false) {
    return {
      options: { videoCodec: 'h264' },
      used: 'h264',
      note: `Bu cihazda ${name} ekran kartıyla kodlanamıyor — akıcı görüntü için H.264 kullanılıyor.`,
    };
  }
  return {
    options: {},
    used: 'auto',
    note: `Bu cihazda ${name} ekran kartıyla kodlanamıyor — VP8 kullanılıyor.`,
  };
}
