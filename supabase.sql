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

-- =====================================================================
-- Mise à jour : notifications + agrandissement automatique du format
-- =====================================================================
create extension if not exists pg_net;
create extension if not exists pg_cron;

-- abonnements aux notifications (un par appareil)
create table if not exists push_subs (
  endpoint text primary key,
  user_id uuid not null references auth.users on delete cascade default auth.uid(),
  sub jsonb not null,
  created_at timestamptz default now()
);
alter table push_subs enable row level security;
create policy "abo perso lecture" on push_subs for select to authenticated using (user_id = auth.uid());
create policy "abo perso ajout" on push_subs for insert to authenticated with check (user_id = auth.uid());
create policy "abo perso maj" on push_subs for update to authenticated using (user_id = auth.uid());
create policy "abo perso suppression" on push_subs for delete to authenticated using (user_id = auth.uid());
grant select, insert, update, delete on push_subs to authenticated;

-- réglages privés (adresse de la fonction + secret), invisibles depuis l'appli
create table if not exists app_secrets (key text primary key, value text not null);
alter table app_secrets enable row level security;
revoke all on app_secrets from anon, authenticated;

create or replace function notify_edge(payload jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare u text; s text;
begin
  select value into u from app_secrets where key = 'fn_url';
  select value into s from app_secrets where key = 'notify_secret';
  if u is null then return; end if;
  perform net.http_post(url := u, body := payload,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-notify-secret', s));
end $$;
revoke execute on function notify_edge(jsonb) from public, anon, authenticated;

-- nouveau match -> notification à toute l'équipe
create or replace function on_match_created() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform notify_edge(jsonb_build_object('type', 'new_match', 'match_id', new.id));
  return new;
end $$;
drop trigger if exists trg_match_created on matches;
create trigger trg_match_created after insert on matches for each row execute function on_match_created();

-- quand des joueurs rejoignent : si le format est trop petit, on l'agrandit (jusqu'à 16 contre 16)
create or replace function on_wish_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare cnt int; cur int; want int; f text;
begin
  select count(*) into cnt from wishes where match_id = new.match_id and dispo;
  select split_part(formation, ' ', 1)::int into cur from matches where id = new.match_id;
  want := least(16, greatest(5, ceil(cnt / 2.0)::int));
  if want > cur then
    f := case when want = 11 then '11 contre 11 (4-4-2)' else want || ' contre ' || want end;
    update matches set formation = f, slots = '{}' where id = new.match_id;
    perform notify_edge(jsonb_build_object('type', 'format_grow', 'match_id', new.match_id));
  end if;
  return new;
end $$;
drop trigger if exists trg_wish_change on wishes;
create trigger trg_wish_change after insert or update on wishes for each row execute function on_wish_change();

-- rappels tous les jours à 17h UTC (18h l'hiver / 19h l'été en France) pour les matchs du lendemain
select cron.unschedule('rappels-veille') where exists (select 1 from cron.job where jobname = 'rappels-veille');
select cron.schedule('rappels-veille', '0 17 * * *', $$ select notify_edge('{"type":"reminders"}'::jsonb) $$);

-- =====================================================================
-- Mise à jour : invités (profil seulement pour un match)
-- =====================================================================
create table if not exists guests (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references matches on delete cascade,
  invited_by uuid not null references auth.users on delete cascade default auth.uid(),
  name text not null check (length(name) between 1 and 40),
  pos text default '',
  created_at timestamptz default now()
);
alter table guests enable row level security;
create policy "invités lecture" on guests for select to authenticated using (true);
create policy "invités ajout" on guests for insert to authenticated
  with check (invited_by = auth.uid() and exists (select 1 from wishes w where w.match_id = guests.match_id and w.user_id = auth.uid() and w.dispo));
create policy "invités suppression" on guests for delete to authenticated
  using (invited_by = auth.uid() or exists (select 1 from matches m where m.id = guests.match_id and (m.created_by = auth.uid() or auth.uid() = any(m.deputies))));
grant select, insert, delete on guests to authenticated;

-- l'agrandissement automatique compte maintenant les invités
create or replace function grow_match(mid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare cnt int; cur int; want int; f text;
begin
  select (select count(*) from wishes where match_id = mid and dispo) + (select count(*) from guests where match_id = mid) into cnt;
  select split_part(formation, ' ', 1)::int into cur from matches where id = mid;
  want := least(16, greatest(5, ceil(cnt / 2.0)::int));
  if want > cur then
    f := case when want = 11 then '11 contre 11 (4-4-2)' else want || ' contre ' || want end;
    update matches set formation = f, slots = '{}' where id = mid;
    perform notify_edge(jsonb_build_object('type', 'format_grow', 'match_id', mid));
  end if;
end $$;
revoke execute on function grow_match(uuid) from public, anon, authenticated;
create or replace function on_wish_change() returns trigger
language plpgsql security definer set search_path = public as $$
begin perform grow_match(new.match_id); return new; end $$;
drop trigger if exists trg_guest_added on guests;
create trigger trg_guest_added after insert on guests for each row execute function on_wish_change();

-- =====================================================================
-- Mise à jour : heure + lieu, votes fun après le match
-- =====================================================================
alter table matches add column if not exists time time;
alter table matches add column if not exists place text;

create table if not exists votes (
  match_id uuid references matches on delete cascade,
  voter uuid references auth.users on delete cascade default auth.uid(),
  category text not null,
  target uuid not null,
  primary key (match_id, voter, category)
);
alter table votes enable row level security;
create policy "votes lecture" on votes for select to authenticated using (true);
-- on vote seulement si on a participé au match, une fois le jour du match arrivé, et pas pour soi-même
create policy "votes ajout" on votes for insert to authenticated with check (
  voter = auth.uid() and target <> auth.uid()
  and exists (select 1 from wishes w where w.match_id = votes.match_id and w.user_id = auth.uid() and w.dispo)
  and exists (select 1 from matches m where m.id = votes.match_id and m.date <= current_date));
create policy "votes maj" on votes for update to authenticated using (voter = auth.uid()) with check (voter = auth.uid() and target <> auth.uid());
create policy "votes suppression" on votes for delete to authenticated using (voter = auth.uid());
grant select, insert, update, delete on votes to authenticated;

-- =====================================================================
-- Mise à jour : retard de dernière minute
-- =====================================================================
alter table wishes add column if not exists late int;

-- =====================================================================
-- Mise à jour : administrateurs
-- =====================================================================
alter table profiles add column if not exists is_admin boolean not null default false;
-- un membre ne peut modifier que ces colonnes de son profil (pas is_admin)
revoke update on profiles from authenticated;
grant update (name, main, secondary, traits, number, avatar) on profiles to authenticated;
-- le tout premier inscrit devient admin
update profiles set is_admin = true where id = (select id from profiles order by created_at limit 1);

-- =====================================================================
-- Mise à jour : annulation d'un match
-- =====================================================================
alter table matches add column if not exists cancelled boolean not null default false;
alter table matches add column if not exists cancel_reason text;

-- =====================================================================
-- Mise à jour : affinités (avec qui on aime jouer / contre qui)
-- =====================================================================
alter table profiles add column if not exists friends uuid[] not null default '{}';
alter table profiles add column if not exists rivals uuid[] not null default '{}';
grant update (friends, rivals) on profiles to authenticated;

-- =====================================================================
-- Mise à jour : effectif rapide (match fait au bord du terrain, visible par tous)
-- l'organisateur coche lui-même les présents
-- =====================================================================
alter table matches add column if not exists quick boolean not null default false;
alter table matches add column if not exists present uuid[] not null default '{}';

-- pas de notification "nouveau match" pour un effectif rapide
create or replace function on_match_created() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not new.quick then perform notify_edge(jsonb_build_object('type', 'new_match', 'match_id', new.id)); end if;
  return new;
end $$;

-- invités : aussi ajoutables par l'organisateur / un suppléant
drop policy if exists "invités ajout" on guests;
create policy "invités ajout" on guests for insert to authenticated with check (
  invited_by = auth.uid() and (
    exists (select 1 from wishes w where w.match_id = guests.match_id and w.user_id = auth.uid() and w.dispo)
    or exists (select 1 from matches m where m.id = guests.match_id and (m.created_by = auth.uid() or auth.uid() = any(m.deputies)))));

-- votes : les présents d'un effectif rapide peuvent voter aussi
drop policy if exists "votes ajout" on votes;
create policy "votes ajout" on votes for insert to authenticated with check (
  voter = auth.uid() and target <> auth.uid()
  and exists (select 1 from matches m where m.id = votes.match_id and m.date <= current_date
    and (auth.uid() = any(m.present) or exists (select 1 from wishes w where w.match_id = votes.match_id and w.user_id = auth.uid() and w.dispo))));

-- l'agrandissement automatique ne concerne pas les effectifs rapides (l'appli gère le format)
create or replace function grow_match(mid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare cnt int; cur int; want int; f text;
begin
  if (select quick from matches where id = mid) then return; end if;
  select (select count(*) from wishes where match_id = mid and dispo) + (select count(*) from guests where match_id = mid) into cnt;
  select split_part(formation, ' ', 1)::int into cur from matches where id = mid;
  want := least(16, greatest(5, ceil(cnt / 2.0)::int));
  if want > cur then
    f := case when want = 11 then '11 contre 11 (4-4-2)' else want || ' contre ' || want end;
    update matches set formation = f, slots = '{}' where id = mid;
    perform notify_edge(jsonb_build_object('type', 'format_grow', 'match_id', mid));
  end if;
end $$;

-- =====================================================================
-- Mise à jour : discussion sous les matchs + anniversaires
-- =====================================================================
create table if not exists messages (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references matches on delete cascade,
  user_id uuid not null references auth.users on delete cascade default auth.uid(),
  body text not null check (length(body) between 1 and 500),
  created_at timestamptz default now()
);
alter table messages enable row level security;
create policy "messages lecture" on messages for select to authenticated using (true);
create policy "messages ajout" on messages for insert to authenticated with check (user_id = auth.uid());
create policy "messages suppression" on messages for delete to authenticated using (
  user_id = auth.uid() or exists (select 1 from matches m where m.id = messages.match_id and (m.created_by = auth.uid() or auth.uid() = any(m.deputies))));
grant select, insert, delete on messages to authenticated;

alter table profiles add column if not exists birthday date;
grant update (birthday) on profiles to authenticated;

-- Mise à jour : anniversaires retirés
alter table profiles drop column if exists birthday;

-- =====================================================================
-- Mise à jour : pause / blessure
-- =====================================================================
alter table profiles add column if not exists pause_until date;
grant update (pause_until) on profiles to authenticated;

-- =====================================================================
-- Mise à jour : maillot virtuel
-- =====================================================================
alter table profiles add column if not exists jersey jsonb;
grant update (jersey) on profiles to authenticated;
