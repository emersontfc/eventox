ALTER TABLE live_polls ADD COLUMN mode TEXT NOT NULL DEFAULT 'individual' CHECK (mode IN ('individual', 'tables'));
--> statement-breakpoint
CREATE TABLE live_poll_table_votes (
  poll_id INTEGER NOT NULL,
  option_id INTEGER NOT NULL,
  table_id INTEGER NOT NULL REFERENCES guest_tables(id) ON DELETE CASCADE,
  voted_at TEXT NOT NULL,
  PRIMARY KEY (poll_id, table_id),
  FOREIGN KEY (poll_id, option_id) REFERENCES live_poll_options(poll_id, id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX live_poll_table_votes_option_idx ON live_poll_table_votes (poll_id, option_id);
