-- Add selection mode and max allowed selections per question
ALTER TABLE "Question" ADD COLUMN "selectionType" TEXT NOT NULL DEFAULT 'single';
ALTER TABLE "Question" ADD COLUMN "maxSelections" INTEGER;

-- Add per-option points (used by multiple choice scoring)
ALTER TABLE "AnswerOption" ADD COLUMN "points" INTEGER NOT NULL DEFAULT 0;
