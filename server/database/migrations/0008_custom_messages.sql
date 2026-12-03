CREATE TABLE "custom_message_bans" (
	"account_id" bigint PRIMARY KEY NOT NULL,
	"banned_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "gifts" ADD COLUMN "custom_message" text;--> statement-breakpoint
ALTER TABLE "gifts" ADD COLUMN "custom_message_score" real;--> statement-breakpoint
ALTER TABLE "gifts" ADD COLUMN "custom_message_hidden" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "gifts" ADD CONSTRAINT "gifts_custom_message" CHECK ("gifts"."custom_message" is null or ("gifts"."kind" = 'ornament' and not "gifts"."anonymous" and "gifts"."custom_message_score" is not null));