import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { authAs, TEST_ADMIN } from '../test/renderSignedIn.js';
import { AuthContext } from '../auth/AuthProvider.js';
import { ApiClientError } from '../lib/apiError.js';
import { SignInPage } from './SignInPage.js';

function renderPage(signIn: (username: string, password: string) => Promise<void>) {
  render(
    <AuthContext.Provider value={{ ...authAs(TEST_ADMIN, { signIn }), user: null, isAdmin: false }}>
      <SignInPage />
    </AuthContext.Provider>,
  );
}

function submit() {
  fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'pisit' } });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'secret12' } });
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
}

describe('SignInPage', () => {
  it('has the app name and fields a password manager can fill', () => {
    renderPage(async () => {});
    expect(screen.getByText('Inhouse DMS')).toBeTruthy();
    expect(screen.getByLabelText('Username').getAttribute('autocomplete')).toBe('username');
    expect(screen.getByLabelText('Password').getAttribute('autocomplete')).toBe('current-password');
    expect(screen.getByLabelText('Password').getAttribute('type')).toBe('password');
  });

  it('shows "Wrong username or password." on BAD_CREDENTIALS', async () => {
    const signIn = vi
      .fn()
      .mockRejectedValue(new ApiClientError('BAD_CREDENTIALS', 'Wrong username or password'));
    renderPage(signIn);

    submit();

    expect((await screen.findByRole('alert')).textContent).toBe('Wrong username or password.');
    expect(signIn).toHaveBeenCalledWith('pisit', 'secret12');
    expect(screen.getByRole('button', { name: 'Sign in' }).hasAttribute('disabled')).toBe(false);
  });

  it('shows "Wrong username or password." on VALIDATION', async () => {
    renderPage(vi.fn().mockRejectedValue(new ApiClientError('VALIDATION', 'Invalid request')));

    submit();

    expect((await screen.findByRole('alert')).textContent).toBe('Wrong username or password.');
  });

  it('disables the button while signing in', () => {
    renderPage(() => new Promise<void>(() => {}));

    submit();

    expect(screen.getByRole('button', { name: 'Sign in' }).hasAttribute('disabled')).toBe(true);
  });
});
