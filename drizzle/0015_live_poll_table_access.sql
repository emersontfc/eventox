CREATE TABLE live_poll_table_access (
  table_id INTEGER PRIMARY KEY REFERENCES guest_tables(id) ON DELETE CASCADE,
  code TEXT NOT NULL UNIQUE DEFAULT (hex(randomblob(5)))
);
