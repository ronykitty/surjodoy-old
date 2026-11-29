import { useEffect, useState } from 'react';
import { AdminConsole } from './components/AdminConsole';
import { InvestorPortal } from './components/InvestorPortal';
import { MemberPortal } from './components/MemberPortal';
import { PublicPortal } from './components/PublicPortal';
import { AuthUser } from './types';

type RouteView = 'public' | 'admin' | 'investor' | 'member';

const AUTH_TOKEN_KEY = 'surjodoy_auth_token';
const AUTH_USER_KEY = 'surjodoy_auth_user';

function readStoredToken(): string | null {
  try {
    return window.localStorage.getItem(AUTH_TOKEN_KEY) || null;
  } catch {
    return null;
  }
}

function readStoredUser(): AuthUser | null {
  try {
    const raw = window.localStorage.getItem(AUTH_USER_KEY);
    return raw ? (JSON.parse(raw) as AuthUser) : null;
  } catch {
    return null;
  }
}

function writeStoredAuth(token: string | null, user: AuthUser | null) {
  try {
    if (token && user) {
      window.localStorage.setItem(AUTH_TOKEN_KEY, token);
      window.localStorage.setItem(AUTH_USER_KEY, JSON.stringify(user));
    } else {
      window.localStorage.removeItem(AUTH_TOKEN_KEY);
      window.localStorage.removeItem(AUTH_USER_KEY);
    }
  } catch {
    // Ignore storage quota / private-mode restrictions
  }
}

function resolveInitialRoute(): { view: RouteView; trackQuery: string } {
  const pathname = window.location.pathname.toLowerCase();
  const params = new URLSearchParams(window.location.search);
  const trackParam = params.get('track') || '';

  if (pathname.startsWith('/admin')) {
    return { view: 'admin', trackQuery: '' };
  }
  if (pathname.startsWith('/investor')) {
    return { view: 'investor', trackQuery: '' };
  }
  if (pathname.startsWith('/member')) {
    return { view: 'member', trackQuery: '' };
  }
  if (pathname.startsWith('/track/')) {
    const seg = decodeURIComponent(pathname.replace('/track/', '')).trim();
    return { view: 'public', trackQuery: seg };
  }
  return { view: 'public', trackQuery: trackParam };
}

export default function App() {
  const initial = resolveInitialRoute();
  const [view, setView] = useState<RouteView>(initial.view);
  const [trackQuery, setTrackQuery] = useState<string>(initial.trackQuery);
  const [authToken, setAuthToken] = useState<string | null>(() => readStoredToken());
  const [authUser, setAuthUser] = useState<AuthUser | null>(() => readStoredUser());

  useEffect(() => {
    const handlePop = () => {
      const next = resolveInitialRoute();
      setView(next.view);
      setTrackQuery(next.trackQuery);
    };
    window.addEventListener('popstate', handlePop);
    return () => window.removeEventListener('popstate', handlePop);
  }, []);

  // Re-validate persisted session on mount / reload without logging out on transient errors
  useEffect(() => {
    if (!authToken) return;
    let cancelled = false;
    fetch('/api/auth/me', {
      headers: { Authorization: `Bearer ${authToken}` },
      cache: 'no-store',
    })
      .then(async (res) => {
        if (cancelled) return;
        if (res.status === 401 || res.status === 403 || res.status === 404) {
          setAuthToken(null);
          setAuthUser(null);
          writeStoredAuth(null, null);
          return;
        }
        if (res.ok) {
          const freshUser = (await res.json()) as AuthUser;
          setAuthUser(freshUser);
          writeStoredAuth(authToken, freshUser);
        }
      })
      .catch(() => {
        // Keep cached session on temporary network/offline reload
      });
    return () => {
      cancelled = true;
    };
  }, [authToken]);

  const navigateTo = (nextView: RouteView, path: string) => {
    if (window.location.pathname !== path) {
      window.history.pushState({}, '', path);
    }
    setView(nextView);
  };

  const handleAuthSuccess = (token: string, user: AuthUser) => {
    setAuthToken(token);
    setAuthUser(user);
    writeStoredAuth(token, user);
  };

  const handleUserUpdated = (patch: Partial<AuthUser>) => {
    setAuthUser((prev) => {
      if (!prev) return prev;
      const next = { ...prev, ...patch };
      writeStoredAuth(authToken, next);
      return next;
    });
  };

  const handleLogout = () => {
    setAuthToken(null);
    setAuthUser(null);
    writeStoredAuth(null, null);
    navigateTo('public', '/');
  };

  if (view === 'admin') {
    return (
      <AdminConsole
        authUser={authUser}
        authToken={authToken}
        onAuthSuccess={handleAuthSuccess}
        onUserUpdated={handleUserUpdated}
        onLogout={handleLogout}
        onBackHome={() => navigateTo('public', '/')}
        onOpenInvestorPortal={() => navigateTo('investor', '/investor')}
      />
    );
  }

  if (view === 'investor' && authToken && authUser) {
    return (
      <InvestorPortal
        authToken={authToken}
        authUser={authUser}
        onLogout={handleLogout}
        onBackHome={() => navigateTo('public', '/')}
      />
    );
  }

  if (view === 'member' && authToken && authUser) {
    return (
      <MemberPortal
        authToken={authToken}
        authUser={authUser}
        onLogout={handleLogout}
        onBackHome={() => navigateTo('public', '/')}
        onUserUpdated={handleUserUpdated}
      />
    );
  }

  return (
    <PublicPortal
      authUser={authUser}
      authToken={authToken}
      initialTrackQuery={trackQuery}
      onAuthSuccess={handleAuthSuccess}
      onLogout={handleLogout}
      onNavigateAdmin={() => navigateTo('admin', '/admin')}
      onNavigateInvestor={() => navigateTo('investor', '/investor')}
      onNavigateMember={() => navigateTo('member', '/member')}
    />
  );
}
