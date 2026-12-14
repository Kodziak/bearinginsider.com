CREATE TABLE "equity_supply_daily" (
	"issuer" text NOT NULL,
	"chain_id" integer NOT NULL,
	"address" text NOT NULL,
	"day" date NOT NULL,
	"block_number" bigint NOT NULL,
	"read_at" timestamp with time zone NOT NULL,
	"total_supply" double precision NOT NULL,
	"multiplier" double precision,
	CONSTRAINT "equity_supply_daily_issuer_chain_id_address_day_pk" PRIMARY KEY("issuer","chain_id","address","day")
);
