CREATE TABLE "discover_gate" (
	"id" integer PRIMARY KEY NOT NULL,
	"scans" jsonb DEFAULT '{}'::jsonb NOT NULL,
	CONSTRAINT "discover_gate_one_row" CHECK ("discover_gate"."id" = 1)
);
--> statement-breakpoint
INSERT INTO "discover_gate" ("id") VALUES (1);
