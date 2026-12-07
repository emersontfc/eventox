CREATE TABLE studio_slide_photos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  storage_key TEXT NOT NULL UNIQUE,
  mime TEXT NOT NULL,
  name TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX studio_slide_photos_event_idx ON studio_slide_photos (event_id, id);
