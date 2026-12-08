-- One-off: delete every encounter saved in the v1 document format (spec 2026-12-08, encounter redesign).
--
-- IRREVERSIBLE. Run only after the user has confirmed THIS environment (local and production are asked
-- separately). Run it right AFTER the encounter v2 deploy, once nothing can write v1 any more (the old app
-- keeps writing v1 rows until v2 is live). The API reads v2 only: a leftover v1 row makes that user's
-- GET /api/encounters answer `encounter_migration_failed` until this runs, so run it promptly.
-- The `PlayersRollInitiative` EF migration (`dotnet ef database update --context AppDbContext`) must be
-- applied before the new build serves traffic (AD-15).
--
-- Usage (psql): psql "<connection string>" -v ON_ERROR_STOP=1 -f tools/ops/delete-v1-encounters.sql
-- Dry run: replace the final COMMIT with ROLLBACK; the SELECT still reports how many rows would go.

BEGIN;

SELECT count(*) AS v1_encounters_to_delete FROM "Encounters" WHERE "SchemaVersion" = 1;

DELETE FROM "Encounters" WHERE "SchemaVersion" = 1;

COMMIT;
