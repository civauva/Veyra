-- Open the only item of a list directly (VEY-202): one choice per person. FALSE, the default, lists even a single
-- item; TRUE opens its page when a list opened from the menu holds only one.
ALTER TABLE access.user_account ADD COLUMN open_only_item boolean NOT NULL DEFAULT false;
