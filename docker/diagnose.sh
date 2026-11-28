#!/usr/bin/env bash
# Dracord sunucu teşhisi — SALT OKUNUR. Hiçbir şeyi değiştirmez, yeniden başlatmaz.
# IP adresleri maskelenir; şifre, anahtar, kullanıcı adı veya şarkı adı yazdırılmaz.
#
# Sunucuda çalıştır:
#   cd /opt/dracord && git fetch -q origin main && git show origin/main:docker/diagnose.sh | bash 2>&1 | tee /tmp/dracord-diag.txt
#
# Yaklaşık 1 dakika sürer. Çıktının tamamını (veya /tmp/dracord-diag.txt dosyasını) gönder.
set -u

scrub() {
  sed -E 's/[0-9]{1,3}(\.[0-9]{1,3}){3}/x.x.x.x/g; s/\b[0-9a-fA-F]{1,4}(:[0-9a-fA-F]{0,4}){3,7}\b/x::x/g'
}
hdr() { echo; echo "===== $* ====="; }
cname() { docker ps --format '{{.Names}}' | grep -E "$1" | head -1; }

hdr "zaman / makine"
date -u +"%Y-%m-%dT%H:%M:%SZ"
uptime
nproc
lscpu 2>/dev/null | grep -E '^(Model name|CPU\(s\)|Hypervisor vendor|Thread)'
free -m | head -3
df -h / | tail -1

hdr "vmstat 2sn x15 (st sütunu = CPU çalınması; wa = disk bekleme)"
vmstat 2 15

hdr "pressure (avg10/avg60/avg300)"
for f in cpu io memory; do echo "$f: $(head -1 /proc/pressure/$f 2>/dev/null || echo yok)"; done

hdr "UDP sayaçları (RcvbufErrors/SndbufErrors > 0 = paket kaybı)"
grep -E '^Udp:' /proc/net/snmp
sysctl net.core.rmem_max net.core.wmem_max net.core.rmem_default net.core.netdev_max_backlog 2>/dev/null
echo "-- 10 sn sonra fark:"
a=$(awk '/^Udp:/{getline; print $3, $4, $6, $7}' /proc/net/snmp); sleep 10
b=$(awk '/^Udp:/{getline; print $3, $4, $6, $7}' /proc/net/snmp)
echo "önce  (NoPorts InErrors RcvbufErrors SndbufErrors): $a"
echo "sonra (NoPorts InErrors RcvbufErrors SndbufErrors): $b"

hdr "sunucunun kendi ağı (1.1.1.1'e ping, 30 örnek)"
ping -c 30 -i 0.2 1.1.1.1 2>/dev/null | tail -2

hdr "ağ arayüzü hataları / düşen paketler"
ip -s link 2>/dev/null | grep -A5 -E '^[0-9]+: (eth|ens|enp)' | grep -vE 'link/|altname' | head -20

hdr "bağlantı özeti"
ss -s 2>/dev/null | head -8

hdr "konteynerler"
docker ps --format '{{.Names}}\t{{.Status}}\t{{.Image}}' | sort
echo
echo "-- anlık CPU / RAM (en yüksekten):"
docker stats --no-stream --format '{{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}' | sort -t$'\t' -k2 -rn | head -25

LK=$(cname livekit)
hdr "livekit ($LK) ayarları (anahtarlar hariç)"
if [[ -f /opt/dracord/docker/livekit.prod.yaml ]]; then
  sed '/^keys:/,$d' /opt/dracord/docker/livekit.prod.yaml | scrub
fi
docker inspect -f 'başladı={{.State.StartedAt}} yeniden_başlama={{.RestartCount}} imaj={{.Config.Image}} ağ={{.HostConfig.NetworkMode}}' "$LK" 2>/dev/null
docker inspect -f '{{range $p, $c := .NetworkSettings.Ports}}{{$p}} {{end}}' "$LK" 2>/dev/null

hdr "livekit son 24 saat: WARN/ERROR mesaj sayıları"
docker logs --since 24h "$LK" 2>&1 \
  | awk -F'\t' '($2 ~ /WARN|ERROR/) {print $2" | "$5; next} /"level":"(warn|error)"/ {match($0, /"msg":"[^"]*"/); print substr($0, RSTART, RLENGTH)}' \
  | scrub | cut -c1-110 | sort | uniq -c | sort -rn | head -30

