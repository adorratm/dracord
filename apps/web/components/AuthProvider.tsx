'use client';

import type { AuthTokens, PublicUser } from '@dracord/types';
import { SocketEvents } from '@dracord/sdk';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { DracordClient, isNetworkFailure } from '@dracord/sdk';
import { getDracordClient } from '@/lib/client';
import { browserE2eeManager } from '@dracord/ui';
import { useHydrated } from '@/hooks/useHydrated';
import {
  clearSession,
  getAccessToken,
  getRefreshToken,
  getStoredUser,
  persistSession,
} from '@/lib/storage';

interface AuthContextValue {
  user: PublicUser | null;
  client: DracordClient;
  ready: boolean;
  loginDev: (username?: string) => Promise<void>;
  logout: () => void;
  setUser: (user: PublicUser | null) => void;
  refreshUser: () => Promise<PublicUser | null>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

/** Access JWT ~7g; proaktif yenileme aralığı */
const PROACTIVE_REFRESH_MS = 6 * 60 * 60 * 1000;

export function AuthProvider({ children }: { children: ReactNode }) {
  const client = useMemo(() => getDracordClient(), []);
  const [user, setUser] = useState<PublicUser | null>(null);
  const [ready, setReady] = useState(false);

  const logout = useCallback(() => {
    void client.logoutServer();
    client.setToken(null);
    client.socket?.disconnect();
    clearSession();
    setUser(null);
  }, [client]);

  // E2 — oturum başka cihazdan kapatıldı → yerelde de çıkış
  useEffect(() => {
    return client.onSessionRevoked(() => {
      client.setToken(null);
      client.socket?.disconnect();
      clearSession();
      setUser(null);
    });
  }, [client]);

  const applyTokens = useCallback(
    (accessToken: string, refreshToken?: string, nextUser?: PublicUser | null) => {
      client.setToken(accessToken);
      client.connectSocket();
      if (refreshToken && nextUser) {
        persistSession(accessToken, refreshToken, nextUser);
      } else if (refreshToken) {
        const existing = getStoredUser();
        if (existing) persistSession(accessToken, refreshToken, existing);
      }
    },
    [client],
  );

  useEffect(() => {
    client.configureAuth({
      getRefreshToken,
      onTokensUpdated: (tokens: AuthTokens) => {
        const existing = getStoredUser();
        if (existing) {
          persistSession(tokens.accessToken, tokens.refreshToken, existing);
        } else {
          localStorage.setItem('dracord_access_token', tokens.accessToken);
          localStorage.setItem('dracord_refresh_token', tokens.refreshToken);
        }
        client.setToken(tokens.accessToken);
      },
    });
  }, [client]);

  const refreshUser = useCallback(async () => {
    try {
      const me = await client.getMe();
      setUser((prev) => {
        if (
          client.socket?.connected &&
          me.status === 'OFFLINE' &&
          prev &&
          (prev.status === 'ONLINE' || prev.status === 'IDLE' || prev.status === 'DND')
        ) {
          return { ...me, status: prev.status, customStatus: prev.customStatus ?? me.customStatus };
        }
        if (client.socket?.connected && me.status === 'OFFLINE') {
          return { ...me, status: 'ONLINE' };
        }
        return me;
      });
      const access = getAccessToken();
      const refresh = getRefreshToken();
      if (access && refresh) {
        const next =
          client.socket?.connected && me.status === 'OFFLINE'
            ? { ...me, status: 'ONLINE' as const }
            : me;
        persistSession(access, refresh, next);
      }
      return me;
    } catch {
      return null;
    }
  }, [client]);

  const hydrate = useCallback(async () => {
    const access = getAccessToken();
    const refresh = getRefreshToken();
    const storedUser = getStoredUser();

    if (!access && !refresh) {
      setUser(null);
      setReady(true);
      return;
    }

    if (access) {
      applyTokens(access);
      if (storedUser) setUser(storedUser);
    }

    try {
      if (access) {
        const me = await client.getMe();
        const live =
          client.socket?.connected && me.status === 'OFFLINE'
            ? { ...me, status: 'ONLINE' as const }
            : me;
        setUser(live);
        if (refresh) persistSession(access, refresh, live);
        setReady(true);
        return;
      }
    } catch (err) {
      // Bağlantı sorunu oturumu silmez
      if (isNetworkFailure(err)) {
        setReady(true);
        return;
      }
      // try refresh below
    }

    if (refresh) {
      try {
        const tokens = await client.refresh(refresh);
        applyTokens(tokens.accessToken, tokens.refreshToken, storedUser ?? undefined);
        const me = await client.getMe();
        setUser(me);
        persistSession(tokens.accessToken, tokens.refreshToken, me);
        setReady(true);
        return;
      } catch (err) {
        if (!isNetworkFailure(err)) logout();
        setReady(true);
        return;
      }
    }

    logout();
    setReady(true);
  }, [applyTokens, client, logout]);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  // E3 — bu cihazın şifreleme anahtarını kaydet (karşı taraf E2EE açabilsin)
  useEffect(() => {
    if (!ready || !user?.id) return;
    const t = window.setTimeout(() => {
      void browserE2eeManager(client, user.id, 'web')
        .ensureIdentity()
        .catch(() => undefined);
    }, 4000);
    return () => window.clearTimeout(t);
  }, [ready, user?.id, client]);

  // Proaktif token yenileme
  useEffect(() => {
    if (!ready || !user) return;
    const tick = () => {
      const refresh = getRefreshToken();
      if (!refresh) return;
      void client.refresh(refresh).then((tokens) => {
        applyTokens(tokens.accessToken, tokens.refreshToken);
        const existing = getStoredUser();
        if (existing) persistSession(tokens.accessToken, tokens.refreshToken, existing);
      }).catch(() => undefined);
    };
    const id = window.setInterval(tick, PROACTIVE_REFRESH_MS);
    return () => window.clearInterval(id);
  }, [ready, user, client, applyTokens]);

  // Presence socket güncellemesi
  useEffect(() => {
    if (!ready || !user?.id) return;
    const userId = user.id;
    const sock = client.connectSocket();
    const onPresence = (payload: {
      userId: string;
      status: PublicUser['status'];
      customStatus?: string | null;
      activity?: PublicUser['activity'];
      activities?: PublicUser['activities'];
    }) => {
      if (payload.userId !== userId) return;
      // Bu sekme açıkken kendini çevrimdışı gösterme (sayfa geçişi / reconnect race)
      if (payload.status === 'OFFLINE') return;
      setUser((prev) =>
        prev
          ? {
              ...prev,
              status: payload.status,
              customStatus:
                payload.customStatus !== undefined
                  ? payload.customStatus
                  : prev.customStatus,
              activity:
                payload.activity !== undefined ? payload.activity : prev.activity,
              activities:
                payload.activities !== undefined
                  ? payload.activities
                  : prev.activities,
            }
          : prev,
      );
    };
    const onUserUpdate = (payload: {
      userId: string;
      displayName?: string;
      username?: string;
      avatarUrl?: string | null;
      bannerUrl?: string | null;
      bannerColor?: string | null;
      accentColor?: string | null;
      bio?: string | null;
      avatarDecoration?: PublicUser['avatarDecoration'];
      profileEffect?: PublicUser['profileEffect'];
    }) => {
      if (payload.userId !== userId) return;
      setUser((prev) =>
        prev
          ? {
              ...prev,
              displayName: payload.displayName ?? prev.displayName,
              username: payload.username ?? prev.username,
              avatarUrl:
                payload.avatarUrl !== undefined ? payload.avatarUrl : prev.avatarUrl,
              bannerUrl:
                payload.bannerUrl !== undefined ? payload.bannerUrl : prev.bannerUrl,
              bannerColor:
                payload.bannerColor !== undefined
                  ? payload.bannerColor
                  : prev.bannerColor,
              accentColor:
                payload.accentColor !== undefined
                  ? payload.accentColor
                  : prev.accentColor,
              bio: payload.bio !== undefined ? payload.bio : prev.bio,
              avatarDecoration: payload.avatarDecoration !== undefined ? payload.avatarDecoration : prev.avatarDecoration,
              profileEffect: payload.profileEffect !== undefined ? payload.profileEffect : prev.profileEffect,
            }
          : prev,
      );
    };
    const onConnect = () => {
      setUser((prev) => {
        if (!prev) return prev;
        if (prev.status === 'IDLE' || prev.status === 'DND') return prev;
        return { ...prev, status: 'ONLINE' };
      });
    };
    sock.on(SocketEvents.PRESENCE_UPDATE, onPresence);
    sock.on(SocketEvents.USER_UPDATE, onUserUpdate);
    sock.on('connect', onConnect);
    if (sock.connected) onConnect();
    return () => {
      sock.off(SocketEvents.PRESENCE_UPDATE, onPresence);
      sock.off(SocketEvents.USER_UPDATE, onUserUpdate);
      sock.off('connect', onConnect);
    };
  }, [ready, user?.id, client]);

  const loginDev = useCallback(
    async (username?: string) => {
      const result = await client.loginDev(username);
      if ('requires2fa' in result && result.requires2fa) {
        throw new Error('2FA_REQUIRED:' + result.challengeToken);
      }
      if (!('accessToken' in result)) {
        throw new Error('Giriş başarısız');
      }
      persistSession(result.accessToken, result.refreshToken, result.user);
      applyTokens(result.accessToken, result.refreshToken, result.user);
      setUser(result.user);
    },
    [applyTokens, client],
  );

  const value = useMemo(
    () => ({ user, client, ready, loginDev, logout, setUser, refreshUser }),
    [user, client, ready, loginDev, logout, refreshUser],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth AuthProvider içinde kullanılmalıdır');
  }
  const hydrated = useHydrated();
  // Bağlanma çiziminde sunucunun gördüğü (oturumsuz) hâli ver
  return useMemo(() => (hydrated ? ctx : { ...ctx, user: null, ready: false }), [hydrated, ctx]);
}
