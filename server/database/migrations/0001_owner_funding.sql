CREATE TABLE "owner_funding" (
	"owner" text PRIMARY KEY NOT NULL,
	"funding" jsonb,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
UPDATE "repo_cache" SET "funding" = NULL, "funding_fetched_at" = NULL;
