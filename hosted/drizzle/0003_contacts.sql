ALTER TABLE members ADD COLUMN whatsapp TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE deals ADD COLUMN accepted INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE deals ADD COLUMN pickup TEXT NOT NULL DEFAULT '';
