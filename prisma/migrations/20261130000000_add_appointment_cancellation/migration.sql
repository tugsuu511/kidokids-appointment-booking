-- Additive only: existing rows keep NULL, and earlier cancellations have no recorded reason.
ALTER TABLE "Appointment" ADD COLUMN "cancellationReason" TEXT;
ALTER TABLE "Appointment" ADD COLUMN "cancelledAt" TIMESTAMP(3);
