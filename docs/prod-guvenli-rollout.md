# Prod güvenli rollout (son değişiklikler)

Amaç: Canlıda **hiçbir mevcut özellik kırılmadan** yeni sync / gateway / keşfet kodunun çalışması.

## Varsayılanlar (flag’siz = eski davranışa yakın)

| Env | Varsayılan | Etki |
| --- | --- | --- |
| `ACTIVITY_CAS` | off | `expectedVersion` zorunlu değil. İstemci gönderirse mismatch → 409 + snapshot (zararsız reconcile) |
| `ACTIVITY_BILLIARDS_AUTHORITY` | **off** | Shot sıra doğrulaması kapalı; eski bilardo akışı aynı |
| `SOCKET_REDIS_REQUIRED` | off | Redis adapter yoksa ready yine 200 (tek instance OK) |
| `VOICE_ORPHAN_CLEANUP` | on (unset) | 90s soketsiz ses hayaletini temizler; kapat: `false` |

## Deploy sırası (zorunlu)

1. **Şema:** `stateVersion` kolonu  
   - `bash docker/schema-sync-once.sh` veya API boot `DatabaseBootstrapService` (`ADD COLUMN IF NOT EXISTS`)
2. API image roll (yeni kod)
3. Web / desktop / mobile istemciler (CAS reconcile + reconnect)

Kolon yokken yeni API `stateVersion` okursa hata alabilir → **önce şema, sonra API**.

## Davranış doğrulama (smoke)

Otomatik:

```bash
yarn smoke                 # public health + discovery + openapi
yarn smoke:staging         # flag / discovery özeti
yarn smoke:shard           # guild hash + instance
# multi-pod: SHARD_PEER_URL=http://api-b:4000 yarn smoke:shard
```

Manuel:

- [ ] Metin kanalı mesaj / presence
- [ ] Ses odası join / leave / roster (reconnect sonrası liste dolu)
- [ ] Bilardo vuruş + **sıra değişiminde nişangâh**
- [ ] Watch party play/seek (host heartbeat sessiz)
- [ ] Trivia / kelime / blackjack turu (state silinmemeli)
- [ ] Keşfet sunucu listesi + katıl
- [ ] `GET /health/ready`, `/health/activity-sync`, `/health/gateway`

## Rollback

- Önceki API/web image
- Flag’leri açtıysan kapat (`ACTIVITY_CAS`, `ACTIVITY_BILLIARDS_AUTHORITY`, `SOCKET_REDIS_REQUIRED`)
- `VOICE_ORPHAN_CLEANUP=false` ile hayalet temizliği kapatılabilir

## Bilinen güvenli farklar (kırılma değil)

- İstemci `expectedVersion` gönderir → eşzamanlı patch’te 409 + otomatik reconcile (oyun devam eder)
- Keşfet “Aktiviteler” sekmesi mağaza değil; sunucu listesi gerçek API
- Gateway metrikleri: `GET /health/gateway`

## Hangi push sunucuya deploy edilir

`Deploy production` önce **Detect server changes** işini çalıştırır (`scripts/ci/server-paths.sh`).
Yalnızca `apps/desktop`, `apps/desktop-ui`, `apps/mobile`, `docs/` veya kök `*.md` değiştiyse
sunucuda imaj çekilmez ve nginx yeniden yüklenmez; masaüstü sürümü / OTA yine çıkar.
`package.json` dosyaları ve listede olmayan her yol sunucu değişikliği sayılır.

## Sunucu teşhisi (salt okunur)

Ping sıçraması, ses kopması veya yavaş müzik botu için sunucuda:

```bash
cd /opt/dracord && git fetch -q origin main && git show origin/main:docker/diagnose.sh | bash 2>&1 | tee /tmp/dracord-diag.txt
```

Hiçbir şeyi değiştirmez; IP'leri maskeler, gizli bilgi yazdırmaz. Bakılacaklar:

- `vmstat` `st` sütunu > 0 → sanal makine CPU'su başkalarınca kullanılıyor
- UDP `RcvbufErrors` artıyor → sunucuda paket kaybı
- LiveKit `could not validate external IP` → `node_ip` yok (deploy artık otomatik yazar)
- `docker-api-run-*` konteyneri → şema senkronundan sızıntı (deploy artık temizler)
- müzik botu `resolved in Nms` / `First audio frame captured (+Nms)` → şarkı başlama süreleri
