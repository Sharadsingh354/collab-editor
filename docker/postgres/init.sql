-- Runs once, when the pgdata volume is first created (`pnpm db:reset` re-runs it).
CREATE DATABASE collab_test OWNER collab;
-- Created on demand by the end-to-end suite too, so older volumes work without a reset.
CREATE DATABASE collab_e2e OWNER collab;
