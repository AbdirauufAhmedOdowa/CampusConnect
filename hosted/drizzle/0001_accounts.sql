CREATE TABLE members (
 id TEXT PRIMARY KEY NOT NULL,
 email TEXT NOT NULL COLLATE NOCASE UNIQUE,
 name TEXT NOT NULL,
 salt TEXT NOT NULL,
 password_hash TEXT NOT NULL,
 created TEXT NOT NULL,
 admin INTEGER NOT NULL DEFAULT 0,
 active INTEGER NOT NULL DEFAULT 1
);
--> statement-breakpoint
CREATE UNIQUE INDEX single_owner ON members(admin) WHERE admin=1;
--> statement-breakpoint
CREATE TABLE sessions (
 digest TEXT PRIMARY KEY NOT NULL,
 owner TEXT NOT NULL REFERENCES members(id),
 expires INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX sessions_by_owner ON sessions(owner);
--> statement-breakpoint
CREATE TABLE limits_cc (bucket TEXT PRIMARY KEY, hits INTEGER NOT NULL, expires INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE deals (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 listing INTEGER NOT NULL,
 buyer TEXT NOT NULL REFERENCES members(id),
 seller TEXT NOT NULL REFERENCES members(id),
 title TEXT NOT NULL,
 price TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'Pending',
 created TEXT NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX open_order ON deals(listing) WHERE status IN ('Pending','Completed');
--> statement-breakpoint
CREATE INDEX buyer_history ON deals(buyer);
--> statement-breakpoint
CREATE INDEX seller_history ON deals(seller);
