ALTER TYPE "public"."case_note_type" ADD VALUE 'member_reply' BEFORE 'system';--> statement-breakpoint
ALTER TABLE "case_notes" ADD COLUMN "idempotency_key" text;--> statement-breakpoint
CREATE UNIQUE INDEX "case_notes_idempotency_key" ON "case_notes" USING btree ("case_id","idempotency_key");