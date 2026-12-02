CREATE TABLE "account_identities" (
	"login" text PRIMARY KEY NOT NULL,
	"label" text NOT NULL,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "gifts" (
	"id" text PRIMARY KEY NOT NULL,
	"seq" bigint GENERATED ALWAYS AS IDENTITY (sequence name "gifts_seq_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"kind" text NOT NULL,
	"sender_id" bigint NOT NULL,
	"sender_login" text NOT NULL,
	"sender_type" text NOT NULL,
	"sender_avatar_url" text NOT NULL,
	"recipient_id" bigint NOT NULL,
	"recipient_login" text NOT NULL,
	"recipient_type" text NOT NULL,
	"recipient_avatar_url" text NOT NULL,
	"anonymous" boolean NOT NULL,
	"locked_anonymous" boolean DEFAULT false NOT NULL,
	"since_year" integer,
	"is_new" boolean DEFAULT false NOT NULL,
	"message" text,
	"placed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"source_hash" text NOT NULL,
	"publish_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "gifts_seq_unique" UNIQUE("seq"),
	CONSTRAINT "gifts_sourceHash_unique" UNIQUE("source_hash"),
	CONSTRAINT "gifts_kind_fields" CHECK (("gifts"."kind" = 'present' and "gifts"."since_year" is not null and "gifts"."message" is null) or ("gifts"."kind" = 'ornament' and "gifts"."message" is not null and "gifts"."since_year" is null)),
	CONSTRAINT "gifts_locked_anonymous" CHECK (not "gifts"."locked_anonymous" or "gifts"."anonymous"),
	CONSTRAINT "gifts_party_types" CHECK ("gifts"."sender_type" in ('User', 'Organization') and "gifts"."recipient_type" in ('User', 'Organization'))
);
--> statement-breakpoint
CREATE TABLE "named_accounts" (
	"login" text PRIMARY KEY NOT NULL,
	"account_id" bigint,
	"display_login" text,
	"type" text,
	"avatar_url" text,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "package_repos" (
	"name" text PRIMARY KEY NOT NULL,
	"repo" text,
	"missing" boolean DEFAULT false NOT NULL,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rate_limits" (
	"key" text PRIMARY KEY NOT NULL,
	"window_start" timestamp with time zone NOT NULL,
	"count" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "repo_aliases" (
	"declared" text PRIMARY KEY NOT NULL,
	"canonical" text,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "repo_cache" (
	"repo" text PRIMARY KEY NOT NULL,
	"canonical_name" text,
	"funding" jsonb,
	"funding_fetched_at" timestamp with time zone,
	"status" text,
	"contributors" jsonb,
	"contributors_truncated" boolean DEFAULT false NOT NULL,
	"contributors_fetched_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "sponsor_profiles" (
	"account_id" bigint PRIMARY KEY NOT NULL,
	"has_sponsors_listing" boolean NOT NULL,
	"sponsors_count" integer,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "gifts_sender_idx" ON "gifts" USING btree ("sender_id");--> statement-breakpoint
CREATE INDEX "gifts_publish_at_idx" ON "gifts" USING btree ("publish_at");