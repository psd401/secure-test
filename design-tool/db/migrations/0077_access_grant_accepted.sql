-- A grant makes its holder a co-teacher only once they accept it. No backfill:
-- no holder of an existing grant has accepted one, so every grant starts pending.
ALTER TABLE "access_grants" ADD COLUMN "accepted_at" timestamp with time zone;
