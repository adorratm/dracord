import type { Metadata } from 'next';
import { LegalShell } from '@/components/LegalShell';

export const metadata: Metadata = {
  title: 'Destek',
  description: 'Dracord destek: iletişim, sık sorulan sorular, hesap ve gizlilik yardımı.',
};

export default function SupportPage() {
  return (
    <LegalShell title="Destek" updated="2026-12-21">
      <p>
        Dracord ile ilgili bir sorun mu yaşıyorsun? Aşağıdaki yollarla bize ulaşabilirsin.
      </p>

      <h2>İletişim</h2>
      <p>
        E-posta: <strong>info@dracord.com.tr</strong>
        <br />
        Mesajında kullanıcı adını, kullandığın cihazı (Android, iOS, web, masaüstü) ve
        sorunu kısaca belirtirsen daha hızlı yardımcı olabiliriz. Genellikle 2 iş günü
        içinde yanıt veririz.
      </p>

      <h2>Sık sorulanlar</h2>
      <h3>Giriş yapamıyorum</h3>
      <p>
        Hesabını oluştururken kullandığın yöntemle (Google, Apple veya e-posta ve şifre) giriş
        yapmayı dene. Olmazsa kullanıcı adınla birlikte bize e-posta gönder.
      </p>
      <h3>Sesli odada sesim gitmiyor</h3>
      <p>
        Cihaz ayarlarından Dracord’a mikrofon izni verdiğinden emin ol. Android’de ses
        odasındayken bildirim çubuğunda Dracord bildiriminin göründüğünü kontrol et.
      </p>
      <h3>Bildirim alamıyorum</h3>
      <p>
        Cihaz ayarlarında Dracord bildirimlerinin açık olduğunu ve uygulama içinde{' '}
        <strong>Ayarlar → Bildirimler</strong> bölümünü kontrol et.
      </p>
      <h3>Bir kullanıcıyı veya içeriği şikayet etmek istiyorum</h3>
      <p>
        Mesaja uzun basıp <strong>Mesaj bildir</strong> seçeneğini kullan; aynı menüden
        mesajın yazarını <strong>Engelle</strong> ile engelleyebilirsin. Ayrıntılar için{' '}
        <a className="text-[#bd93f9] underline" href="/legal/community">
          Topluluk Kuralları
        </a>
        .
      </p>
      <h3>Hesabımı silmek istiyorum</h3>
      <p>
        Adımlar için{' '}
        <a className="text-[#bd93f9] underline" href="/legal/account-deletion">
          Hesap Silme
        </a>{' '}
        sayfasına bak.
      </p>

      <h2>Yasal</h2>
      <ul>
        <li>
          <a className="text-[#bd93f9] underline" href="/legal/privacy">
            Gizlilik Politikası
          </a>
        </li>
        <li>
          <a className="text-[#bd93f9] underline" href="/legal/terms">
            Kullanım Koşulları
          </a>
        </li>
        <li>
          <a className="text-[#bd93f9] underline" href="/legal/kvkk">
            KVKK Aydınlatma Metni
          </a>
        </li>
      </ul>
    </LegalShell>
  );
}
