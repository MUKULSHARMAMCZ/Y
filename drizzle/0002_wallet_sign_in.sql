CREATE TABLE "banned_wallets" (
	"wallet_address" text PRIMARY KEY NOT NULL,
	"reason" text NOT NULL,
	"safety_case_id" uuid,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "wallet_challenges" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"wallet_address" text NOT NULL,
	"message" text NOT NULL,
	"expires_at" timestamp NOT NULL,
	"verified_at" timestamp,
	"registration_token_hash" text,
	"consumed_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "wallet_challenges_registration_token_hash_unique" UNIQUE("registration_token_hash")
);
--> statement-breakpoint
ALTER TABLE "users" ALTER COLUMN "phone_hash" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ALTER COLUMN "phone_masked" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ALTER COLUMN "phone_verified_at" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "wallet_address" text;--> statement-breakpoint
CREATE INDEX "idx_wallet_challenges_expires" ON "wallet_challenges" USING btree ("expires_at");--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_wallet_address_unique" UNIQUE("wallet_address");