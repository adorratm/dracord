import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AppState } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import * as WebBrowser from 'expo-web-browser';
import * as Linking from 'expo-linking';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { DracordClient, isNetworkFailure } from '@dracord/sdk';
import type { AuthTokens, PresenceStatus, PublicUser } from '@dracord/types';
import { SocketEvents } from '@dracord/types';
import { API_URL } from './config';
import { syncStickersWithCloud } from './sticker-sync';
import { mobileE2eeManager } from './e2ee';

/** Socket açıkken API’nin stale OFFLINE’ını ONLINE say (web AuthProvider parity) */
function liveSelfStatus(me: PublicUser, socketConnected: boolean): PublicUser {
  if (socketConnected && me.status === 'OFFLINE') {
    return { ...me, status: 'ONLINE' };
  }
  return me;
}

WebBrowser.maybeCompleteAuthSession();

const ACCESS_KEY = 'dracord.mobile.access';
const REFRESH_KEY = 'dracord.mobile.refresh';
const VOICE_CLIENT_KEY = 'dracord.voiceClientId';
const OAUTH_REDIRECT = 'dracord://oauth';
/** Açılışta sunucuya ulaşılamazsa oturumu bu aralıkla yeniden dene */
const RESTORE_RETRY_MS = 5000;
/** Yavaş ağda bu süreden uzun boş ekran gösterme */
const RESTORE_SLOW_MS = 6000;

type AuthCtx = {
  client: DracordClient;
  user: PublicUser | null;
  ready: boolean;
  /** Kayıtlı oturum var ama sunucuya henüz ulaşılamadı */
  restoring: boolean;
  loginGoogle: () => Promise<void>;
  /** E6 — passkey (tarayıcıda doğrula, uygulamaya dön) */
  loginPasskey: () => Promise<void>;
  loginApple: () => Promise<void>;
  /** Demo / mağaza inceleme hesabı — e-posta + şifre */
  loginPassword: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  setSession: (tokens: AuthTokens, user: PublicUser) => Promise<void>;
  refreshUser: () => Promise<PublicUser | null>;
  /** WebView oyun gömme için */
  getSessionTokens: () => Promise<AuthTokens | null>;
};

const Ctx = createContext<AuthCtx | null>(null);

