CREATE TABLE "quiz_answer_groups" (
	"id" serial PRIMARY KEY NOT NULL,
	"quiz_id" integer NOT NULL,
	"position" integer NOT NULL,
	"series_id" integer,
	"include_descendants" boolean DEFAULT true NOT NULL,
	CONSTRAINT "quiz_answer_groups_quiz_id_position_unique" UNIQUE("quiz_id","position"),
	CONSTRAINT "quiz_answer_groups_quiz_id_id_unique" UNIQUE("quiz_id","id")
);
--> statement-breakpoint
CREATE TABLE "quiz_answer_options" (
	"quiz_id" integer NOT NULL,
	"group_id" integer NOT NULL,
	"media_item_id" integer NOT NULL,
	"position" integer NOT NULL,
	CONSTRAINT "quiz_answer_options_quiz_id_media_item_id_pk" PRIMARY KEY("quiz_id","media_item_id"),
	CONSTRAINT "quiz_answer_options_quiz_id_group_id_position_unique" UNIQUE("quiz_id","group_id","position")
);
--> statement-breakpoint
CREATE TABLE "quiz_participant_answers" (
	"quiz_id" integer NOT NULL,
	"author_id" integer NOT NULL,
	"group_id" integer NOT NULL,
	"media_item_id" integer NOT NULL,
	"guessed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "quiz_participant_answers_quiz_id_author_id_group_id_pk" PRIMARY KEY("quiz_id","author_id","group_id")
);
--> statement-breakpoint
ALTER TABLE "quiz_participants" DROP CONSTRAINT "quiz_participants_awarded_points_check";--> statement-breakpoint
ALTER TABLE "quiz_participants" DROP CONSTRAINT "quiz_participants_outcome_check";--> statement-breakpoint
ALTER TABLE "quiz_participants" DROP CONSTRAINT "quiz_participants_attempt_state_check";--> statement-breakpoint
ALTER TABLE "quizzes" DROP CONSTRAINT "quizzes_type_check";--> statement-breakpoint
ALTER TABLE "quizzes" DROP CONSTRAINT "quizzes_config_check";--> statement-breakpoint
ALTER TABLE "quizzes" DROP CONSTRAINT "quizzes_attempt_limit_check";--> statement-breakpoint
ALTER TABLE "quizzes" ALTER COLUMN "answer_media_item_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "quiz_answer_groups" ADD CONSTRAINT "quiz_answer_groups_quiz_id_quizzes_id_fk" FOREIGN KEY ("quiz_id") REFERENCES "public"."quizzes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quiz_answer_groups" ADD CONSTRAINT "quiz_answer_groups_series_id_franchises_id_fk" FOREIGN KEY ("series_id") REFERENCES "public"."franchises"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quiz_answer_options" ADD CONSTRAINT "quiz_answer_options_media_item_id_media_items_id_fk" FOREIGN KEY ("media_item_id") REFERENCES "public"."media_items"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quiz_answer_options" ADD CONSTRAINT "quiz_options_group_fk" FOREIGN KEY ("quiz_id","group_id") REFERENCES "public"."quiz_answer_groups"("quiz_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quiz_participant_answers" ADD CONSTRAINT "quiz_answers_participant_fk" FOREIGN KEY ("quiz_id","author_id") REFERENCES "public"."quiz_participants"("quiz_id","author_id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quiz_participant_answers" ADD CONSTRAINT "quiz_answers_option_fk" FOREIGN KEY ("quiz_id","media_item_id") REFERENCES "public"."quiz_answer_options"("quiz_id","media_item_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "quiz_answer_groups_series_idx" ON "quiz_answer_groups" USING btree ("series_id");--> statement-breakpoint
CREATE INDEX "quiz_answer_options_entry_idx" ON "quiz_answer_options" USING btree ("media_item_id");--> statement-breakpoint
CREATE INDEX "quiz_participant_answers_order_idx" ON "quiz_participant_answers" USING btree ("quiz_id","author_id","guessed_at","group_id");--> statement-breakpoint
CREATE INDEX "quiz_pending_guess_all_idx" ON "quiz_participants" USING btree ("quiz_id","author_id") WHERE "quiz_participants"."outcome" is null and "quiz_participants"."mechanic_state" ? 'points';--> statement-breakpoint
ALTER TABLE "quiz_participants" ADD CONSTRAINT "quiz_participants_awarded_points_check" CHECK ("quiz_participants"."awarded_points" is null or ("quiz_participants"."awarded_points" >= 0 and (coalesce("quiz_participants"."mechanic_state" ? 'points', false) or "quiz_participants"."awarded_points" <= 10)));--> statement-breakpoint
ALTER TABLE "quiz_participants" ADD CONSTRAINT "quiz_participants_outcome_check" CHECK ("quiz_participants"."outcome" is null or "quiz_participants"."outcome" in ('correct', 'exhausted', 'partial'));--> statement-breakpoint
ALTER TABLE "quiz_participants" ADD CONSTRAINT "quiz_participants_attempt_state_check" CHECK (case when coalesce("quiz_participants"."mechanic_state" ? 'points', false) then "quiz_participants"."attempts_remaining" = 0 and ("quiz_participants"."outcome" is null or "quiz_participants"."outcome" in ('correct','partial')) else ("quiz_participants"."outcome" is null and "quiz_participants"."attempts_remaining" > 0) or "quiz_participants"."outcome" = 'correct' or ("quiz_participants"."outcome" = 'exhausted' and "quiz_participants"."attempts_remaining" = 0) end);--> statement-breakpoint
ALTER TABLE "quizzes" ADD CONSTRAINT "quizzes_answer_kind_check" CHECK (("quizzes"."type" = 'guess-all') = ("quizzes"."answer_media_item_id" is null));--> statement-breakpoint
ALTER TABLE "quizzes" ADD CONSTRAINT "quizzes_type_check" CHECK ("quizzes"."type" in ('classic', 'mosaic', 'guess-all'));--> statement-breakpoint
ALTER TABLE "quizzes" ADD CONSTRAINT "quizzes_config_check" CHECK ("quizzes"."config_version" = 1 and (("quizzes"."type" = 'guess-all' and "quizzes"."config" is not null and "quizzes"."config" ? 'showTotal' and jsonb_typeof("quizzes"."config"->'showTotal') = 'boolean') or ("quizzes"."type" = 'classic' and "quizzes"."config" is null) or ("quizzes"."type" = 'mosaic' and "quizzes"."config" is not null and "quizzes"."config" ? 'seed' and jsonb_typeof("quizzes"."config"->'seed') = 'number' and ("quizzes"."config"->>'seed')::numeric between 0 and 4294967295 and ("quizzes"."config"->>'seed')::numeric = trunc(("quizzes"."config"->>'seed')::numeric) and "quizzes"."image_object_key" is not null and "quizzes"."attempt_limit" between 1 and 10)));--> statement-breakpoint
ALTER TABLE "quizzes" ADD CONSTRAINT "quizzes_attempt_limit_check" CHECK (case when "quizzes"."type" = 'guess-all' then "quizzes"."attempt_limit" >= 2 else "quizzes"."attempt_limit" between 1 and 10 end);
--> statement-breakpoint
INSERT INTO jobs(code, type, cron_expression, next_run_at)
VALUES ('quiz-finalize-guess-all', 'quiz.finalize-guess-all', '* * * * *', now());
