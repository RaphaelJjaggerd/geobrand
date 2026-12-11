CREATE TABLE "daily_stats" (
	"date" date PRIMARY KEY NOT NULL,
	"players" integer NOT NULL,
	"new_players" integer NOT NULL,
	"plays" integer NOT NULL,
	"finished" integer NOT NULL,
	"avg_score" integer,
	"signups" integer NOT NULL,
	"plus_buys" integer DEFAULT 0 NOT NULL,
	"revenue" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "entry_stats" (
	"entry_id" integer PRIMARY KEY NOT NULL,
	"plays" integer NOT NULL,
	"country_pct" integer NOT NULL,
	"region_pct" integer NOT NULL,
	"avg_km" double precision,
	"updated_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "entry_stats" ADD CONSTRAINT "entry_stats_entry_id_entries_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."entries"("id") ON DELETE cascade ON UPDATE no action;