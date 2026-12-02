CREATE TABLE "declined_sources" (
	"hash" text PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"sender_hash" text NOT NULL,
	"recipient_login" text
);
--> statement-breakpoint
CREATE TABLE "gift_opt_outs" (
	"account_id" bigint PRIMARY KEY NOT NULL
);
--> statement-breakpoint
CREATE INDEX "declined_sources_sender_idx" ON "declined_sources" USING btree ("sender_hash");