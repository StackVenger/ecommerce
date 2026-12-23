-- Coupon dates were saved as midnight UTC (6 AM in Bangladesh), so a coupon
-- stopped working at the start of its last day. Make them whole Bangladesh
-- days: from 00:00 on the first day to 23:59:59.999 on the last.
UPDATE "coupons" SET "startsAt" = "startsAt" - INTERVAL '6 hours'
WHERE "startsAt"::time = '00:00:00';
UPDATE "coupons" SET "expiresAt" = "expiresAt" + INTERVAL '17 hours 59 minutes 59.999 seconds'
WHERE "expiresAt"::time = '00:00:00';
