ALTER TABLE "package_repos" ADD COLUMN "ecosystem" text DEFAULT 'npm' NOT NULL;--> statement-breakpoint
ALTER TABLE "package_repos" DROP CONSTRAINT "package_repos_pkey";--> statement-breakpoint
ALTER TABLE "package_repos" ADD CONSTRAINT "package_repos_ecosystem_name_pk" PRIMARY KEY("ecosystem","name");