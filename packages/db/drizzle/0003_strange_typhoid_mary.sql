CREATE TABLE "vault_tvl_daily" (
	"provider" text NOT NULL,
	"chain_id" integer NOT NULL,
	"vault" text NOT NULL,
	"day" date NOT NULL,
	"block_number" bigint NOT NULL,
	"total_assets" numeric NOT NULL,
	"asset" text NOT NULL,
	"asset_decimals" integer NOT NULL,
	CONSTRAINT "vault_tvl_daily_provider_chain_id_vault_day_pk" PRIMARY KEY("provider","chain_id","vault","day")
);
