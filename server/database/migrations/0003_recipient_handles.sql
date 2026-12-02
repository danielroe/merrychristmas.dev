CREATE TABLE "recipient_handles" (
	"account_id" bigint PRIMARY KEY NOT NULL,
	"bluesky" text,
	"x" text,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL
);
