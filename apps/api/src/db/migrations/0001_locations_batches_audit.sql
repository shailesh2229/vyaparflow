CREATE TABLE "batches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"location_id" uuid NOT NULL,
	"code" text,
	"expiry_date" date,
	"quantity" numeric(14, 3) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "batch_not_negative" CHECK ("batches"."quantity" >= 0)
);
--> statement-breakpoint
CREATE TABLE "location_stock" (
	"org_id" uuid NOT NULL,
	"location_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"quantity" numeric(14, 3) DEFAULT 0 NOT NULL,
	CONSTRAINT "location_stock_location_id_product_id_pk" PRIMARY KEY("location_id","product_id"),
	CONSTRAINT "location_stock_not_negative" CHECK ("location_stock"."quantity" >= 0)
);
--> statement-breakpoint
CREATE TABLE "locations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"name" text NOT NULL,
	"address" text,
	"is_default" boolean DEFAULT false NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "locations_org_id_id" UNIQUE("org_id","id"),
	CONSTRAINT "locations_org_name" UNIQUE("org_id","name")
);
--> statement-breakpoint
CREATE TABLE "stock_transfers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"from_id" uuid NOT NULL,
	"to_id" uuid NOT NULL,
	"lines" jsonb NOT NULL,
	"note" text,
	"user_id" uuid,
	"idempotency_key" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stock_transfers_org_id_idempotency_key_unique" UNIQUE("org_id","idempotency_key")
);
--> statement-breakpoint
ALTER TABLE "audit_logs" ADD COLUMN "changes" jsonb;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "location_id" uuid;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "daily_email" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "track_batches" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "purchases" ADD COLUMN "location_id" uuid;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD COLUMN "location_id" uuid;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD COLUMN "batches" jsonb;--> statement-breakpoint
ALTER TABLE "batches" ADD CONSTRAINT "batches_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "batches" ADD CONSTRAINT "batches_org_id_location_id_locations_org_id_id_fk" FOREIGN KEY ("org_id","location_id") REFERENCES "public"."locations"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "batches" ADD CONSTRAINT "batches_org_id_product_id_products_org_id_id_fk" FOREIGN KEY ("org_id","product_id") REFERENCES "public"."products"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "location_stock" ADD CONSTRAINT "location_stock_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "location_stock" ADD CONSTRAINT "location_stock_org_id_location_id_locations_org_id_id_fk" FOREIGN KEY ("org_id","location_id") REFERENCES "public"."locations"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "location_stock" ADD CONSTRAINT "location_stock_org_id_product_id_products_org_id_id_fk" FOREIGN KEY ("org_id","product_id") REFERENCES "public"."products"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "locations" ADD CONSTRAINT "locations_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_transfers" ADD CONSTRAINT "stock_transfers_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_transfers" ADD CONSTRAINT "stock_transfers_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_transfers" ADD CONSTRAINT "stock_transfers_org_id_from_id_locations_org_id_id_fk" FOREIGN KEY ("org_id","from_id") REFERENCES "public"."locations"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_transfers" ADD CONSTRAINT "stock_transfers_org_id_to_id_locations_org_id_id_fk" FOREIGN KEY ("org_id","to_id") REFERENCES "public"."locations"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "batches_product_id_location_id_index" ON "batches" USING btree ("product_id","location_id");--> statement-breakpoint
CREATE INDEX "batches_org_id_expiry_date_index" ON "batches" USING btree ("org_id","expiry_date");--> statement-breakpoint
CREATE INDEX "location_stock_product_id_index" ON "location_stock" USING btree ("product_id");--> statement-breakpoint
CREATE UNIQUE INDEX "locations_one_default" ON "locations" USING btree ("org_id") WHERE "locations"."is_default";--> statement-breakpoint
CREATE INDEX "stock_transfers_org_id_created_at_index" ON "stock_transfers" USING btree ("org_id","created_at");--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_org_id_location_id_locations_org_id_id_fk" FOREIGN KEY ("org_id","location_id") REFERENCES "public"."locations"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchases" ADD CONSTRAINT "purchases_org_id_location_id_locations_org_id_id_fk" FOREIGN KEY ("org_id","location_id") REFERENCES "public"."locations"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_org_id_location_id_locations_org_id_id_fk" FOREIGN KEY ("org_id","location_id") REFERENCES "public"."locations"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "stock_movements_ref_id_index" ON "stock_movements" USING btree ("ref_id");--> statement-breakpoint
-- Existing businesses get one location that holds everything they already have.
INSERT INTO "locations" ("org_id", "name", "is_default", "created_at") SELECT "id", 'Main shop', true, "created_at" FROM "organizations";--> statement-breakpoint
INSERT INTO "location_stock" ("org_id", "location_id", "product_id", "quantity") SELECT p."org_id", l."id", p."id", p."stock" FROM "products" p JOIN "locations" l ON l."org_id" = p."org_id";--> statement-breakpoint
UPDATE "invoices" x SET "location_id" = l."id" FROM "locations" l WHERE l."org_id" = x."org_id";--> statement-breakpoint
ALTER TABLE "invoices" ALTER COLUMN "location_id" SET NOT NULL;--> statement-breakpoint
UPDATE "purchases" x SET "location_id" = l."id" FROM "locations" l WHERE l."org_id" = x."org_id";--> statement-breakpoint
ALTER TABLE "purchases" ALTER COLUMN "location_id" SET NOT NULL;--> statement-breakpoint
UPDATE "stock_movements" x SET "location_id" = l."id" FROM "locations" l WHERE l."org_id" = x."org_id";--> statement-breakpoint
ALTER TABLE "stock_movements" ALTER COLUMN "location_id" SET NOT NULL;--> statement-breakpoint
-- The activity log can be added to, never rewritten. Depth 1 is a direct statement; removing a whole business still cascades.
CREATE FUNCTION "audit_logs_append_only"() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF pg_trigger_depth() = 1 THEN RAISE EXCEPTION 'audit_logs is append-only'; END IF; IF TG_OP = 'DELETE' THEN RETURN OLD; END IF; RETURN NEW; END $$;--> statement-breakpoint
CREATE TRIGGER "audit_logs_append_only" BEFORE UPDATE OR DELETE ON "audit_logs" FOR EACH ROW EXECUTE FUNCTION "audit_logs_append_only"();
