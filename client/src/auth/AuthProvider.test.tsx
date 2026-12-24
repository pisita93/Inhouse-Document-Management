import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { App } from '../App.js';
import { notifyForbidden, notifyUnauthenticated } from '../lib/authEvents.js';
import { AuthProvider, useAuth } from './AuthProvider.js';

const USER = {
  id: '00000000-0000-4000-8000-000000000001',
  username: 'pisit',
  role: 'admin',
  disabled: false,
  createdAt: '2026-01-01T00:00:00.000Z',
};
const UNAUTHENTICATED = { error: { code: 'UNAUTHENTICATED', message: 'Sign in to continue' } };

interface Reply {
  status: number;
  body?: unknown;
}

/** Answers each auth route with the given reply. */
function stubServer(replies: Record<string, Reply>) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const reply = replies[String(input)] ?? { status: 404 };
    return {
      ok: reply.status < 400,
      status: reply.status,
      statusText: '',
      json: async () => reply.body,
    } as Response;
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function LocationProbe() {
  return <output data-testid="location">{useLocation().pathname}</output>;
}

/** Starts on a page that makes no requests of its own unless a test says otherwise. */
function renderApp(route = '/nowhere') {
  return render(
    <MemoryRouter initialEntries={[route]}>
      <AuthProvider>
        <App />
        <LocationProbe />
      </AuthProvider>
    </MemoryRouter>,
  );
}

const signInHeading = () => screen.findByRole('heading', { name: 'Sign in' });
const signedInBar = () => screen.findByRole('navigation', { name: 'Main' });

describe('AuthProvider', () => {
  beforeEach(() => vi.restoreAllMocks());
  afterEach(() => vi.unstubAllGlobals());

  it('shows only an empty main while it asks who is signed in', () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise<Response>(() => {})),
    );
    renderApp();
    expect(screen.getByRole('main').childNodes).toHaveLength(0);
    expect(screen.queryByRole('navigation')).toBeNull();
  });

  it('shows the sign-in page when signed out, at the requested URL', async () => {
    stubServer({ '/api/auth/me': { status: 401, body: UNAUTHENTICATED } });
    renderApp('/documents/abc');

    expect(await signInHeading()).toBeTruthy();
    expect(screen.getByTestId('location').textContent).toBe('/documents/abc');
    expect(screen.queryByRole('navigation')).toBeNull();
    // The title is set in an effect, which can run after the heading is already in the page.
    await waitFor(() => expect(document.title).toBe('Sign in · Inhouse DMS'));
  });

  it('shows the sign-in page, not a blank page, when me fails for another reason', async () => {
    stubServer({ '/api/auth/me': { status: 500 } });
    renderApp();
    expect(await signInHeading()).toBeTruthy();
  });

  it('shows the app after signing in', async () => {
    stubServer({
      '/api/auth/me': { status: 401, body: UNAUTHENTICATED },
      '/api/auth/sign-in': { status: 200, body: { user: USER } },
    });
    renderApp();
    await signInHeading();

    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'pisit' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'secret12' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    const nav = await signedInBar();
    expect(within(nav).getByRole('link', { name: 'Documents' })).toBeTruthy();
    expect(screen.getByTestId('location').textContent).toBe('/nowhere');
  });

  it('returns to the sign-in page when a later request is unauthenticated', async () => {
    stubServer({ '/api/auth/me': { status: 200, body: { user: USER } } });
    renderApp();
    await signedInBar();

    act(() => notifyUnauthenticated());

    expect(await signInHeading()).toBeTruthy();
    expect(screen.getByTestId('location').textContent).toBe('/nowhere');
  });

  describe('when the server says that something is for admins only', () => {
    function Role() {
      const { user, isAdmin } = useAuth();
      return <output data-testid="role">{user ? (isAdmin ? 'admin' : 'member') : 'nobody'}</output>;
    }
    const renderRole = () =>
      render(
        <MemoryRouter>
          <AuthProvider>
            <Role />
          </AuthProvider>
        </MemoryRouter>,
      );
    const role = () => screen.getByTestId('role').textContent;

    it('asks again who is signed in, and goes on as a member', async () => {
      const replies: Record<string, Reply> = {
        '/api/auth/me': { status: 200, body: { user: USER } },
      };
      stubServer(replies);
      renderRole();
      await waitFor(() => expect(role()).toBe('admin'));

      replies['/api/auth/me'] = { status: 200, body: { user: { ...USER, role: 'member' } } };
      act(() => notifyForbidden());
      await waitFor(() => expect(role()).toBe('member'));
    });

    it('stays signed in when the server gives no answer', async () => {
      const replies: Record<string, Reply> = {
        '/api/auth/me': { status: 200, body: { user: USER } },
      };
      const fetchMock = stubServer(replies);
      renderRole();
      await waitFor(() => expect(role()).toBe('admin'));

      replies['/api/auth/me'] = { status: 503 };
      act(() => notifyForbidden());
      await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
      await act(async () => {});
      expect(role()).toBe('admin');
    });
  });

  it('sign out goes to / and shows the sign-in page', async () => {
    const fetchMock = stubServer({
      '/api/auth/me': { status: 200, body: { user: USER } },
      '/api/auth/sign-out': { status: 204 },
    });
    renderApp();
    await signedInBar();

    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));

    expect(await signInHeading()).toBeTruthy();
    expect(screen.getByTestId('location').textContent).toBe('/');
    expect(fetchMock).toHaveBeenCalledWith('/api/auth/sign-out', { method: 'POST' });
  });

  it('sign out with an already expired session still goes to /', async () => {
    stubServer({
      '/api/auth/me': { status: 200, body: { user: USER } },
      '/api/auth/sign-out': { status: 401, body: UNAUTHENTICATED },
    });
    renderApp();
    await signedInBar();

    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));

    expect(await signInHeading()).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/'));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('stays signed in and says so when sign out fails', async () => {
    stubServer({
      '/api/auth/me': { status: 200, body: { user: USER } },
      '/api/auth/sign-out': {
        status: 503,
        body: { error: { code: 'DB_BUSY', message: 'busy' } },
      },
    });
    renderApp();
    await signedInBar();

    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));

    expect((await screen.findByRole('alert')).textContent).toBe(
      'The server is busy. Wait a moment and try again.',
    );
    expect(screen.getByRole('button', { name: 'Sign out' }).hasAttribute('disabled')).toBe(false);
    expect(screen.getByTestId('location').textContent).toBe('/nowhere');
  });
});
