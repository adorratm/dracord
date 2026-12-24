/**
 * Konuşanları netleştir: arkada video / müzik çalarken ses altta kalmasın.
 * Uğultuyu keser, anlaşılırlık bandını (~3 kHz) açar, kısık sesi yükseltip bağıranı tutar.
 *
 * İşlenmiş ses aynı <audio> elemanından çalınır; susturma, ses seviyesi ve hoparlör seçimi değişmeden çalışır.
 * Ses motoru çalışmıyorsa eleman ham sese döner — netleştirme yüzünden kimse sessiz kalmaz.
 */
let ctx: AudioContext | null = null;

function context(): AudioContext {
  if (!ctx || ctx.state === 'closed') ctx = new AudioContext({ latencyHint: 'interactive' });
  return ctx;
}

function buildChain(ac: AudioContext, input: AudioNode): AudioNode {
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

  input.connect(rumble).connect(presence).connect(leveler).connect(limiter).connect(trim);
  return trim;
}

/** `el` zaten `track`'i çalıyor olmalı. Dönen fonksiyon düğümleri bırakır. */
export function applyVoiceClarity(el: HTMLMediaElement, track: MediaStreamTrack): () => void {
  let ac: AudioContext;
  let source: MediaStreamAudioSourceNode;
  let out: MediaStreamAudioDestinationNode;
  const raw = new MediaStream([track]);
  try {
    ac = context();
    source = ac.createMediaStreamSource(raw);
    out = ac.createMediaStreamDestination();
    buildChain(ac, source).connect(out);
  } catch {
    return () => undefined;
  }
  // Chromium, uzak sesi ancak bir medya elemanı çekiyorsa Web Audio'ya verir
  const pump = new Audio();
  pump.muted = true;
  pump.srcObject = raw;
  void pump.play().catch(() => undefined);

  const pick = () => {
    const next = ac.state === 'running' ? out.stream : raw;
    if (el.srcObject === next) return;
    el.srcObject = next;
    void el.play().catch(() => undefined);
  };
  ac.addEventListener('statechange', pick);
  if (ac.state === 'suspended') void ac.resume().catch(() => undefined);
  pick();

  return () => {
    ac.removeEventListener('statechange', pick);
    source.disconnect();
    out.disconnect();
    pump.srcObject = null;
  };
}