function parseOAuthUrl(url: string): AuthTokens | null {
  try {
    const parsed = new URL(url.replace(/^dracord:\/\//, 'https://oauth.local/'));
    const accessToken =
      parsed.searchParams.get('accessToken') ??
      new URLSearchParams(parsed.hash.replace(/^#/, '')).get('accessToken');
    const refreshToken =
      parsed.searchParams.get('refreshToken') ??
      new URLSearchParams(parsed.hash.replace(/^#/, '')).get('refreshToken');
    if (!accessToken || !refreshToken) return null;
    return { accessToken, refreshToken };
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const client = useMemo(() => new DracordClient(API_URL), []);
  const [user, setUser] = useState<PublicUser | null>(null);
  const [ready, setReady] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const refreshMem = useRef<string | null>(null);
  const manualLogin = useRef(false);

  const setSession = useCallback(
    async (tokens: AuthTokens, nextUser: PublicUser) => {
      manualLogin.current = true;
      refreshMem.current = tokens.refreshToken;
      await SecureStore.setItemAsync(ACCESS_KEY, tokens.accessToken);
      await SecureStore.setItemAsync(REFRESH_KEY, tokens.refreshToken);
      client.setToken(tokens.accessToken);
      setUser(nextUser);
      client.connectSocket();
    },
    [client],
  );

  const applyOAuthTokens = useCallback(
    async (tokens: AuthTokens) => {
      manualLogin.current = true;
      client.setToken(tokens.accessToken);
      const me = await client.getMe();
      await setSession(tokens, me);
    },
    [client, setSession],
  );

  useEffect(() => {
    client.configureAuth({
      getRefreshToken: () => refreshMem.current,
      onTokensUpdated: (tokens) => {
        refreshMem.current = tokens.refreshToken;
        void SecureStore.setItemAsync(ACCESS_KEY, tokens.accessToken);
        void SecureStore.setItemAsync(REFRESH_KEY, tokens.refreshToken);
        client.setToken(tokens.accessToken);
      },
    });
    let disposed = false;
    void (async () => {
      try {
        let voiceId = await AsyncStorage.getItem(VOICE_CLIENT_KEY);
        if (!voiceId) {
          voiceId =
            typeof crypto !== 'undefined' && 'randomUUID' in crypto
              ? crypto.randomUUID()
              : `vc-m-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
          await AsyncStorage.setItem(VOICE_CLIENT_KEY, voiceId);
        }
        client.setVoiceClient(voiceId, 'mobile');
      } catch {
        client.setVoiceClient(`vc-m-${Date.now()}`, 'mobile');
      }
      const access = await SecureStore.getItemAsync(ACCESS_KEY);
      const refresh = await SecureStore.getItemAsync(REFRESH_KEY);
      refreshMem.current = refresh;
      if (!access) {
        setReady(true);
        return;
      }
      client.setToken(access);
      const showWaiting = () => {
        if (disposed) return;
        setRestoring(true);
        setReady(true);
      };
      const slow = setTimeout(showWaiting, RESTORE_SLOW_MS);
      // Kişi beklerken elle giriş yaptıysa eski oturumla uğraşma
      const superseded = () => disposed || manualLogin.current;
      while (!superseded()) {
        try {
          const me = await client.getMe();
          if (superseded()) break;
          const sock = client.connectSocket();
          setUser(liveSelfStatus(me, Boolean(sock.connected)));
          break;
        } catch (err) {
          if (superseded()) break;
          // Bağlantı sorunu oturumu silmez; yalnız sunucu reddederse çıkış yap
          if (isNetworkFailure(err)) {
            showWaiting();
            await new Promise((r) => setTimeout(r, RESTORE_RETRY_MS));
            continue;
          }
          await SecureStore.deleteItemAsync(ACCESS_KEY);
          await SecureStore.deleteItemAsync(REFRESH_KEY);
          refreshMem.current = null;
          client.setToken(null);
          break;
        }
      }
      clearTimeout(slow);
      if (!disposed) {
        setRestoring(false);
        setReady(true);
      }
    })();
    return () => {
      disposed = true;
    };
  }, [client]);

  // Arka plandan dönünce / ağ değişince geri çekilmeyi beklemeden yeniden bağlan
  useEffect(() => {
    if (!ready || !user?.id) return;
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'active') client.checkSocketLiveness();
    });
    return () => sub.remove();
  }, [ready, user?.id, client]);

  // E3 — bu cihazın şifreleme anahtarını kaydet (karşı taraf E2EE açabilsin)
  useEffect(() => {
    if (!ready || !user?.id) return;
    const uid = user.id;
    const t = setTimeout(() => {
      void mobileE2eeManager(client, uid)?.ensureIdentity().catch(() => undefined);
    }, 4000);
    return () => clearTimeout(t);
  }, [ready, user?.id, client]);

  // Presence — bağlanınca ONLINE; kendi OFFLINE event’ini yok say (reconnect race)
  useEffect(() => {
    if (!ready || !user?.id) return;
    const userId = user.id;
    const sock = client.connectSocket();
    const onPresence = (payload: {
      userId: string;
      status: PresenceStatus;
      customStatus?: string | null;
      activity?: PublicUser['activity'];
    }) => {
      if (payload.userId !== userId) return;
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
    sock.on('connect', onConnect);
    if (sock.connected) onConnect();
    return () => {
      sock.off(SocketEvents.PRESENCE_UPDATE, onPresence);
      sock.off('connect', onConnect);
    };
  }, [ready, user?.id, client]);

  useEffect(() => {
    const onUrl = ({ url }: { url: string }) => {
      if (!url.includes('oauth')) return;
      const tokens = parseOAuthUrl(url);
      if (tokens) void applyOAuthTokens(tokens);
    };
    const sub = Linking.addEventListener('url', onUrl);
    void Linking.getInitialURL().then((url) => {
      if (url) onUrl({ url });
    });
    return () => sub.remove();
  }, [applyOAuthTokens]);

  const loginGoogle = useCallback(async () => {
    const authUrl = client.getGoogleLoginUrl('mobile');
    const result = await WebBrowser.openAuthSessionAsync(authUrl, OAUTH_REDIRECT);
    if (result.type !== 'success' || !result.url) {
      if (result.type === 'cancel' || result.type === 'dismiss') return;
      throw new Error('Google girişi tamamlanamadı');
    }
    const tokens = parseOAuthUrl(result.url);
    if (!tokens) throw new Error('OAuth token alınamadı');
    await applyOAuthTokens(tokens);
  }, [client, applyOAuthTokens]);

  /** E6 — passkey in the system browser (WebAuthn needs dracord.com.tr), back via dracord://oauth */
  const loginPasskey = useCallback(async () => {
    const result = await WebBrowser.openAuthSessionAsync(
      'https://dracord.com.tr/auth/passkey-handoff?target=mobile',
      OAUTH_REDIRECT,
    );
    if (result.type !== 'success' || !result.url) {
      if (result.type === 'cancel' || result.type === 'dismiss') return;
      throw new Error('Passkey girişi tamamlanamadı');
    }
    const tokens = parseOAuthUrl(result.url);
    if (!tokens) throw new Error('Passkey girişi tamamlanamadı');
    await applyOAuthTokens(tokens);
  }, [applyOAuthTokens]);

  const loginApple = useCallback(async () => {
    const AppleAuthentication = await import('expo-apple-authentication');
    const available = await AppleAuthentication.isAvailableAsync();
    if (!available) throw new Error('Apple girişi bu cihazda yok');
    const cred = await AppleAuthentication.signInAsync({
      requestedScopes: [
        AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
        AppleAuthentication.AppleAuthenticationScope.EMAIL,
      ],
    });
    if (!cred.identityToken) throw new Error('Apple identityToken yok');
    const displayName = [cred.fullName?.givenName, cred.fullName?.familyName]
      .filter(Boolean)
      .join(' ');
    const result = await client.loginWithApple({
      idToken: cred.identityToken,
      email: cred.email ?? undefined,
      displayName: displayName || undefined,
    });
    if (result.requires2fa) {
      throw new Error('2FA gerekli — web üzerinden doğrula');
    }
    await setSession(
      { accessToken: result.accessToken, refreshToken: result.refreshToken },
      result.user,
    );
  }, [client, setSession]);

  const loginPassword = useCallback(
    async (email: string, password: string) => {
      const result = await client.loginWithPassword(email.trim(), password);
      if (result.requires2fa) {
        throw new Error('2FA gerekli — web üzerinden doğrula');
      }
      await setSession(
        { accessToken: result.accessToken, refreshToken: result.refreshToken },
        result.user,
      );
    },
    [client, setSession],
  );

  const refreshUser = useCallback(async () => {
    try {
      const me = await client.getMe();
      setUser((prev) => {
        const connected = Boolean(client.socket?.connected);
        if (
          connected &&
          me.status === 'OFFLINE' &&
          prev &&
          (prev.status === 'ONLINE' || prev.status === 'IDLE' || prev.status === 'DND')
        ) {
          return {
            ...me,
            status: prev.status,
            customStatus: prev.customStatus ?? me.customStatus,
          };
        }
        return liveSelfStatus(me, connected);
      });
      return me;
    } catch {
      return null;
    }
  }, [client]);

  const logout = useCallback(async () => {
    void client.logoutServer();
    await SecureStore.deleteItemAsync(ACCESS_KEY);
    await SecureStore.deleteItemAsync(REFRESH_KEY);
    refreshMem.current = null;
    client.setToken(null);
    client.socket?.disconnect();
    client.socket = null;
    setUser(null);
  }, [client]);

  // E2 — oturum başka cihazdan kapatıldı
  useEffect(() => {
    return client.onSessionRevoked(() => {
      void SecureStore.deleteItemAsync(ACCESS_KEY);
      void SecureStore.deleteItemAsync(REFRESH_KEY);
      refreshMem.current = null;
      client.setToken(null);
      client.socket?.disconnect();
      client.socket = null;
      setUser(null);
    });
  }, [client]);

  const getSessionTokens = useCallback(async (): Promise<AuthTokens | null> => {
    const accessToken = await SecureStore.getItemAsync(ACCESS_KEY);
    const refreshToken =
      refreshMem.current ?? (await SecureStore.getItemAsync(REFRESH_KEY));
    if (!accessToken || !refreshToken) return null;
    return { accessToken, refreshToken };
  }, []);

  useEffect(() => {
    if (!user) return;
    void syncStickersWithCloud(client);
  }, [client, user?.id]);

  const value = useMemo(
    () => ({
      client,
      user,
      ready,
      restoring,
      loginGoogle,
      loginPasskey,
      loginApple,
      loginPassword,
      logout,
      setSession,
      refreshUser,
      getSessionTokens,
    }),
    [
      client,
      user,
      ready,
      restoring,
      loginGoogle,
      loginPasskey,
      loginApple,
      loginPassword,
      logout,
      setSession,
      refreshUser,
      getSessionTokens,
    ],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const v = useContext(Ctx);
  if (!v) throw new Error('AuthProvider gerekli');
  return v;
}
