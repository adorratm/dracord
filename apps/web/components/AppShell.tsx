'use client';

import type { GuildSummary } from '@dracord/types';
import type { TitleBarNavId } from '@dracord/ui';
import {
  Modal,
  readBackupFile,
  SearchableSelect,
  ServerRail,
  TitleBar,
  type ServerRailGuild,
  type ServerRailGuildAction,
} from '@dracord/ui';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useAuth } from '@/components/AuthProvider';
import { AppTour } from '@/components/AppTour';
import { openQuickSearch } from '@/components/GlobalSearch';
import { NotificationBell } from '@/components/NotificationBell';
import {
  invalidateGuildNavCache,
  peekGuildNavCache,
  prefetchGuildNav,
} from '@/hooks/useGuildNav';
import { trackInviteAccept } from '@/lib/analytics';
import { markChannelVisited } from '@/lib/channel-view-cache';
import { useUserPreferences } from '@/lib/user-preferences';


const LAST_CHANNEL_KEY = 'dracord:last-channel';
const LAST_CHANNEL_BY_GUILD_KEY = 'dracord:last-channel-by-guild';

export function rememberChannel(guildId: string, channelId: string) {
  markChannelVisited(channelId);
  try {
    localStorage.setItem(LAST_CHANNEL_KEY, JSON.stringify({ guildId, channelId }));
    const raw = localStorage.getItem(LAST_CHANNEL_BY_GUILD_KEY);
    const map = raw ? (JSON.parse(raw) as Record<string, string>) : {};
    map[guildId] = channelId;
    localStorage.setItem(LAST_CHANNEL_BY_GUILD_KEY, JSON.stringify(map));
  } catch {
    // ignore
  }
}

