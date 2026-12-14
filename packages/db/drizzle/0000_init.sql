CREATE TABLE "address_labels" (
	"chain_id" integer NOT NULL,
	"address" text NOT NULL,
	"label" text NOT NULL,
	"kind" text NOT NULL,
	"track" integer DEFAULT 0 NOT NULL,
	"source" text NOT NULL,
	"verified_at" timestamp with time zone NOT NULL,
	CONSTRAINT "address_labels_chain_id_address_pk" PRIMARY KEY("chain_id","address")
);
--> statement-breakpoint
CREATE TABLE "api_snapshots" (
	"id" serial PRIMARY KEY NOT NULL,
	"source" text NOT NULL,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL,
	"status" integer NOT NULL,
	"payload" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "asset_transfers" (
	"chain_id" integer NOT NULL,
	"block_number" bigint NOT NULL,
	"block_time" timestamp with time zone NOT NULL,
	"tx_hash" text NOT NULL,
	"log_index" integer NOT NULL,
	"asset" text NOT NULL,
	"from" text NOT NULL,
	"to" text NOT NULL,
	"amount" numeric(78, 0) NOT NULL,
	"hop" integer NOT NULL,
	CONSTRAINT "asset_transfers_chain_id_tx_hash_log_index_pk" PRIMARY KEY("chain_id","tx_hash","log_index")
);
--> statement-breakpoint
CREATE TABLE "pipeline_state" (
	"name" text PRIMARY KEY NOT NULL,
	"last_run_at" timestamp with time zone,
	"last_ok_at" timestamp with time zone,
	"last_error" text,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "raw_logs" (
	"chain_id" integer NOT NULL,
	"block_number" bigint NOT NULL,
	"block_time" timestamp with time zone NOT NULL,
	"tx_hash" text NOT NULL,
	"log_index" integer NOT NULL,
	"address" text NOT NULL,
	"topic0" text,
	"topics" text[] NOT NULL,
	"data" text NOT NULL,
	"event" text,
	"args" jsonb,
	CONSTRAINT "raw_logs_chain_id_tx_hash_log_index_pk" PRIMARY KEY("chain_id","tx_hash","log_index")
);
--> statement-breakpoint
CREATE TABLE "sources" (
	"id" serial PRIMARY KEY NOT NULL,
	"chain_id" integer NOT NULL,
	"address" text NOT NULL,
	"role" text NOT NULL,
	"product_slug" text NOT NULL,
	"start_block" bigint NOT NULL,
	"synced_to" bigint NOT NULL,
	"active" integer DEFAULT 1 NOT NULL,
	"last_error" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "state_samples" (
	"chain_id" integer NOT NULL,
	"address" text NOT NULL,
	"hour" timestamp with time zone NOT NULL,
	"block_number" bigint NOT NULL,
	"total_supply" numeric(78, 0),
	"share_price" numeric(78, 0),
	CONSTRAINT "state_samples_chain_id_address_hour_pk" PRIMARY KEY("chain_id","address","hour")
);
--> statement-breakpoint
CREATE INDEX "api_snapshots_source_time" ON "api_snapshots" USING btree ("source","fetched_at");--> statement-breakpoint
CREATE INDEX "asset_transfers_from" ON "asset_transfers" USING btree ("chain_id","from");--> statement-breakpoint
CREATE INDEX "asset_transfers_to" ON "asset_transfers" USING btree ("chain_id","to");--> statement-breakpoint
CREATE INDEX "raw_logs_address_block" ON "raw_logs" USING btree ("chain_id","address","block_number");--> statement-breakpoint
CREATE INDEX "raw_logs_event" ON "raw_logs" USING btree ("event");--> statement-breakpoint
CREATE UNIQUE INDEX "sources_chain_address" ON "sources" USING btree ("chain_id","address");