ALTER TABLE "item_sets" ADD COLUMN "answer_sources" jsonb DEFAULT '[]'::jsonb NOT NULL;
