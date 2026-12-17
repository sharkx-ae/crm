CREATE TYPE "public"."tour_status" AS ENUM('in_progress', 'completed', 'skipped');--> statement-breakpoint
CREATE TABLE "user_tour_state" (
	"user_id" uuid NOT NULL,
	"tour_id" text NOT NULL,
	"version" integer NOT NULL,
	"status" "tour_status" NOT NULL,
	"step_index" integer NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_tour_state_user_id_tour_id_pk" PRIMARY KEY("user_id","tour_id")
);
--> statement-breakpoint
ALTER TABLE "user_tour_state" ADD CONSTRAINT "user_tour_state_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
-- People who already have an account are not interrupted. Users created after this have no row, so the tour starts.
INSERT INTO user_tour_state (user_id, tour_id, version, status, step_index, started_at, updated_at, finished_at)
SELECT id, 'welcome', 1, 'skipped', 0, now(), now(), now() FROM users;
--> statement-breakpoint
-- Own row only. Not a tenant table: there is no project_id. Reset uses the system role.
ALTER TABLE user_tour_state ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE user_tour_state FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY user_tour_own ON user_tour_state FOR ALL TO app_user
  USING (user_id = app_user_id())
  WITH CHECK (user_id = app_user_id());
--> statement-breakpoint
CREATE POLICY user_tour_system ON user_tour_state FOR ALL TO app_system
  USING (true) WITH CHECK (true);
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON user_tour_state TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON user_tour_state TO app_system;