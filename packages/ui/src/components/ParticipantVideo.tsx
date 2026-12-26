import { useCallback, useRef, type VideoHTMLAttributes } from 'react';

type Props = Omit<VideoHTMLAttributes<HTMLVideoElement>, 'ref'> & {
  participantId: string;
  onVideoRef?: (participantId: string, el: HTMLVideoElement | null) => void;
};

/**
 * Kamera görüntüsü. Satır içi `ref={(el) => …}` her çizimde null + öğe ile çağrılır; bu da görüntüyü
 * söküp takar ve biri konuştukça siyah kırpma yapar. Burada ref yalnız kişi değişince yenilenir.
 */
export function ParticipantVideo({ participantId, onVideoRef, ...rest }: Props) {
  const latest = useRef(onVideoRef);
  latest.current = onVideoRef;
  const ref = useCallback(
    (el: HTMLVideoElement | null) => latest.current?.(participantId, el),
    [participantId],
  );
  return <video ref={ref} playsInline autoPlay {...rest} />;
}
