CREATE TABLE "factchecks" (
	"entry_id" integer PRIMARY KEY NOT NULL,
	"status" text NOT NULL,
	"item" text,
	"findings" jsonb NOT NULL,
	"checked_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "wikidata_cache" (
	"url" text PRIMARY KEY NOT NULL,
	"body" jsonb NOT NULL,
	"fetched_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "factchecks" ADD CONSTRAINT "factchecks_entry_id_entries_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."entries"("id") ON DELETE cascade ON UPDATE no action;