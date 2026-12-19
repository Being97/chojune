-- Run once in the Supabase SQL Editor before using the two-stage exam.
-- Existing records are preserved. Old completions are NOT fabricated as EDEN passes.
begin;

alter table public.escape_game_runs
  add column if not exists selection_completed_at timestamptz,
  add column if not exists leader_completed_at timestamptz;

create index if not exists escape_game_runs_selection_order_idx
  on public.escape_game_runs (project, selection_completed_at, id)
  where selection_completed_at is not null;

create index if not exists escape_game_runs_leader_order_idx
  on public.escape_game_runs (project, leader_completed_at, id)
  where leader_completed_at is not null;

commit;

notify pgrst, 'reload schema';
