-- Initial seed: SUPERADMIN role + superadmin user.
-- Run once on a fresh database, after `npx prisma migrate deploy`.
-- Safe to re-run: existing rows are updated, not duplicated.
--
-- Login:    superadmin@dcc.com / 123456
-- The password is stored as a bcrypt hash (cost 10), which is what
-- authController.adminLogin checks with bcrypt.compare.
-- Change this password before using it on a shared or production database.

BEGIN;

-- 1. SUPERADMIN role (same permissions as src/services/superadminBootstrap.js)
INSERT INTO "AdminRole" ("name", "description", "permissions", "active", "updatedAt")
VALUES (
  'SUPERADMIN',
  'System superadmin with full access',
  ARRAY[
    '*'
  ],
  true,
  CURRENT_TIMESTAMP
)
ON CONFLICT ("name") DO UPDATE
SET "permissions" = EXCLUDED."permissions",
    "active"      = true,
    "updatedAt"   = CURRENT_TIMESTAMP;

-- 2. Superadmin user (password: 123456)
INSERT INTO "User" ("name", "email", "password", "role", "roleId", "disabled")
VALUES (
  'Super Admin',
  'superadmin@dcc.com',
  '$2b$10$mPJOUcwgMTErd9w68/9VKe2DmewptHCEU63ldmr7NJWZ.T8pzt/Dm',
  'superadmin',
  (SELECT "id" FROM "AdminRole" WHERE "name" = 'SUPERADMIN'),
  false
)
ON CONFLICT ("email") DO UPDATE
SET "password" = EXCLUDED."password",
    "role"     = 'superadmin',
    "roleId"   = EXCLUDED."roleId",
    "disabled" = false;

COMMIT;
