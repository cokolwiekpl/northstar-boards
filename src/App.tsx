import { useEffect, useState } from 'react';
import { api, limits, UNAUTHORIZED_EVENT } from './api.ts';
import { BoardView } from './BoardView.tsx';
import { Boards } from './Boards.tsx';
import { ConfirmHost } from './confirm.tsx';
import { Help } from './Help.tsx';
import { Login } from './Login.tsx';
import { Toasts } from './Toasts.tsx';
import { Today } from './Today.tsx';

type Auth = 'loading' | 'in' | 'out';

function useHash(): string {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const onChange = () => setHash(location.hash);
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return hash;
}

export function App() {
  const [auth, setAuth] = useState<Auth>('loading');
  const hash = useHash();

  useEffect(() => {
    api
      .get<{ authenticated: boolean; maxUploadMb: number }>('/session')
      .then((s) => {
        limits.maxUploadMb = s.maxUploadMb;
        setAuth(s.authenticated ? 'in' : 'out');
      })
      .catch(() => setAuth('out'));
    const onUnauthorized = () => setAuth('out');
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
  }, []);

  if (auth === 'loading') return null;
  if (auth === 'out') return <Login onSuccess={() => setAuth('in')} />;

  const logout = () => {
    void api.post('/logout').finally(() => setAuth('out'));
  };

  const logoutAll = () => {
    void api.post('/logout-all').finally(() => setAuth('out'));
  };

  // Routes: #/ (boards), #/today (today), #/b/<board>, #/b/<board>/c/<card>.
  const [, boardId, cardId] = /^#\/b\/([A-Za-z0-9_-]+)(?:\/c\/([A-Za-z0-9_-]+))?$/.exec(hash) ?? [];
  return (
    <>
      {boardId ? (
        <BoardView key={boardId} boardId={boardId} initialCardId={cardId} />
      ) : hash === '#/today' ? (
        <Today />
      ) : (
        <Boards onLogout={logout} onLogoutAll={logoutAll} />
      )}
      <Toasts />
      <Help />
      <ConfirmHost />
    </>
  );
}
