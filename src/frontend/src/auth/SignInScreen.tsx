import { useEffect, useState, type FormEvent } from "react";

import { api } from "../api/client";
import type { SignInNext, SingleSignOnOffer } from "../api/types";
import { singleSignOnProblems } from "./singleSignOnProblems";
import { useSession } from "../session/useSession";
import { AuthLayout } from "./AuthLayout";
import { CodeStep } from "./CodeStep";
import { RequiredSetup } from "./RequiredSetup";

/** Props for {@link SignInScreen}. */
interface SignInScreenProps {
  /** A confirmation to show above the form, for example after first-run setup. */
  notice?: string;
}

/**
 * Signs a person in with a local account: the password, then a code when the account has a second factor, or the
 * setup of one when an Admin requires it (ADR 0011). A failure shows the API's message, which never reveals whether
 * the email exists (ADR 0008). When single sign-on is set up, it offers the provider first (VEY-13), and says why the
 * provider's sign-in was refused when it comes back so.
 */
export function SignInScreen({ notice }: SignInScreenProps) {
  const { signIn, completeSignIn } = useSession();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [next, setNext] = useState<SignInNext | null>(null);
  const [offer, setOffer] = useState<SingleSignOnOffer | null>(null);
  const [problem] = useState(() => {
    const code = new URLSearchParams(window.location.search).get("sso");

    return code ? (singleSignOnProblems[code] ?? singleSignOnProblems.failed) : null;
  });

  useEffect(() => {
    const controller = new AbortController();

    api.singleSignOnOffer(controller.signal).then(setOffer, () => {
      // Without the offer the page shows the password form only, as before single sign-on.
    });

    return () => controller.abort();
  }, []);

  const back = window.location.pathname === "/" ? "/" : window.location.pathname + window.location.search;

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);

    try {
      const step = await signIn(email, password);

      if (step) {
        setNext(step);
        setPassword("");
        setBusy(false);
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
      setBusy(false);
    }
  }

  function restart() {
    setNext(null);
    setPassword("");
  }

  if (next === "code") {
    return (
      <AuthLayout title="Enter your code">
        <CodeStep email={email} onSignedIn={completeSignIn} onRestart={restart} />
      </AuthLayout>
    );
  }

  if (next === "setup") {
    return (
      <AuthLayout title="One more step" wide>
        <RequiredSetup email={email} onSignedIn={completeSignIn} onRestart={restart} />
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title="Sign in to Veyra">
      {notice && (
        <p className="auth-notice" role="status">
          {notice}
        </p>
      )}
      {problem && (
        <p className="auth-error" role="alert">
          {problem}
        </p>
      )}
      {offer?.enabled && (
        <>
          <a
            className="button primary auth-provider"
            href={`/api/v1/session/provider/start?${new URLSearchParams({ returnUrl: back }).toString()}`}
          >
            Sign in with {offer.name}
          </a>
          <p className="auth-or">or with a Veyra account</p>
        </>
      )}
      <form className="auth-form" onSubmit={(event) => void submit(event)}>
        <label>
          Email
          <input
            type="email"
            autoComplete="username"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        </label>
        <label>
          Password
          <input
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </label>
        {error && (
          <p className="auth-error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="button primary" disabled={busy}>
          Sign in
        </button>
      </form>
    </AuthLayout>
  );
}
