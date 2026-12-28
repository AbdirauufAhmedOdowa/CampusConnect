CREATE TABLE listings (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 owner TEXT NOT NULL,
 title TEXT NOT NULL,
 price TEXT NOT NULL,
 category TEXT NOT NULL,
 condition TEXT NOT NULL,
 description TEXT NOT NULL,
 pickup TEXT NOT NULL,
 whatsapp TEXT NOT NULL,
 photo BLOB NOT NULL,
 sold INTEGER NOT NULL DEFAULT 0,
 created TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE favorites (
 owner TEXT NOT NULL,
 item INTEGER NOT NULL,
 PRIMARY KEY(owner,item)
);
