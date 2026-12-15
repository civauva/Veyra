/**
 * Why the provider's sign-in came back refused, by the code Veyra sends back to the sign-in page (VEY-13). The test
 * on the Settings screen names its outcome the same way.
 */
export const singleSignOnProblems: Record<string, string> = {
  off: "Single sign-on is switched off. Sign in with your password.",
  failed: "The sign-in with the provider did not finish. Try again.",
  "no-role":
    "Your account at the provider has no role in Veyra. Ask an Admin to give you one of the roles Veyra maps, or to " +
    "let everyone in as a Viewer.",
  "switched-off": "Your Veyra account is switched off. Ask an Admin.",
  "email-taken":
    "A Veyra account with your email exists already. Ask an Admin to remove it; your next sign-in makes a new one. " +
    "Veyra joins it to your provider account only when the provider has verified your email, and never an Admin's " +
    "account or one with a second factor.",
  "no-email": "The provider sent no email for you, which Veyra needs for a new account.",
};
