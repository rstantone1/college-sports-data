-- The weekly self-check: one row per sport per check, whether or not the settings changed.
create table if not exists model_reviews (
  sport_id text not null,
  checked_at timestamptz not null,
  adopted boolean not null default false,
  in_use jsonb not null,
  candidate jsonb not null,
  judged jsonb not null,
  reasons text[] not null default '{}',
  drift boolean not null default false,
  primary key (sport_id, checked_at)
);
alter table model_reviews enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where tablename = 'model_reviews' and policyname = 'public_read') then
    create policy public_read on model_reviews for select using (true);
  end if;
end $$;
grant select on model_reviews to anon, authenticated;
