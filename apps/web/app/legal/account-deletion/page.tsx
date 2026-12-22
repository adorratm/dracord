import type { Metadata } from 'next';
import { LegalShell } from '@/components/LegalShell';

export const metadata: Metadata = {
  title: 'Hesap Silme',
  description:
    'Dracord hesabını ve hesabına bağlı verileri nasıl sileceğin, nelerin silindiği ve ne kadar sürdüğü.',
};

export default function AccountDeletionPage() {
  return (
    <LegalShell title="Dracord Hesabını Silme" updated="2026-12-21">
      <p>
        Bu sayfa, <strong>Dracord</strong> uygulamasındaki (Android, iOS, web ve masaüstü)
        hesabını ve hesabına bağlı verileri nasıl sileceğini açıklar.
      </p>

      <h2>1. Uygulamadan silme</h2>
      <ol>
        <li>Dracord’a giriş yap.</li>
        <li>
          <strong>Ayarlar → Hesap Durumu</strong> bölümünü aç (web:{' '}
          <a className="text-[#bd93f9] underline" href="/settings/account-status">
            dracord.com.tr/settings/account-status
          </a>
          ).
        </li>
        <li>
          <strong>Hesabı kalıcı sil</strong> seçeneğine dokun, onay kutusuna <strong>SİL</strong>{' '}
          yaz ve gerekiyorsa şifreni gir.
        </li>
      </ol>
      <p>
        Bir sunucunun sahibiysen, silmeden önce sunucuyu silmen ya da sahipliği başka bir
        üyeye devretmen gerekir.
      </p>

      <h2>2. Uygulamaya erişemiyorsan</h2>
      <p>
        Hesabına kayıtlı e-posta adresinden <strong>info@dracord.com.tr</strong> adresine
        “Hesap silme talebi” konulu bir e-posta gönder; kullanıcı adını belirt. Kimliğini
        doğruladıktan sonra talebini en geç 30 gün içinde işleriz.
      </p>

      <h2>3. Silme süreci</h2>
      <ul>
        <li>Talepten sonra tüm cihazlarda oturumun kapatılır.</li>
        <li>
          Hesap <strong>14 gün</strong> bekleme süresine girer. Bu süre içinde tekrar giriş
          yaparsan silme iptal edilir.
        </li>
        <li>14 gün dolduğunda hesap ve aşağıdaki veriler kalıcı olarak silinir.</li>
      </ul>

      <h2>4. Silinen veriler</h2>
      <ul>
        <li>Hesap ve profil bilgileri (e-posta, kullanıcı adı, görünen ad, avatar, bio)</li>
        <li>Gönderdiğin mesajlar ve özel mesajlar (DM)</li>
        <li>Oturumlar, cihaz bildirim kayıtları, arkadaşlıklar ve sunucu üyelikleri</li>
        <li>Tercihler ve bağlı hesap bilgileri</li>
      </ul>

      <h2>5. Saklanabilecek veriler</h2>
      <ul>
        <li>
          Güvenlik ve kötüye kullanımın önlenmesi için tutulan sınırlı kayıtlar (ör. yasaklama
          kayıtları), yasal saklama süreleri boyunca tutulabilir.
        </li>
        <li>Yedeklerdeki kopyalar, yedek döngüsü içinde (en fazla 30 gün) silinir.</li>
      </ul>

      <h2>6. Hesabı silmeden veri silme</h2>
      <p>
        Mesajlarını uygulama içinden tek tek silebilir, verilerinin bir kopyasını{' '}
        <strong>Ayarlar → Veri ve Gizlilik</strong> bölümünden indirebilirsin. Diğer silme
        talepleri için <strong>info@dracord.com.tr</strong> adresine yazabilirsin.
      </p>
    </LegalShell>
  );
}
