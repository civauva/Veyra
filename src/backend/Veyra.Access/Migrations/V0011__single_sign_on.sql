-- Single sign-on (VEY-13, ADR 0008): a person who signs in through the identity provider is that provider's issuer and
-- subject; their first sign-in creates their Veyra user, which has no password.
ALTER TABLE access.user_account
    ADD COLUMN provider_issuer  text,
    ADD COLUMN provider_subject text;

CREATE UNIQUE INDEX user_account_provider
    ON access.user_account (provider_issuer, provider_subject)
    WHERE provider_issuer IS NOT NULL;

-- 8: signed in through the provider; 9: the provider vouched for them, but no role mapping lets them in.
ALTER TABLE access.sign_in_event DROP CONSTRAINT sign_in_event_outcome_check;
ALTER TABLE access.sign_in_event ADD CONSTRAINT sign_in_event_outcome_check CHECK (outcome BETWEEN 1 AND 9);
