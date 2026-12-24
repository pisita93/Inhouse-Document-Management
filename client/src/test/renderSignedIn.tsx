import type { ReactElement, ReactNode } from 'react';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AuthContext, type AuthState } from '../auth/AuthProvider.js';
import type { UserDTO } from '../types.js';

export const TEST_ADMIN: UserDTO = {
  id: '00000000-0000-4000-8000-000000000001',
  username: 'pisit',
  role: 'admin',
  disabled: false,
  createdAt: '2026-01-01T00:00:00.000Z',
};
export const TEST_MEMBER: UserDTO = {
  ...TEST_ADMIN,
  id: '00000000-0000-4000-8000-000000000002',
  username: 'nok',
  role: 'member',
};

/** What useAuth gives while this person is signed in. */
export function authAs(user: UserDTO, overrides: Partial<AuthState> = {}): AuthState {
  return {
    user,
    isAdmin: user.role === 'admin',
    isLoading: false,
    signIn: async () => {},
    signOut: async () => {},
    refresh: async () => {},
    ...overrides,
  };
}

/** Its children see a signed-in person, an admin unless given, without asking the server. */
export function SignedIn({
  user = TEST_ADMIN,
  children,
}: {
  user?: UserDTO;
  children?: ReactNode;
}) {
  return <AuthContext.Provider value={authAs(user)}>{children}</AuthContext.Provider>;
}

/** Renders a component as a signed-in person sees it, without asking the server who they are. */
export function renderSignedIn(ui: ReactElement, opts: { route?: string; user?: UserDTO } = {}) {
  return render(
    <MemoryRouter initialEntries={[opts.route ?? '/']}>
      <SignedIn user={opts.user}>{ui}</SignedIn>
    </MemoryRouter>,
  );
}
