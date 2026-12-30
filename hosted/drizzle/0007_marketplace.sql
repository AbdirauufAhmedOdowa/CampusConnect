ALTER TABLE members ADD COLUMN university TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE members ADD COLUMN verified INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE members ADD COLUMN restricted INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE members ADD COLUMN erased INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE members ADD COLUMN recovery TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE shops ADD COLUMN campus TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE shops ADD COLUMN avatar BLOB;
--> statement-breakpoint
ALTER TABLE shops ADD COLUMN public_chat INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE listings ADD COLUMN moderation TEXT NOT NULL DEFAULT 'Active';
--> statement-breakpoint
ALTER TABLE listings ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE listings ADD COLUMN extra1 BLOB;
--> statement-breakpoint
ALTER TABLE listings ADD COLUMN extra2 BLOB;
--> statement-breakpoint
ALTER TABLE deals ADD COLUMN acceptedAt TEXT;
--> statement-breakpoint
ALTER TABLE deals ADD COLUMN closedAt TEXT;
--> statement-breakpoint
ALTER TABLE deals ADD COLUMN received TEXT;
--> statement-breakpoint
ALTER TABLE deals ADD COLUMN actor TEXT;
--> statement-breakpoint
ALTER TABLE deals ADD COLUMN reason TEXT;
--> statement-breakpoint
CREATE TABLE reports (
 id INTEGER PRIMARY KEY AUTOINCREMENT, reporter TEXT NOT NULL REFERENCES members(id),
 kind TEXT NOT NULL, target TEXT NOT NULL, severity TEXT NOT NULL,
 reason TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'Open', date TEXT NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX unresolved ON reports(reporter,kind,target) WHERE status IN ('Open','Investigating');
--> statement-breakpoint
CREATE TABLE audit (
 id INTEGER PRIMARY KEY AUTOINCREMENT, actor TEXT NOT NULL, kind TEXT NOT NULL, target TEXT NOT NULL,
 action TEXT NOT NULL, reason TEXT NOT NULL, date TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
--> statement-breakpoint
CREATE INDEX expiring ON deals(status,accepted,created,acceptedAt);
--> statement-breakpoint
CREATE TRIGGER new_order AFTER INSERT ON deals BEGIN
 INSERT INTO audit(actor,kind,target,action,reason) VALUES(new.buyer,'order',new.id,'Requested','Reservation requested');
END;
--> statement-breakpoint
CREATE TRIGGER change_order AFTER UPDATE OF accepted,status,received ON deals BEGIN
 INSERT INTO audit(actor,kind,target,action,reason) VALUES(coalesce(new.actor,'system'),'order',new.id,
 CASE WHEN new.received IS NOT NULL THEN 'received' WHEN new.status='Pending' THEN 'Accepted' ELSE new.status END,coalesce(new.reason,'Status change'));
END;
--> statement-breakpoint
ALTER TABLE deals ADD COLUMN legacyWindow TEXT;
--> statement-breakpoint
UPDATE deals SET legacyWindow=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE status='Pending';
