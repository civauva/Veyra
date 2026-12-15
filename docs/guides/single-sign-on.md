# Single sign-on

People sign in to Veyra with their work account through an OpenID Connect provider: Microsoft Entra ID first, and
any provider that follows the standard (ADR 0008, VEY-13). Veyra uses the authorization code flow with PKCE, through
ASP.NET Core's own OpenID Connect handler. Password sign-in keeps working beside it, so an Admin can always get in.

## How a person is matched

- **By the provider's issuer and subject.** The subject is stable for a person and never reused, unlike an email.
  Their first sign-in creates their Veyra user, without a password; every later one finds it.
- **Their role comes from the provider on every sign-in**, from the roles claim (`roles` by default): a value listed
  under **Admin roles** makes them an Admin, then **Editor roles**, then **Viewer roles**; the highest wins. A person
  whose roles name none of them gets **Anyone else** (Viewer by default), or is refused when it is **None**.
- **Their teams follow their groups** (ADR 0047): a team tied to a group gains the people the provider names in the
  groups claim (`groups` by default) and loses those it no longer names, at each sign-in. **A person in no team sees
  nothing**, so tie at least one team to a group, or add people by hand. See
  [`teams-and-access.md`](teams-and-access.md).
- **An existing account with the same email** is not taken over, because not every provider checks emails. An Admin
  either removes that account first or switches on **Match accounts by email**. Even then, an account is matched only
  when the provider says it checked the address (`email_verified` is `true` in the token; `preferred_username` never
  counts), and **never an Admin's account or one with a second factor**: those keep answering "a Veyra account with
  the email exists" (VEY-246). Entra ID sends no `email_verified` claim by default, so for Entra ID remove the account
  and let the person's first sign-in create it.
- **The provider cannot remove the last Admin.** When it takes the Admin role from the only active Admin, they stay
  Admin and the security log says so; give the role to someone else first.
- **The second factor is the provider's**: a person who signs in through it is never asked for a Veyra code
  (ADR 0011). Their sessions and sign-ins show under **Users** as for everyone else.

## Setting up Microsoft Entra ID

1. In the Entra admin center, under **App registrations**, choose **New registration**. Name it Veyra, accounts in
   this organizational directory only, and the redirect URI **Web**, `https://<your Veyra>/signin-oidc`.
2. Under **Certificates & secrets**, add a client secret and copy its value.
3. Under **App roles**, add the roles `Veyra.Admin`, `Veyra.Editor`, and `Veyra.Viewer` (allowed member types: users
   and groups). Under **Enterprise applications → Veyra → Users and groups**, assign people or groups to them.
4. In Veyra, open **Settings → Sign-in and security → Single sign-on** and fill in:
   - **Issuer URL**: `https://login.microsoftonline.com/<tenant ID>/v2.0` (the tenant ID is on the registration's
     overview).
   - **Application (client) ID**: from the overview.
   - **Client secret**: the value from step 2. It is stored encrypted and never shown again; it can also come from
     `VEYRA_OIDC_CLIENT_SECRET`.
   - The role values, if yours differ from the defaults, and **Anyone else**.
5. Save, then choose **Test sign-in**. Veyra sends you to Entra and back, and says who Entra said you are and which
   role you would get. Nobody is signed in and nothing is stored.
6. Switch on **Sign in with the provider** and save. The sign-in page now offers **Sign in with Microsoft** above
   the password form.

Once everyone signs in through Entra, an Admin may switch off **Sign in with a password**. Veyra refuses that while
single sign-on is not set up, so nobody can be locked out by it.

## Other providers

Any OpenID Connect provider works the same way: its issuer URL (where it serves
`/.well-known/openid-configuration`), a client ID and secret for Veyra, the redirect URI `https://<your
Veyra>/signin-oidc`, and a claim with the person's roles or groups; set **Roles claim** to its name, such as
`groups`. The issuer URL must be https.

## When a sign-in is refused

The sign-in page says why:

| Reason | What to do |
| --- | --- |
| No role in Veyra | Assign the person a mapped role at the provider, or set **Anyone else** to a role |
| A Veyra account with the email exists | Remove that account. **Match accounts by email** links it only for a verified email, and never an Admin or an account with a second factor |
| Account switched off | An Admin switches it on under **Users** |
| No email from the provider | Add the `email` claim to the token, or `preferred_username` for Entra ID |
| Single sign-on is switched off | Sign in with a password |

## What it does not do yet

- Sign-out at the provider: signing out of Veyra ends the Veyra session, not the provider's.
- The cookie encryption keys at rest: they are kept as Docker volume files (ADR 0008), not yet encrypted with a key
  of their own.
