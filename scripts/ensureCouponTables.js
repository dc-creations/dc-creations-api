/**
 * Ensures Coupon tables exist when migrate deploy is blocked by an older failed migration.
 * Safe to run multiple times (uses IF NOT EXISTS / ON CONFLICT).
 *
 * Usage: node scripts/ensureCouponTables.js
 */
const path = require("path");
require("dotenv").config({ path: path.join(__dirname, "..", ".env") });

const prisma = require("../src/config/prisma");

async function tableExists(name) {
  const rows = await prisma.$queryRawUnsafe(
    `SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = $1 LIMIT 1`,
    name
  );
  return Array.isArray(rows) && rows.length > 0;
}

async function main() {
  const hasCoupon = await tableExists("Coupon");
  const hasRedemption = await tableExists("CouponRedemption");

  if (hasCoupon && hasRedemption) {
    console.log("Coupon tables already exist.");
    return;
  }

  console.log("Creating coupon tables…");

  await prisma.$executeRawUnsafe(`
    ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "subtotal" DOUBLE PRECISION NOT NULL DEFAULT 0;
    ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "discountAmount" DOUBLE PRECISION NOT NULL DEFAULT 0;
    ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "couponCode" TEXT;
    ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "couponId" INTEGER;
  `);

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "Coupon" (
      "id" SERIAL NOT NULL,
      "name" TEXT NOT NULL,
      "code" TEXT NOT NULL,
      "type" TEXT NOT NULL,
      "value" DOUBLE PRECISION NOT NULL,
      "minOrder" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "usageLimit" INTEGER,
      "usedCount" INTEGER NOT NULL DEFAULT 0,
      "expiry" TIMESTAMP(3),
      "active" BOOLEAN NOT NULL DEFAULT true,
      "oncePerUser" BOOLEAN NOT NULL DEFAULT true,
      "excludeBulkOrders" BOOLEAN NOT NULL DEFAULT true,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "Coupon_pkey" PRIMARY KEY ("id")
    );
  `);

  await prisma.$executeRawUnsafe(`
    CREATE UNIQUE INDEX IF NOT EXISTS "Coupon_code_key" ON "Coupon"("code");
  `);

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "CouponRedemption" (
      "id" SERIAL NOT NULL,
      "couponId" INTEGER NOT NULL,
      "userId" INTEGER NOT NULL,
      "orderId" INTEGER NOT NULL,
      "amount" DOUBLE PRECISION NOT NULL,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "CouponRedemption_pkey" PRIMARY KEY ("id")
    );
  `);

  await prisma.$executeRawUnsafe(`
    CREATE UNIQUE INDEX IF NOT EXISTS "CouponRedemption_orderId_key" ON "CouponRedemption"("orderId");
    CREATE INDEX IF NOT EXISTS "CouponRedemption_couponId_userId_idx" ON "CouponRedemption"("couponId", "userId");
  `);

  await prisma.$executeRawUnsafe(`
    DO $$ BEGIN
      ALTER TABLE "Order" ADD CONSTRAINT "Order_couponId_fkey"
        FOREIGN KEY ("couponId") REFERENCES "Coupon"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$;
  `);

  await prisma.$executeRawUnsafe(`
    DO $$ BEGIN
      ALTER TABLE "CouponRedemption" ADD CONSTRAINT "CouponRedemption_couponId_fkey"
        FOREIGN KEY ("couponId") REFERENCES "Coupon"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$;
  `);

  await prisma.$executeRawUnsafe(`
    DO $$ BEGIN
      ALTER TABLE "CouponRedemption" ADD CONSTRAINT "CouponRedemption_userId_fkey"
        FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$;
  `);

  await prisma.$executeRawUnsafe(`
    DO $$ BEGIN
      ALTER TABLE "CouponRedemption" ADD CONSTRAINT "CouponRedemption_orderId_fkey"
        FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$;
  `);

  await prisma.$executeRawUnsafe(`
    INSERT INTO "Coupon" ("name", "code", "type", "value", "minOrder", "usageLimit", "usedCount", "expiry", "active", "oncePerUser", "excludeBulkOrders", "updatedAt")
    VALUES ('First Time Customer', 'DCFIRST', 'flat', 200, 1000, 100000, 0, '2050-01-01 00:00:00', true, true, true, CURRENT_TIMESTAMP)
    ON CONFLICT ("code") DO NOTHING;
  `);

  console.log("Coupon tables ready.");
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
