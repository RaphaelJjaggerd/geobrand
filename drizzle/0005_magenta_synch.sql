CREATE TABLE "home_sticker_sets" (
	"date" date PRIMARY KEY NOT NULL,
	"entry_ids" integer[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
