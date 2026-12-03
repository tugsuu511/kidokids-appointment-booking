-- Services no longer have a duration; new bookings use the default slot length.
-- Existing appointments keep their own start and end times.
ALTER TABLE "Service" DROP COLUMN "durationMin";
