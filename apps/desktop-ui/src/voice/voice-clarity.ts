/**
 * Konuşanları netleştir: arkada video / müzik çalarken ses altta kalmasın.
 * Uğultuyu keser, anlaşılırlık bandını (~3 kHz) açar, kısık sesi yükseltip bağıranı tutar.
 *
 * İşlenmiş ses aynı <audio> elemanından çalınır; susturma, ses seviyesi ve hoparlör seçimi değişmeden çalışır.
 * İşlenmiş ses akmıyorsa eleman ham sesi çalar — netleştirme yüzünden kimse sessiz kalmaz.
 */
let ctx: AudioContext | null = null;

function context(): AudioContext {
  if (!ctx || ctx.state === 'closed') ctx = new AudioContext({ latencyHint: 'interactive' });
  return ctx;
}

/** `boost` eşitleyicinin arkasında: önünde olsaydı eşitleyici kullanıcının artışını geri bastırırdı */
function buildChain(ac: AudioContext, input: AudioNode, boost: GainNode): AudioNode {
  const rumble = ac.createBiquadFilter();
  rumble.type = 'highpass';
  rumble.frequency.value = 90;

  const presence = ac.createBiquadFilter();
  presence.type = 'peaking';
  presence.frequency.value = 3000;
  presence.Q.value = 0.8;
  presence.gain.value = 4;

  // Chromium'da bu düğüm kendi telafi kazancını da uygular; ayrıca yükseltmeye gerek yok
  const leveler = ac.createDynamicsCompressor();
  leveler.threshold.value = -32;
  leveler.knee.value = 12;
  leveler.ratio.value = 4;
  leveler.attack.value = 0.004;
  leveler.release.value = 0.2;

  // Tepe sınırı: yükselen ses çatlamasın
  const limiter = ac.createDynamicsCompressor();
  limiter.threshold.value = -3;
  limiter.knee.value = 0;
  limiter.ratio.value = 20;
  limiter.attack.value = 0.001;
  limiter.release.value = 0.1;
  const trim = ac.createGain();
  trim.gain.value = 0.85;

  input.connect(rumble).connect(presence).connect(leveler).connect(boost).connect(limiter).connect(trim);
  return trim;
}

/** İşlenmiş sese geçmeden / geçtikten sonra denetim aralığı (ms) */
const CHECK_MS = 250;
/** Karşı taraf konuşurken işlenmiş ses bu kadar denetim boyunca boşsa ham sese dön */
const SILENT_CHECKS = 3;

export interface VoiceClarity {
  /** 1 = olduğu gibi; üstü yükseltir (tepe sınırlayıcı çatlamayı önler) */
  setBoost: (gain: number) => void;
  /** Şu an işlenmiş ses mi çalıyor */
  isProcessed: () => boolean;
  release: () => void;
}

/**
 * `el` zaten `track`'i çalıyor olmalı. Ham sesle başlar; işlenmiş sesin gerçekten aktığı görülünce ona geçer,
 * akış durursa (ses motoru takıldı, hoparlör değişti) geri döner.
 */
export function applyVoiceClarity(
  el: HTMLMediaElement,
  track: MediaStreamTrack,
  isSpeaking: () => boolean,
): VoiceClarity {
  const raw = new MediaStream([track]);
  const none: VoiceClarity = { setBoost: () => undefined, isProcessed: () => false, release: () => undefined };
  let ac: AudioContext;
  let source: MediaStreamAudioSourceNode;
  let boost: GainNode;
  let analyser: AnalyserNode;
  let out: MediaStreamAudioDestinationNode;
  try {
    ac = context();
    source = ac.createMediaStreamSource(raw);
    boost = ac.createGain();
    analyser = ac.createAnalyser();
    analyser.fftSize = 16384;
    out = ac.createMediaStreamDestination();
    const end = buildChain(ac, source, boost);
    end.connect(out);
    end.connect(analyser);
  } catch {
    return none;
  }
  // Chromium, uzak sesi ancak bir medya elemanı çekiyorsa Web Audio'ya verir
  const pump = new Audio();
  pump.muted = true;
  pump.srcObject = raw;
  void pump.play().catch(() => undefined);
  if (ac.state === 'suspended') void ac.resume().catch(() => undefined);

  const samples = new Float32Array(analyser.fftSize);
  let processed = false;
  let silentChecks = 0;
  let lastTime = ac.currentTime;

  const play = (next: boolean) => {
    if (processed === next) return;
    processed = next;
    el.srcObject = next ? out.stream : raw;
    void el.play().catch(() => undefined);
  };
  const timer = window.setInterval(() => {
    const flowing = ac.state === 'running' && ac.currentTime > lastTime;
    lastTime = ac.currentTime;
    if (!flowing) {
      play(false);
      if (ac.state !== 'running') void ac.resume().catch(() => undefined);
      return;
    }
    analyser.getFloatTimeDomainData(samples);
    if (samples.some((v) => Math.abs(v) > 0.0005)) {
      silentChecks = 0;
      play(true);
      return;
    }
    silentChecks = isSpeaking() ? silentChecks + 1 : 0;
    if (silentChecks >= SILENT_CHECKS) play(false);
  }, CHECK_MS);

  return {
    setBoost: (gain) => {
      boost.gain.value = Math.max(1, gain);
    },
    isProcessed: () => processed,
    release: () => {
      window.clearInterval(timer);
      source.disconnect();
      boost.disconnect();
      out.disconnect();
      pump.srcObject = null;
    },
  };
}
