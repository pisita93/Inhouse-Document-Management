import type { ReactElement } from 'react';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AuthContext } from '../auth/AuthProvider.js';
import type { UserDTO } from '../types.js';

const TEST_USER: UserDTO = {
  id: '00000000-0000-4000-8000-000000000001',
  username: 'pisit',
  role: 'admin',
  disabled: false,
  createdAt: '2026-01-01T00:00:00.000Z',
};

/** Renders a component as a signed-in person sees it, without asking the server who they are. */
export function renderSignedIn(ui: ReactElement, opts: { route?: string; user?: UserDTO } = {}) {
  const auth = {
    user: opts.user ?? TEST_USER,
    isLoading: false,
    signIn: async () => {},
    signOut: async () => {},
  };
  return render(
    <MemoryRouter initialEntries={[opts.route ?? '/']}>
      <AuthContext.Provider value={auth}>{ui}</AuthContext.Provider>
    </MemoryRouter>,
  );
}
