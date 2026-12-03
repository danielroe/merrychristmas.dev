CREATE TABLE "custom_message_refusals" (
	"account_id" bigint PRIMARY KEY NOT NULL,
	"login" text NOT NULL,
	"count" integer DEFAULT 0 NOT NULL,
	"last_refused_at" timestamp with time zone DEFAULT now() NOT NULL
);
