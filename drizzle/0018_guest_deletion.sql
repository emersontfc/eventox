ALTER TABLE guests ADD COLUMN deleted_at TEXT;
--> statement-breakpoint
DROP INDEX IF EXISTS guests_table_seat_unique;
--> statement-breakpoint
DROP INDEX IF EXISTS guests_event_table_seat_unique;
--> statement-breakpoint
CREATE UNIQUE INDEX guests_event_table_seat_unique ON guests (event_id, table_id, seat) WHERE deleted_at IS NULL;
