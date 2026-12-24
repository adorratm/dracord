import { loadParticipantVolumes, saveParticipantVolumes } from '@/lib/participant-volumes';

const FIXED_KEY = 'dracord_participant_volumes_fixed';

/**
 * Eski sürüm kişi seviyesini kaydedip odaya girişte uygulamıyordu; sürgü 100'de kesilip sesi kısıyordu.
 * O dönemden kalan değerlere güvenilmez: uygulanmaya başlayınca kimse sessiz kalmasın diye bir kez sıfırlanır.
 */
export function loadDesktopParticipantVolumes(): Record<string, number> {
  try {
    if (localStorage.getItem(FIXED_KEY) !== '1') {
      saveParticipantVolumes({});
      localStorage.setItem(FIXED_KEY, '1');
    }
  } catch {
    /* gizli mod */
  }
  return loadParticipantVolumes();
}
