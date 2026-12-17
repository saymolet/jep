-- Feature 30 (SIGame packs):
-- host_answer: the pack's short right answer, shown to the room's host
--   only, when the answer players see is the pack's "complex answer" (the
--   content after the answer marker). null = none.
-- for_all: a "question for everyone" (SIGame forAll): every player writes
--   an answer. Played like a long-form clue. null/false = no.
-- Additive and nullable: existing rows and older app versions are
-- unaffected; the clues table's existing policies cover the new columns.
alter table "public"."clues"
add column "host_answer" text,
add column "for_all" boolean;
