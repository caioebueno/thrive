-- Sign-up now starts with "Your business", then Connect Facebook.
ALTER TABLE "User" ALTER COLUMN "step" SET DEFAULT 'business';

-- Under the old order nobody on Connect or Pick had done "Your business" yet, so they start there.
UPDATE "User" SET "step" = 'business' WHERE "step" IN ('connect_facebook', 'pick_assets');
