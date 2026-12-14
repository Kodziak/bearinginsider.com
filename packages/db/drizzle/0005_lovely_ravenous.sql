CREATE TABLE "xstock_supply_daily" (
	"symbol" text NOT NULL,
	"chain_id" integer NOT NULL,
	"day" date NOT NULL,
	"block_number" bigint NOT NULL,
	"read_at" timestamp with time zone NOT NULL,
	"total_supply" double precision NOT NULL,
	"system_held" double precision NOT NULL,
	"multiplier" double precision,
	CONSTRAINT "xstock_supply_daily_symbol_day_chain_id_pk" PRIMARY KEY("symbol","day","chain_id")
);
