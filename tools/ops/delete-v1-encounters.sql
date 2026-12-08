-- One-off: delete every encounter saved in the v1 document format (spec 2026-12-08, encounter redesign).
--
-- IRREVERSIBLE. Run only after the user has confirmed THIS environment (local and production are asked
-- separately). Run it BEFORE deploying encounter v2: the API reads v2 only, and a leftover v1 row makes
-- GET /api/encounters (the list) answer `encounter_migration_failed` for that user.
--
-- Usage (psql): psql "<connection string>" -v ON_ERROR_STOP=1 -f tools/ops/delete-v1-encounters.sql
-- Dry run: replace the final COMMIT with ROLLBACK; the SELECT still reports how many rows would go.

BEGIN;

SELECT count(*) AS v1_encounters_to_delete FROM "Encounters" WHERE "SchemaVersion" = 1;

DELETE FROM "Encounters" WHERE "SchemaVersion" = 1;

COMMIT;
