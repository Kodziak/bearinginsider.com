CREATE TABLE "contract_facts" (
	"chain_id" integer NOT NULL,
	"address" text NOT NULL,
	"kind" text NOT NULL,
	"product_slug" text,
	"facts" jsonb NOT NULL,
	"block_number" bigint NOT NULL,
	"checked_at" timestamp with time zone NOT NULL,
	CONSTRAINT "contract_facts_chain_id_address_pk" PRIMARY KEY("chain_id","address")
);
--> statement-breakpoint
CREATE TABLE "daily_supply" (
	"chain_id" integer NOT NULL,
	"address" text NOT NULL,
	"day" timestamp with time zone NOT NULL,
	"supply" numeric(78, 0) NOT NULL,
	"minted" numeric(78, 0) NOT NULL,
	"burned" numeric(78, 0) NOT NULL,
	CONSTRAINT "daily_supply_chain_id_address_day_pk" PRIMARY KEY("chain_id","address","day")
);
--> statement-breakpoint
CREATE TABLE "product_events" (
	"id" serial PRIMARY KEY NOT NULL,
	"dedupe_key" text NOT NULL,
	"category" text NOT NULL,
	"kind" text NOT NULL,
	"product_slug" text NOT NULL,
	"chain_id" integer,
	"address" text,
	"at" timestamp with time zone NOT NULL,
	"block_number" bigint,
	"tx_hash" text,
	"source" text NOT NULL,
	"title" text NOT NULL,
	"details" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "contract_facts_product" ON "contract_facts" USING btree ("product_slug");--> statement-breakpoint
CREATE UNIQUE INDEX "product_events_dedupe" ON "product_events" USING btree ("dedupe_key");--> statement-breakpoint
CREATE INDEX "product_events_product_at" ON "product_events" USING btree ("product_slug","at");--> statement-breakpoint
CREATE INDEX "product_events_at" ON "product_events" USING btree ("at");