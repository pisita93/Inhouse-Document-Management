import { useState, type FormEvent } from 'react';
import { useAuth } from '../auth/AuthProvider.js';
import { Button } from '../components/ui/Button.js';
import { Field } from '../components/ui/Field.js';
import { useDocumentTitle } from '../hooks/useDocumentTitle.js';
import { errorMessage } from '../lib/errors.js';
import './sign-in.css';

// The server rejects a name or password that no account could have before checking it.
const SIGN_IN_MESSAGES = { VALIDATION: 'Wrong username or password.' };

/** Shown in place of the app, at whatever address was asked for. */
export function SignInPage() {
  const { signIn } = useAuth();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);
  useDocumentTitle('Sign in');

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setIsSigningIn(true);
    try {
      await signIn(username, password);
    } catch (err) {
      setError(errorMessage(err, SIGN_IN_MESSAGES));
      setIsSigningIn(false);
    }
  }

  return (
    <main className="sign-in">
      <div className="dms-card sign-in__card">
        <p className="sign-in__app">Inhouse DMS</p>
        <h1>Sign in</h1>
        <form className="sign-in__form" onSubmit={handleSubmit}>
          <Field id="sign-in-username" label="Username">
            <input
              className="dms-input"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
            />
          </Field>
          <Field id="sign-in-password" label="Password">
            <input
              className="dms-input"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </Field>
          {error && (
            <p role="alert" className="dms-alert dms-alert--danger">
              {error}
            </p>
          )}
          <Button type="submit" variant="primary" className="sign-in__submit" loading={isSigningIn}>
            Sign in
          </Button>
        </form>
      </div>
    </main>
  );
}
