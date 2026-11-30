-- People an Admin lets read the audit trail besides the Admins (VEY-100, ADR 0041). A switch beside the role, not a
-- role: an auditor may be a Viewer, and the ordered roles stay as they are.
ALTER TABLE access.user_account ADD COLUMN auditor boolean NOT NULL DEFAULT false;