hdr "livekit son 24 saat: saat başına katılımcı kapanma / yeniden bağlanma"
docker logs -t --since 24h "$LK" 2>&1 \
  | grep -iE 'participant closing|reconnect|resum|signal.*(closed|error)|ICE (failed|disconnected)|connection timeout|peer connection state' \
  | cut -c1-13 | sort | uniq -c | tail -24
echo "-- kapanma sebepleri:"
docker logs --since 24h "$LK" 2>&1 | grep -i 'participant closing' | grep -oE '"reason": ?"[^"]*"' | sort | uniq -c | sort -rn | head -10

MB=$(cname music-bot)
hdr "music-bot ($MB) son 48 saat"
docker inspect -f 'başladı={{.State.StartedAt}} yeniden_başlama={{.RestartCount}}' "$MB" 2>/dev/null
docker logs --since 48h "$MB" 2>&1 \
  | grep -oE '\[yt-dlp\] (meta fail \([^)]*\)|resolved in [0-9]+ms \([^)]*\)|resolved via relay)|resolve failed|yt-dlp timeout|First audio frame captured \(\+[0-9]+ms[^)]*\)|cached stream produced no audio|prefetch failed|Playback ended \(frames=[0-9]+, natural=(true|false)\)' \
  | sed -E 's/frames=[1-9][0-9]*/frames=N/; s/in [0-9]+ms/in Nms/; s/\+[0-9]+ms/+Nms/' | sort | uniq -c | sort -rn | head -20
echo "-- YouTube çözüm süreleri (ms, son 15):"
docker logs --since 48h "$MB" 2>&1 | grep -oE 'resolved in [0-9]+ms' | grep -oE '[0-9]+' | tail -15 | tr '\n' ' '; echo
echo "-- ilk ses karesi gecikmesi (ms, son 15):"
docker logs --since 48h "$MB" 2>&1 | grep -oE 'First audio frame captured \(\+[0-9]+ms' | grep -oE '[0-9]+' | tail -15 | tr '\n' ' '; echo
echo "-- play_next → ilk ses (sn, son 15):"
docker logs -t --since 48h "$MB" 2>&1 | awk '
  /job play_next/ { split($1,a,"T"); split(a[2],b,":"); t0=b[1]*3600+b[2]*60+b[3]+0 }
  /First audio frame captured/ && t0 { split($1,a,"T"); split(a[2],b,":"); d=b[1]*3600+b[2]*60+b[3]-t0; if (d<0) d+=86400; printf "%.1f ", d; t0=0 }' | tail -c 200; echo
echo "-- en sık YouTube hataları:"
docker logs --since 48h "$MB" 2>&1 | grep -oE '\[yt-dlp\] meta fail \([^)]*\): .{0,90}' | scrub | sort | uniq -c | sort -rn | head -8

API1=$(cname 'api-[0-9]+$|api-1$')
hdr "api ($API1) son 24 saat"
for c in $(docker ps --format '{{.Names}}' | grep -E 'docker-api-'); do
  docker inspect -f "$c başladı={{.State.StartedAt}} yeniden_başlama={{.RestartCount}}" "$c"
done
docker logs --since 24h "$API1" 2>&1 | grep -oE 'Voice orphan cleaned|Cross-instance socket check failed|Redis adapter (enabled|failed)|Disconnect cleanup failed|ECONNREFUSED|ETIMEDOUT|heap out of memory' | sort | uniq -c | sort -rn

hdr "deploy yoğunluğu (son 48 saat, saat başına imaj indirme)"
docker events --since 48h --until 0s --filter type=image --filter event=pull --format '{{.Time}}' 2>/dev/null \
  | while read -r t; do date -u -d "@$t" +'%Y-%m-%d %H:00'; done | uniq -c | tail -20

hdr "nginx: rtc / websocket zaman aşımları"
NG=$(cname nginx)
docker exec "$NG" nginx -T 2>/dev/null | grep -E 'worker_shutdown_timeout|worker_connections' | sort -u
docker exec "$NG" nginx -T 2>/dev/null | awk '/server_name[^;]*(rtc|api)\.dracord/ {p=1} p && /proxy_(read|send)_timeout|proxy_buffering|location/ {print} /^\s*}\s*$/ && p {n++} n>6 {p=0; n=0}' | head -20

hdr "bitti"
