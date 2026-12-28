CREATE TABLE shops (
 id TEXT PRIMARY KEY NOT NULL,
 owner TEXT NOT NULL UNIQUE REFERENCES members(id),
 name TEXT NOT NULL UNIQUE COLLATE NOCASE,
 description TEXT NOT NULL DEFAULT '',
 created TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX listings_owner ON listings(owner);
