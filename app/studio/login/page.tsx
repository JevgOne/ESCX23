import { loginGirl } from '@/lib/auth-actions';

export const dynamic = 'force-dynamic';

const LOGIN_STYLES = `
  .login-shell {
    min-height: 100vh;
    min-height: 100dvh;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 20px;
    background: #0c0a0e;
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif;
  }
  .login-card {
    width: 100%;
    max-width: 380px;
    background: #15101a;
    border: 1px solid #2a2230;
    border-radius: 16px;
    padding: 32px 24px;
  }
  .login-brand {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-bottom: 28px;
  }
  .login-logo {
    width: 36px; height: 36px;
    background: linear-gradient(135deg, #f27d8d, #d63384);
    border-radius: 8px;
    display: flex; align-items: center; justify-content: center;
    font-weight: 800; font-size: 14px; color: #fff;
    letter-spacing: 0.04em;
  }
  .login-tag {
    font-weight: 800; font-size: 14px; letter-spacing: 0.12em;
    text-transform: uppercase;
    color: #f4eef4;
  }
  .login-card h1 {
    font-size: 22px; font-weight: 800;
    color: #f4eef4;
    margin-bottom: 6px;
  }
  .login-sub {
    font-size: 13px;
    color: #a89cb0;
    margin-bottom: 24px;
  }
  .login-error {
    background: rgba(239, 68, 68, 0.1);
    border: 1px solid rgba(239, 68, 68, 0.3);
    color: #fca5a5;
    padding: 10px 14px;
    border-radius: 10px;
    font-size: 13px;
    margin-bottom: 16px;
  }
  .login-field {
    margin-bottom: 16px;
  }
  .login-field label {
    display: block;
    font-size: 10px; font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.1em;
    color: #6a5e72;
    margin-bottom: 6px;
  }
  .login-field input {
    width: 100%;
    padding: 12px 14px;
    border-radius: 10px;
    border: 1px solid #2a2230;
    background: #1f1726;
    color: #f4eef4;
    font-size: 14px;
    font-family: inherit;
  }
  .login-field input:focus {
    outline: none;
    border-color: #f27d8d;
  }
  .login-remember {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 12px;
    color: #a89cb0;
    margin-bottom: 20px;
    cursor: pointer;
  }
  .login-submit {
    width: 100%;
    padding: 14px;
    border-radius: 10px;
    font-size: 14px;
    font-weight: 700;
    border: none;
    cursor: pointer;
    background: linear-gradient(135deg, #f27d8d, #d63384);
    color: #fff;
    font-family: inherit;
  }
  .login-submit:hover { opacity: 0.9; }
  .login-foot {
    text-align: center;
    font-size: 11px;
    color: #6a5e72;
    margin-top: 20px;
  }
`;

export default async function StudioLoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;

  return (
    <html lang="cs">
      <body>
        <style dangerouslySetInnerHTML={{ __html: LOGIN_STYLES }} />
        <div className="login-shell">
          <div className="login-card">
            <div className="login-brand">
              <div className="login-logo">SF</div>
              <span className="login-tag">STUDIOFLOW</span>
            </div>
            <h1>Prihlaseni</h1>
            <p className="login-sub">Interni system pro clenky studia</p>

            {error === 'invalid' && (
              <p className="login-error">Nespravny email nebo heslo.</p>
            )}
            {error === 'ratelimit' && (
              <p className="login-error">Prilis mnoho pokusu. Zkuste to za 15 minut.</p>
            )}

            <form action={loginGirl}>
              <div className="login-field">
                <label htmlFor="email">EMAIL</label>
                <input id="email" name="email" type="email" required placeholder="vas@email.cz" autoComplete="email" />
              </div>
              <div className="login-field">
                <label htmlFor="password">HESLO</label>
                <input id="password" name="password" type="password" required placeholder="--------" autoComplete="current-password" />
              </div>
              <label className="login-remember">
                <input type="checkbox" name="remember" />
                <span>Zapamatovat si me (7 dni)</span>
              </label>
              <button type="submit" className="login-submit">Prihlasit se</button>
            </form>

            <div className="login-foot">
              Pouze pro autorizovany personal
            </div>
          </div>
        </div>
      </body>
    </html>
  );
}
