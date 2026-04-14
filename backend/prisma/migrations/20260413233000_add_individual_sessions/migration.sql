-- Add individual session metadata
ALTER TABLE "QuizSession" ADD COLUMN "mode" TEXT NOT NULL DEFAULT 'live';
ALTER TABLE "QuizSession" ADD COLUMN "expiresAt" DATETIME;

CREATE INDEX "QuizSession_organizerId_mode_status_idx"
  ON "QuizSession"("organizerId", "mode", "status");
