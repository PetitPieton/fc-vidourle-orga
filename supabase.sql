-- À coller dans Supabase > SQL Editor > New query, puis "Run"

create table if not exists profiles (
  id uuid primary key references auth.users on delete cascade,
  name text not null,
  main text not null,
  secondary text[] not null default '{}',
  traits jsonb not null default '{}',
  created_at timestamptz default now()
);

create table if not exists matches (
  id uuid primary key default gen_random_uuid(),
  date date not null,
  opp text default '',
  formation text not null,
  slots uuid[] not null default '{}',
  created_by uuid references auth.users default auth.uid(),
  created_at timestamptz default now()
);

create table if not exists wishes (
  match_id uuid references matches on delete cascade,
  user_id uuid references auth.users on delete cascade default auth.uid(),
  dispo boolean not null default true,
  pos text default '',
  primary key (match_id, user_id)
);

alter table profiles enable row level security;
alter table matches enable row level security;
alter table wishes enable row level security;

-- Tous les membres connectés voient tout
create policy "lecture profils" on profiles for select to authenticated using (true);
create policy "lecture matchs" on matches for select to authenticated using (true);
create policy "lecture souhaits" on wishes for select to authenticated using (true);

-- Chacun ne modifie que son propre profil et ses propres souhaits
create policy "profil perso insert" on profiles for insert to authenticated with check (id = auth.uid());
create policy "profil perso update" on profiles for update to authenticated using (id = auth.uid());
create policy "souhait perso insert" on wishes for insert to authenticated with check (user_id = auth.uid());
create policy "souhait perso update" on wishes for update to authenticated using (user_id = auth.uid());

-- Les compositions sont gérées par toute l'équipe
create policy "matchs insert" on matches for insert to authenticated with check (true);
create policy "matchs update" on matches for update to authenticated using (true);
create policy "matchs delete" on matches for delete to authenticated using (true);

-- Droits d'accès aux tables pour les membres connectés (les règles ci-dessus filtrent ensuite)
grant select, insert, update on profiles to authenticated;
grant select, insert, update, delete on matches to authenticated;
grant select, insert, update on wishes to authenticated;

-- Mise à jour : numéro de maillot + photo de profil
alter table profiles add column if not exists number int;
alter table profiles add column if not exists avatar text;

-- Mise à jour : seuls le créateur et ses 2 suppléants gèrent un match
alter table matches add column if not exists deputies uuid[] not null default '{}';
drop policy if exists "matchs insert" on matches;
drop policy if exists "matchs update" on matches;
drop policy if exists "matchs delete" on matches;
create policy "matchs insert" on matches for insert to authenticated with check (created_by = auth.uid());
create policy "matchs update" on matches for update to authenticated using (created_by = auth.uid() or auth.uid() = any(deputies));
create policy "matchs delete" on matches for delete to authenticated using (created_by = auth.uid() or auth.uid() = any(deputies));

-- Mise à jour : chasubles
alter table matches add column if not exists bibs text;
alter table matches add column if not exists bibs_by uuid references auth.users;

-- Mise à jour : galerie photos (stockage Supabase privé)
insert into storage.buckets (id, name, public) values ('photos', 'photos', false) on conflict (id) do nothing;
create policy "photos lecture" on storage.objects for select to authenticated using (bucket_id = 'photos');
create policy "photos ajout" on storage.objects for insert to authenticated with check (bucket_id = 'photos');
create policy "photos suppression perso" on storage.objects for delete to authenticated using (bucket_id = 'photos' and owner = auth.uid());

-- Mise à jour : anti-pause (appelé tous les 3 jours par GitHub, ne lit aucune donnée)
create or replace function public.ping() returns int language sql as 'select 1';
grant execute on function public.ping() to anon;
