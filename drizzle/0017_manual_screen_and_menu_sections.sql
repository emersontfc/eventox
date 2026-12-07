UPDATE screen_settings SET auto_rotate = 0, version = version + 1 WHERE auto_rotate = 1;
--> statement-breakpoint
CREATE TABLE menu_sections (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  group_id TEXT NOT NULL CHECK (group_id IN ('comidas', 'bebidas')),
  label TEXT NOT NULL,
  label_key TEXT NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX menu_sections_event_group_label ON menu_sections (event_id, group_id, label_key);
