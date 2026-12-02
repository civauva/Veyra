-- Hide empty panels or show them all (VEY-160, ADR 0054): one choice per person for every dashboard page. FALSE, the
-- default, hides the panels that have nothing in the range.
ALTER TABLE access.user_account ADD COLUMN show_empty_panels boolean NOT NULL DEFAULT false;
