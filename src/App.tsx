import { useEffect, useState } from 'react';
import { AdminConsole } from './components/AdminConsole';
import { InvestorPortal } from './components/InvestorPortal';
import { MemberPortal } from './components/MemberPortal';
import { PublicPortal } from './components/PublicPortal';
import { AuthUser } from './types';

type RouteView = 'public' | 'admin' | 'investor' | 'member';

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
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);

  useEffect(() => {
    const handlePop = () => {
      const next = resolveInitialRoute();
      setView(next.view);
      setTrackQuery(next.trackQuery);
    };
    window.addEventListener('popstate', handlePop);
    return () => window.removeEventListener('popstate', handlePop);
  }, []);

  const navigateTo = (nextView: RouteView, path: string) => {
    if (window.location.pathname !== path) {
      window.history.pushState({}, '', path);
    }
    setView(nextView);
  };

  const handleAuthSuccess = (token: string, user: AuthUser) => {
    setAuthToken(token);
    setAuthUser(user);
  };

  const handleLogout = () => {
    setAuthToken(null);
    setAuthUser(null);
    navigateTo('public', '/');
  };

  if (view === 'admin') {
    return (
      <AdminConsole
        authUser={authUser}
        authToken={authToken}
        onAuthSuccess={handleAuthSuccess}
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
        onUserUpdated={(patch) => setAuthUser((prev) => (prev ? { ...prev, ...patch } : prev))}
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
