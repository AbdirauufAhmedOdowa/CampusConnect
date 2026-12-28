ALTER TABLE deals ADD COLUMN receipt TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
CREATE TABLE practice_receipts (
 code TEXT PRIMARY KEY NOT NULL,
 owner TEXT NOT NULL REFERENCES members(id),
 created TEXT NOT NULL,
 lines TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX practice_by_owner ON practice_receipts(owner,created);
