/**
 * Kişi / çıkış sesi %100'ün üstüne çıkarılınca yükseltme (<audio>.volume 1'i geçemez).
 *
 * %100 ve altında ses HİÇ işlenmez, geldiği gibi çalar. Burada eşitleyici / EQ yok: konuşmayı öne çıkarmak
 * için eklenen eşitleyici dip gürültüsünü ~13 dB yükseltip sürekli cızırtı yapıyordu.
 */

/** Sabit hız: varsayılan bırakılırsa hoparlörünki alınır; telefon modundaki Bluetooth'ta (16 kHz) ses boğuklaşır */
const SAMPLE_RATE = 48_000;
const CHECK_MS = 250;
/** Karşı taraf konuşurken yükseltilmiş ses bu kadar denetim boyunca boşsa ham sese dön */
const SILENT_CHECKS = 3;

let ctx: AudioContext | null = null;

function context(): AudioContext {
  if (!ctx || ctx.state === 'closed') ctx = new AudioContext({ sampleRate: SAMPLE_RATE, latencyHint: 'interactive' });
  return ctx;
}

type Chain = { setGain: (gain: number) => void; release: () => void };

function startChain(el: HTMLMediaElement, raw: MediaStream, isSpeaking: () => boolean): Chain {
  const ac = context();
  const source = ac.createMediaStreamSource(raw);
  const gain = ac.createGain();
  // Yalnız tepeleri tutar; normal seviyeye dokunmaz
  const limiter = ac.createDynamicsCompressor();
  limiter.threshold.value = -3;
  limiter.knee.value = 0;
  limiter.ratio.value = 20;
  limiter.attack.value = 0.001;
  limiter.release.value = 0.1;
  const trim = ac.createGain();
  trim.gain.value = 0.85;
  const analyser = ac.createAnalyser();
  analyser.fftSize = 16384;
  const out = ac.createMediaStreamDestination();
  source.connect(gain).connect(limiter).connect(trim);
  trim.connect(out);
  trim.connect(analyser);

  // Chromium, uzak sesi ancak bir medya elemanı çekiyorsa Web Audio'ya verir
  const pump = new Audio();
  pump.muted = true;
  pump.srcObject = raw;
  void pump.play().catch(() => undefined);
  if (ac.state === 'suspended') void ac.resume().catch(() => undefined);

  const samples = new Float32Array(analyser.fftSize);
  let silentChecks = 0;
  let lastTime = ac.currentTime;
  const play = (stream: MediaStream) => {
    if (el.srcObject === stream) return;
    el.srcObject = stream;
    void el.play().catch(() => undefined);
  };
  // Yükseltilmiş ses gerçekten akıyorsa ona geç; motor takılırsa ham sese dön
  const timer = window.setInterval(() => {
    const flowing = ac.state === 'running' && ac.currentTime > lastTime;
    lastTime = ac.currentTime;
    if (!flowing) {
      play(raw);
      if (ac.state !== 'running') void ac.resume().catch(() => undefined);
      return;
    }
    analyser.getFloatTimeDomainData(samples);
    if (samples.some((v) => Math.abs(v) > 0.0005)) {
      silentChecks = 0;
      play(out.stream);
      return;
    }
    silentChecks = isSpeaking() ? silentChecks + 1 : 0;
    if (silentChecks >= SILENT_CHECKS) play(raw);
  }, CHECK_MS);

  return {
    setGain: (value) => {
      gain.gain.value = value;
    },
    release: () => {
      window.clearInterval(timer);
      play(raw);
      source.disconnect();
      trim.disconnect();
      pump.srcObject = null;
    },
  };
}

export interface VoiceBoost {
  /** ≤ 1 → ham ses; > 1 → yükseltilmiş */
  setGain: (gain: number) => void;
  release: () => void;
}

/** `el` zaten `track`'i çalıyor olmalı. */
export function createVoiceBoost(
  el: HTMLMediaElement,
  track: MediaStreamTrack,
  isSpeaking: () => boolean,
): VoiceBoost {
  const raw = new MediaStream([track]);
  let chain: Chain | null = null;
  const release = () => {
    chain?.release();
    chain = null;
  };
  return {
    setGain: (gain) => {
      if (gain <= 1) {
        release();
        return;
      }
      try {
        chain ??= startChain(el, raw, isSpeaking);
        chain.setGain(gain);
      } catch (err) {
        console.warn('[voice] ses yükseltilemedi', err);
      }
    },
    release,
  };
}
