CREATE TABLE "sender_logins" (
	"login" text PRIMARY KEY NOT NULL,
	"account_id" bigint NOT NULL,
	"display_login" text NOT NULL,
	"avatar_url" text NOT NULL,
	"type" text NOT NULL,
	"confirmed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sender_logins_type" CHECK ("sender_logins"."type" in ('User', 'Organization'))
);
--> statement-breakpoint
CREATE INDEX "sender_logins_account_idx" ON "sender_logins" USING btree ("account_id");--> statement-breakpoint
INSERT INTO "sender_logins" ("login", "account_id", "display_login", "avatar_url", "type", "confirmed_at")
SELECT DISTINCT ON (lower("sender_login")) lower("sender_login"), "sender_id", "sender_login", "sender_avatar_url", "sender_type", "placed_at"
FROM "gifts"
WHERE "kind" = 'present' and not "anonymous" and "publish_at" <= now()
ORDER BY lower("sender_login"), "seq" DESC;
