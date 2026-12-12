ALTER TABLE "guesses" ADD COLUMN "ad_token" text;--> statement-breakpoint
ALTER TABLE "guesses" ADD COLUMN "ad_issued_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "guesses" ADD COLUMN "ad_granted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "guesses" ADD COLUMN "ad_date" date;--> statement-breakpoint
CREATE UNIQUE INDEX "guesses_ad_token_idx" ON "guesses" USING btree ("ad_token");