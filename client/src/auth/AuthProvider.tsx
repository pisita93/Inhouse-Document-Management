import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { ApiClientError, authApi } from '../api.js';
import { onUnauthenticated } from '../lib/authEvents.js';
import type { UserDTO } from '../types.js';

export interface AuthState {
  /** null when signed out, and while the server hasn't answered yet. */
  user: UserDTO | null;
  /** True until the server has said who is signed in. */
  isLoading: boolean;
  signIn(username: string, password: string): Promise<void>;
  signOut(): Promise<void>;
}

export const AuthContext = createContext<AuthState | null>(null);

export function useAuth(): AuthState {
  const auth = useContext(AuthContext);
  if (!auth) throw new Error('useAuth must be used inside AuthProvider');
  return auth;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  // undefined: not known yet.
  const [user, setUser] = useState<UserDTO | null | undefined>(undefined);
  const navigate = useNavigate();

  useEffect(() => onUnauthenticated(() => setUser(null)), []);

  useEffect(() => {
    let isCurrent = true;
    authApi.me().then(
      (res) => {
        if (isCurrent) setUser(res.user);
      },
      // Any failure shows the sign-in page: signing in there reports what is wrong.
      () => {
        if (isCurrent) setUser(null);
      },
    );
    return () => {
      isCurrent = false;
    };
  }, []);

  const value = useMemo<AuthState>(
    () => ({
      user: user ?? null,
      isLoading: user === undefined,
      async signIn(username, password) {
        const res = await authApi.signIn(username, password);
        setUser(res.user);
      },
      async signOut() {
        try {
          await authApi.signOut();
        } catch (err) {
          // An expired session is already signed out, which is what was asked for.
          if (!(err instanceof ApiClientError && err.code === 'UNAUTHENTICATED')) throw err;
        }
        setUser(null);
        navigate('/');
      },
    }),
    [user, navigate],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
