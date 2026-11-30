import { useEffect, useId, useState } from "react";

import { api } from "../api/client";
import type { SingleSignOnTest as Test } from "../api/types";
import { singleSignOnProblems } from "../auth/singleSignOnProblems";
import { useAdminOnly } from "../session/useAdminOnly";
import { HelpTip } from "../ui/HelpTip";

/**
 * The Security section's test of single sign-on (VEY-13, ADR 0008): it sends the Admin through the provider and back
 * with the settings as saved, signs nobody in and stores nobody, and shows who the provider said signed in and what
 * Veyra would make of it. It works while single sign-on is still off, so it can be checked before anyone relies on it.
 * Only Admins test it (ADR 0047).
 *
 * @returns The panel, or nothing for a person who may only read Settings.
 */
export function SingleSignOnTest() {
  const headId = useId();
  const [test, setTest] = useState<Test | null>(null);
  const [back] = useState(() => new URLSearchParams(window.location.search).get("ssoTest"));
  const { mayChange } = useAdminOnly();

  useEffect(() => {
    // Only an Admin is sent to the provider, and only an Admin may read what came back.
    if (back !== "done" || !mayChange) {
      return undefined;
    }

    const controller = new AbortController();

    api.singleSignOnTest(controller.signal).then(
      (result) => setTest(result ?? null),
      () => setTest(null),
    );

    return () => controller.abort();
  }, [back, mayChange]);

  if (!mayChange) {
    return null;
  }

  return (
    <section className="settings-card sso-test" aria-labelledby={headId}>
      <header>
        <h3 id={headId}>Test single sign-on</h3>
        <HelpTip label="Test single sign-on">
          Signs you in at the provider with the settings as saved, then comes back here and says who the provider said
          you are and which role Veyra would give you. Nobody is signed in and nothing is stored. Register
          https://your-veyra/signin-oidc as the redirect URI at the provider first, and save the settings.
        </HelpTip>
      </header>
      <a className="button" href="/api/v1/session/provider/test">
        Test sign-in
      </a>
      {back === "not-set-up" && (
        <p className="settings-error" role="alert">
          Save the issuer URL and the application (client) ID first.
        </p>
      )}
      {back === "failed" && (
        <p className="settings-error" role="alert">
          The provider did not sign you in. Check the redirect URI, the client ID, and the secret.
        </p>
      )}
      {test && (
        <dl className="sso-test-result" aria-label="Test result">
          <dt>Provider says</dt>
          <dd>
            {test.name ?? test.subject} {test.email ? `· ${test.email}` : ""}
          </dd>
          <dt>Roles sent</dt>
          <dd>{test.roles.length > 0 ? test.roles.join(", ") : "none"}</dd>
          <dt>Veyra would</dt>
          <dd>
            {test.problem
              ? `refuse: ${singleSignOnProblems[test.problem] ?? test.problem}`
              : `sign them in as ${test.role ?? "?"}${test.existing ? ", their existing account" : ", a new account"}`}
          </dd>
          {!test.enabled && (
            <>
              <dt>Next</dt>
              <dd>Switch on Sign in with the provider, and save, to offer it on the sign-in page.</dd>
            </>
          )}
        </dl>
      )}
    </section>
  );
}
