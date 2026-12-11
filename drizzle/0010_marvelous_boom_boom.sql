CREATE TABLE "daily_usage" (
	"user_id" text NOT NULL,
	"date" date NOT NULL,
	"practice_rounds" integer DEFAULT 0 NOT NULL,
	"ad_hints" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "daily_usage_user_id_date_pk" PRIMARY KEY("user_id","date")
);
--> statement-breakpoint
ALTER TABLE "daily_usage" ADD CONSTRAINT "daily_usage_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;