export function readLastChannel(): { guildId: string; channelId: string } | null {
  try {
    const raw = localStorage.getItem(LAST_CHANNEL_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as { guildId: string; channelId: string };
  } catch {
    return null;
  }
}

export function readGuildLastChannel(guildId: string): string | null {
  try {
    const raw = localStorage.getItem(LAST_CHANNEL_BY_GUILD_KEY);
    if (!raw) return null;
    const map = JSON.parse(raw) as Record<string, string>;
    return map[guildId] ?? null;
  } catch {
    return null;
  }
}

function pickDefaultChannel(
  channels: { id: string; type: string }[],
): { id: string; type: string } | undefined {
  return (
    channels.find((c) => c.type === 'TEXT') ??
    channels.find((c) => c.type === 'FORUM') ??
    channels.find((c) => c.type === 'VOICE') ??
    channels[0]
  );
}

export interface AppShellProps {
  children: ReactNode;
  guilds?: ServerRailGuild[];
  activeGuildId?: string | null;
  homeActive?: boolean;
  showServerRail?: boolean;
  titleBarNav?: TitleBarNavId;
  subtitle?: string;
  onGuildsChanged?: () => void;
}

export function AppShell({
  children,
  guilds = [],
  activeGuildId,
  homeActive = false,
  showServerRail = true,
  titleBarNav = 'servers',
  subtitle = 'Dracord',
  onGuildsChanged,
}: AppShellProps) {
  const router = useRouter();
  const { client, user } = useAuth();
  const { prefs, setSection } = useUserPreferences();
  const [createOpen, setCreateOpen] = useState(false);
  const [exploreOpen, setExploreOpen] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [serverName, setServerName] = useState('');
  const [discoverable, setDiscoverable] = useState(true);
  const [discoverCategory, setDiscoverCategory] = useState<
    'gaming' | 'music' | 'entertainment' | 'tech' | 'education'
  >('gaming');
  const [inviteCode, setInviteCode] = useState('');
  const [discover, setDiscover] = useState<GuildSummary[]>([]);
  const [discoverQuery, setDiscoverQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [serversOpen, setServersOpen] = useState(false);
  const [leaveTarget, setLeaveTarget] = useState<ServerRailGuild | null>(null);
  const [createdInviteUrl, setCreatedInviteUrl] = useState<string | null>(null);
  /** Ayrılma sonrası parent reload olana kadar rayı anında güncelle */
  const [guildsOverride, setGuildsOverride] = useState<ServerRailGuild[] | null>(null);

  useEffect(() => {
    setGuildsOverride(null);
  }, [guilds]);

  const baseGuilds = guildsOverride ?? guilds;

  const displayGuilds = useMemo(() => {
    const favSet = new Set(prefs.appearance.favoriteGuildIds ?? []);
    const order = prefs.appearance.guildOrderIds ?? [];
    const byId = new Map(baseGuilds.map((g) => [g.id, g]));
    const ordered: ServerRailGuild[] = [];
    for (const id of order) {
      const g = byId.get(id);
      if (g) {
        ordered.push({ ...g, favorite: favSet.has(g.id) });
        byId.delete(id);
      }
    }
    for (const g of byId.values()) {
      ordered.push({ ...g, favorite: favSet.has(g.id) });
    }
    const favs = ordered.filter((g) => g.favorite);
    const rest = ordered.filter((g) => !g.favorite);
    return [...favs, ...rest];
  }, [baseGuilds, prefs.appearance.favoriteGuildIds, prefs.appearance.guildOrderIds]);

  const openGuild = useCallback(
    (guildId: string) => {
      setServersOpen(false);
      const cached = peekGuildNavCache(guildId);
      const remembered = readGuildLastChannel(guildId);
      const cachedChannel =
        (remembered && cached?.channels.some((c) => c.id === remembered)
          ? remembered
          : null) ??
        (remembered && !cached ? remembered : null) ??
        pickDefaultChannel(cached?.channels ?? [])?.id ??
        null;

      if (cachedChannel) {
        rememberChannel(guildId, cachedChannel);
        router.push(`/channels/${guildId}/${cachedChannel}`);
        void prefetchGuildNav(client, guildId);
        return;
      }

      void (async () => {
        try {
          const snap = await prefetchGuildNav(client, guildId);
          let channels = snap?.channels ?? [];
          if (!channels.length) {
            await new Promise((r) => setTimeout(r, 250));
            channels = await client.getGuildChannels(guildId);
          }
          const text = pickDefaultChannel(channels);
          if (text) {
            rememberChannel(guildId, text.id);
            router.push(`/channels/${guildId}/${text.id}`);
            return;
          }
          setError('Bu sunucuda görüntülenebilir kanal yok.');
        } catch (e) {
          setError(e instanceof Error ? e.message : 'Sunucu açılamadı');
        }
      })();
    },
    [client, router],
  );

  const prefetchGuild = useCallback(
    (guildId: string) => {
      if (peekGuildNavCache(guildId)?.channels.length) return;
      void prefetchGuildNav(client, guildId);
    },
    [client],
  );

  const onNavClick = useCallback(
    (id: TitleBarNavId) => {
      if (id === 'direct-messages') {
        router.push('/channels/@me');
        return;
      }
      if (id === 'settings') {
        router.push('/settings');
        return;
      }
      if (id === 'servers') {
        const last = readLastChannel();
        if (last) {
          router.push(`/channels/${last.guildId}/${last.channelId}`);
          return;
        }
        if (guilds[0]) void openGuild(guilds[0].id);
        else router.push('/channels/@me');
        return;
      }
      if (id === 'voice') {
        const last = readLastChannel();
        if (last) {
          void (async () => {
            try {
              const channels = await client.getGuildChannels(last.guildId);
              const voice =
                channels.find((c) => c.id === last.channelId && c.type === 'VOICE') ??
                channels.find((c) => c.type === 'VOICE');
              if (voice) {
                router.push(`/channels/${last.guildId}/${voice.id}`);
                return;
              }
            } catch {
              // fall through
            }
            router.push(`/channels/${last.guildId}/${last.channelId}`);
          })();
          return;
        }
        router.push('/channels/@me');
      }
    },
    [router, guilds, openGuild, client],
  );

  useEffect(() => {
    if (!exploreOpen) {
      setDiscoverQuery('');
      return;
    }
    const t = window.setTimeout(() => {
      void client
        .discoverGuilds(discoverQuery.trim() || undefined)
        .then(setDiscover)
        .catch(() => setDiscover([]));
    }, 250);
    return () => window.clearTimeout(t);
  }, [exploreOpen, discoverQuery, client]);

  const createServerFromFile = async (f: File) => {
    setBusy(true);
    setError(null);
    try {
      const data = await readBackupFile(f);
      const r = await client.createGuildFromBackup(data, serverName.trim() || undefined);
      setCreateOpen(false);
      setServerName('');
      setGuildsOverride(null);
      invalidateGuildNavCache();
      onGuildsChanged?.();
      await openGuild(r.guildId);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Yedek yüklenemedi');
    } finally {
      setBusy(false);
    }
  };

  const createServer = async () => {
    setBusy(true);
    setError(null);
    try {
      const guild = await client.createGuild({
        name: serverName.trim() || 'Yeni sunucu',
        discoverable,
        discoverCategory,
      });
      setCreateOpen(false);
      setServerName('');
      setDiscoverCategory('gaming');
      setGuildsOverride((prev) => {
        const base = prev ?? guilds;
        if (base.some((g) => g.id === guild.id)) return base;
        return [...base, guild];
      });
      invalidateGuildNavCache();
      onGuildsChanged?.();
      await openGuild(guild.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Sunucu oluşturulamadı');
    } finally {
      setBusy(false);
    }
  };

  const joinInvite = async () => {
    setBusy(true);
    setError(null);
    try {
      const code = inviteCode.trim().split('/').pop() ?? '';
      const guild = await client.joinInvite(code);
      trackInviteAccept(guild.id, code);
      void client
        .trackFunnel('invite_accept', { guildId: guild.id, code })
        .catch(() => undefined);
      setInviteOpen(false);
      setInviteCode('');
      setGuildsOverride((prev) => {
        const base = prev ?? guilds;
        if (base.some((g) => g.id === guild.id)) return base;
        return [...base, guild];
      });
      invalidateGuildNavCache(guild.id);
      onGuildsChanged?.();
      await openGuild(guild.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Davet geçersiz');
    } finally {
      setBusy(false);
    }
  };

  const createGuildInvite = useCallback(
    async (guildId: string) => {
      setBusy(true);
      setError(null);
      try {
        const invite = await client.createInvite(guildId);
        const origin = typeof window !== 'undefined' ? window.location.origin : '';
        const url = `${origin}/invite/${invite.code}`;
        setCreatedInviteUrl(url);
        try {
          await navigator.clipboard.writeText(url);
        } catch {
          // panoya yazılamazsa modal yine gösterilir
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Davet oluşturulamadı');
      } finally {
        setBusy(false);
      }
    },
    [client],
  );

  // Yönetimce kapatılan sunucu soldaki listeden hemen düşsün, açılan geri gelsin
  useEffect(() => {
    if (!user?.id) return;
    return client.onGuildAccess((p) => {
      invalidateGuildNavCache();
      if (p.state === 'open') {
        void client.listGuilds().then(setGuildsOverride).catch(() => undefined);
        return;
      }
      setGuildsOverride((prev) => (prev ?? guilds).filter((g) => g.id !== p.guildId));
    });
  }, [client, user?.id, guilds]);

  const leaveGuild = useCallback(async () => {
    if (!leaveTarget) return;
    setBusy(true);
    setError(null);
    try {
      const leftId = leaveTarget.id;
      await client.leaveGuild(leftId);
      setLeaveTarget(null);
      invalidateGuildNavCache(leftId);
      setGuildsOverride((prev) => (prev ?? guilds).filter((g) => g.id !== leftId));
      onGuildsChanged?.();
      if (activeGuildId === leftId) {
        router.push('/channels/@me');
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Sunucudan ayrılınamadı');
    } finally {
      setBusy(false);
    }
  }, [leaveTarget, client, onGuildsChanged, activeGuildId, router, guilds]);

  const getGuildActions = useCallback(
    (guild: ServerRailGuild): ServerRailGuildAction[] => {
      const isOwner = Boolean(user?.id && guild.ownerId && guild.ownerId === user.id);
      const isFav = (prefs.appearance.favoriteGuildIds ?? []).includes(guild.id);
      const actions: ServerRailGuildAction[] = [
        {
          id: 'favorite',
          label: isFav ? 'Favorilerden çıkar' : 'Favorilere ekle',
          onSelect: () => {
            const cur = prefs.appearance.favoriteGuildIds ?? [];
            const next = isFav
              ? cur.filter((id) => id !== guild.id)
              : [...cur, guild.id];
            setSection('appearance', { favoriteGuildIds: next });
          },
        },
        {
          id: 'invite',
          label: 'Davet oluştur',
          onSelect: () => {
            setServersOpen(false);
            void createGuildInvite(guild.id);
          },
        },
        {
          id: 'settings',
          label: 'Sunucu ayarları',
          onSelect: () => {
            setServersOpen(false);
            router.push(`/guilds/${guild.id}/settings`);
          },
        },
      ];
      if (!isOwner) {
        actions.push({
          id: 'leave',
          label: 'Sunucudan ayrıl',
          danger: true,
          onSelect: () => {
            setServersOpen(false);
            setError(null);
            setLeaveTarget(guild);
          },
        });
      }
      return actions;
    },
    [
      user?.id,
      createGuildInvite,
      router,
      prefs.appearance.favoriteGuildIds,
      setSection,
    ],
  );

  const serverRailProps = {
    guilds: displayGuilds,
    activeGuildId,
    homeActive,
    onHomeClick: () => {
      setServersOpen(false);
      router.push('/channels/@me');
    },
    onGuildClick: (guildId: string) => openGuild(guildId),
    onGuildPrefetch: prefetchGuild,
    onAddClick: () => {
      setError(null);
      setServersOpen(false);
      setCreateOpen(true);
    },
    onExploreClick: () => {
      setError(null);
      setServersOpen(false);
      router.push('/discover');
    },
    getGuildActions,
    onGuildReorder: (orderedIds: string[]) => {
      setSection('appearance', { guildOrderIds: orderedIds });
    },
  };

  return (
    <div className="flex flex-col h-dvh max-h-dvh w-screen overflow-hidden bg-surface">
      <div data-tour="nav">
        <TitleBar
          activeNav={titleBarNav}
          subtitle={subtitle}
          onNavClick={onNavClick}
          leading={
            showServerRail ? (
              <button
                type="button"
                className="md:hidden h-8 w-8 rounded-lg flex items-center justify-center text-on-surface-variant hover:bg-surface-container hover:text-on-surface"
                aria-label="Sunucular"
                onClick={() => setServersOpen(true)}
              >
                <span className="material-symbols-outlined text-[20px]">menu</span>
              </button>
            ) : undefined
          }
          trailing={
            <div className="flex items-center gap-1" data-tour="notifications">
              <button
                type="button"
                title="Ara (Ctrl+K)"
                data-tour="search"
                onClick={() => openQuickSearch()}
                className="h-8 w-8 rounded-lg flex items-center justify-center text-on-surface-variant hover:bg-surface-container hover:text-on-surface"
                aria-label="Ara"
              >
                <span className="material-symbols-outlined text-[20px]">search</span>
              </button>
              <NotificationBell />
            </div>
          }
        />
      </div>
      <div className="flex flex-1 min-h-0">
        {showServerRail && (
          <div data-tour="servers" className="hidden md:flex h-full relative z-0">
            <ServerRail {...serverRailProps} className="h-full" />
          </div>
        )}
        {/* Mobil: sunucu rayı ana alanı daraltır (push); diğer menüler overlay kalır */}
        {showServerRail && serversOpen && (
          <div className="md:hidden flex h-full shrink-0 relative z-10 border-r border-surface-container-high">
            <ServerRail {...serverRailProps} className="h-full" />
          </div>
        )}
        <div className="flex flex-1 min-w-0 min-h-0 overflow-visible" data-tour="chat">
          {children}
        </div>
      </div>

      {showServerRail && serversOpen && (
        <button
          type="button"
          className="md:hidden fixed inset-0 z-5 bg-transparent"
          aria-label="Sunucu menüsünü kapat"
          onClick={() => setServersOpen(false)}
        />
      )}

      <AppTour />
      <Modal
        open={createOpen}
        title="Sunucu oluştur"
        onClose={() => setCreateOpen(false)}
        footer={
          <>
            <button
              type="button"
              className="px-space-md py-space-sm rounded-lg text-on-surface-variant hover:bg-surface-container transition-colors"
              onClick={() => {
                setCreateOpen(false);
                setInviteOpen(true);
              }}
            >
              Davet ile katıl
            </button>
            <button
              type="button"
              disabled={busy}
              className="px-space-md py-space-sm rounded-lg bg-primary-container text-on-primary-container hover:bg-primary transition-colors disabled:opacity-50"
              onClick={() => void createServer()}
            >
              Oluştur
            </button>
          </>
        }
      >
        <label className="flex flex-col gap-space-xs mb-space-md">
          <span className="font-label-sm text-label-sm text-on-surface-variant">Sunucu adı</span>
          <input
            value={serverName}
            onChange={(e) => setServerName(e.target.value)}
            className="h-10 px-space-sm rounded-lg bg-surface-container-highest text-on-surface outline-none focus:ring-1 focus:ring-primary-container"
            placeholder="Dracula Alemi"
          />
        </label>
        <label className="flex items-center gap-space-sm text-on-surface font-body-sm">
          <input
            type="checkbox"
            checked={discoverable}
            onChange={(e) => setDiscoverable(e.target.checked)}
          />
          Keşfette göster
        </label>
        <label className="mt-space-sm block font-body-sm text-on-surface-variant cursor-pointer hover:text-on-surface">
          Ya da bir yedek/şablon dosyasından kur (.json)
          <input
            type="file"
            accept="application/json,.json"
            hidden
            disabled={busy}
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) void createServerFromFile(f);
            }}
          />
        </label>
        {discoverable && (
          <label className="mt-space-sm flex flex-col gap-space-xs">
            <span className="font-label-sm text-on-surface-variant">Keşfet kategorisi</span>
            <SearchableSelect
              value={discoverCategory}
              onChange={(v) =>
                setDiscoverCategory(
                  v as 'gaming' | 'music' | 'entertainment' | 'tech' | 'education',
                )
              }
              fullWidth
              aria-label="Keşfet kategorisi"
              options={[
                { value: 'gaming', label: 'Oyun' },
                { value: 'music', label: 'Müzik' },
                { value: 'entertainment', label: 'Eğlence' },
                { value: 'tech', label: 'Bilim ve Teknoloji' },
                { value: 'education', label: 'Eğitim' },
              ]}
            />
          </label>
        )}
        {error && <p className="mt-space-sm text-error font-body-sm">{error}</p>}
      </Modal>

      <Modal
        open={inviteOpen}
        title="Davet ile katıl"
        onClose={() => setInviteOpen(false)}
        footer={
          <button
            type="button"
            disabled={busy || !inviteCode.trim()}
            className="px-space-md py-space-sm rounded-lg bg-primary-container text-on-primary-container disabled:opacity-50"
            onClick={() => void joinInvite()}
          >
            Katıl
          </button>
        }
      >
        <input
          value={inviteCode}
          onChange={(e) => setInviteCode(e.target.value)}
          className="w-full h-10 px-space-sm rounded-lg bg-surface-container-highest text-on-surface outline-none"
          placeholder="Davet kodu veya link"
        />
        {error && <p className="mt-space-sm text-error font-body-sm">{error}</p>}
      </Modal>

      <Modal open={exploreOpen} title="Sunucu keşfet" onClose={() => setExploreOpen(false)}>
        <input
          value={discoverQuery}
          onChange={(e) => setDiscoverQuery(e.target.value)}
          className="w-full h-10 px-space-sm mb-space-sm rounded-lg bg-surface-container-highest text-on-surface outline-none"
          placeholder="Sunucu ara…"
          autoFocus
        />
        <div className="flex flex-col gap-space-sm max-h-80 overflow-y-auto">
          {discover.length === 0 && (
            <p className="text-on-surface-variant font-body-sm">
              {discoverQuery.trim()
                ? 'Eşleşen sunucu yok.'
                : 'Keşfedilebilir sunucu yok.'}
            </p>
          )}
          {discover.map((g) => (
            <button
              key={g.id}
              type="button"
              className="flex items-center justify-between gap-space-sm px-space-sm py-space-sm rounded-lg hover:bg-surface-container text-left transition-colors"
              onClick={() => {
                void (async () => {
                  try {
                    setBusy(true);
                    setError(null);
                    const joined = await client.joinDiscoverableGuild(g.id);
                    setGuildsOverride((prev) => {
                      const base = prev ?? guilds;
                      if (base.some((x) => x.id === joined.id)) return base;
                      return [...base, joined];
                    });
                    invalidateGuildNavCache(joined.id);
                    onGuildsChanged?.();
                    setExploreOpen(false);
                    await openGuild(joined.id);
                  } catch (e) {
                    setError(e instanceof Error ? e.message : 'Katılınamadı');
                  } finally {
                    setBusy(false);
                  }
                })();
              }}
            >
              <span className="flex items-center gap-space-sm min-w-0">
                {g.discoverPinned && (
                  <span
                    className="shrink-0 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-primary-container/25 text-primary-container font-label-sm text-[10px] uppercase"
                    title="Öne çıkarılmış"
                  >
                    <span className="material-symbols-outlined text-[12px]">push_pin</span>
                    Pin
                  </span>
                )}
                <span className="font-body-md text-on-surface truncate">{g.name}</span>
                {typeof g.memberCount === 'number' && (
                  <span className="font-label-sm text-outline shrink-0">{g.memberCount}</span>
                )}
              </span>
              <span className="material-symbols-outlined text-outline text-[18px] shrink-0">
                chevron_right
              </span>
            </button>
          ))}
        </div>
        <button
          type="button"
          className="mt-space-md w-full h-10 rounded-lg bg-surface-container-high text-on-surface"
          onClick={() => {
            setExploreOpen(false);
            setInviteOpen(true);
          }}
        >
          Davet kodu ile katıl
        </button>
      </Modal>

      <Modal
        open={Boolean(createdInviteUrl)}
        title="Davet linki"
        onClose={() => setCreatedInviteUrl(null)}
        footer={
          <button
            type="button"
            className="px-space-md py-space-sm rounded-lg bg-primary-container text-on-primary-container"
            onClick={() => {
              if (createdInviteUrl) {
                void navigator.clipboard.writeText(createdInviteUrl).catch(() => undefined);
              }
              setCreatedInviteUrl(null);
            }}
          >
            Kopyala ve kapat
          </button>
        }
      >
        <p className="font-body-sm text-on-surface-variant mb-space-sm">
          Link panoya kopyalandı (destekleniyorsa). Paylaşmak için:
        </p>
        <input
          aria-label="Davet linki"
          readOnly
          value={createdInviteUrl ?? ''}
          className="w-full h-10 px-space-sm rounded-lg bg-surface-container-highest text-on-surface outline-none"
          onFocus={(e) => e.currentTarget.select()}
        />
      </Modal>

      <Modal
        open={Boolean(leaveTarget)}
        title="Sunucudan ayrıl"
        onClose={() => {
          if (!busy) {
            setLeaveTarget(null);
            setError(null);
          }
        }}
        footer={
          <>
            <button
              type="button"
              disabled={busy}
              className="px-space-md py-space-sm rounded-lg text-on-surface-variant hover:bg-surface-container transition-colors disabled:opacity-50"
              onClick={() => {
                setLeaveTarget(null);
                setError(null);
              }}
            >
              Vazgeç
            </button>
            <button
              type="button"
              disabled={busy}
              className="px-space-md py-space-sm rounded-lg bg-error text-on-error hover:opacity-90 transition-opacity disabled:opacity-50"
              onClick={() => void leaveGuild()}
            >
              Ayrıl
            </button>
          </>
        }
      >
        <p className="font-body-md text-on-surface">
          <strong>{leaveTarget?.name}</strong> sunucusundan ayrılmak istediğine emin misin?
        </p>
        <p className="mt-space-sm font-body-sm text-on-surface-variant">
          Yeniden katılmak için davet gerekir.
        </p>
        {error && <p className="mt-space-sm text-error font-body-sm">{error}</p>}
      </Modal>
    </div>
  );
}
