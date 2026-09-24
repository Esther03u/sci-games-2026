-- ============================================================================
-- 013_pin_encrypted.sql — Sci Games 2026
--
-- Admins asked to see a referee PIN again after creating it (plan
-- docs/plans/2026-09-24-pin-reveal.md). `pin_hash` (bcrypt) cannot be turned
-- back into the number, so keep an AES-256-GCM copy next to it. The key is in
-- the app env (PIN_ENCRYPTION_KEY), not here: this column alone reveals
-- nothing. PIN login still checks `pin_hash` only.
--
-- Only the service role reads it (POST /api/admin/pins/[id]/reveal, which
-- writes a `reveal_pin` audit row); the list API never selects it.
-- PINs created before this migration keep NULL and cannot be shown again.
--
-- Apply before deploying the code that writes the column.
-- Additive, idempotent.
-- ============================================================================

ALTER TABLE sport_pins ADD COLUMN IF NOT EXISTS pin_encrypted text;
