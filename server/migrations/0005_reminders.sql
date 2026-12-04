-- Daily reminder emails are off until someone turns them on in Settings.
ALTER TABLE users ADD COLUMN reminders INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN reminded_on TEXT;
