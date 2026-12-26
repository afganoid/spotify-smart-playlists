create table if not exists public.smart_playlists (
  spotify_user_id text primary key,
  playlists jsonb not null default '[]'::jsonb
    check (jsonb_typeof(playlists) = 'array' and pg_column_size(playlists) < 500000),
  updated_at timestamptz not null default now()
);
alter table public.smart_playlists enable row level security;
revoke all on public.smart_playlists from anon, authenticated;
grant select, insert, update on public.smart_playlists to anon;
-- A request only reaches the row it names. This is not a login: knowing a Spotify user ID is enough.
drop policy if exists own_row on public.smart_playlists;
create policy own_row on public.smart_playlists to anon
  using (spotify_user_id = current_setting('request.headers', true)::json ->> 'x-spotify-user-id')
  with check (spotify_user_id = current_setting('request.headers', true)::json ->> 'x-spotify-user-id');
