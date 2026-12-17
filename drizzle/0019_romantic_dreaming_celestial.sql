ALTER TABLE "contest_members" ADD COLUMN "disqualified_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "contest_members" ADD COLUMN "disqualified_reason" text;