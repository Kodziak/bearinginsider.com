CREATE TABLE "aave_reserve_samples" (
	"chain_id" integer NOT NULL,
	"asset" text NOT NULL,
	"hour" timestamp with time zone NOT NULL,
	"block_number" bigint NOT NULL,
	"supplied" double precision NOT NULL,
	"borrowed" double precision NOT NULL,
	"supply_apy" double precision NOT NULL,
	"borrow_apy" double precision NOT NULL,
	"price_usd" double precision,
	"utilization" double precision NOT NULL,
	CONSTRAINT "aave_reserve_samples_chain_id_asset_hour_pk" PRIMARY KEY("chain_id","asset","hour")
);
