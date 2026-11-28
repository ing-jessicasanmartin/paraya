-- ParaYA: salas privadas con PIN y estado sincronizado.
-- Ejecutar una vez en Supabase > SQL Editor.

create extension if not exists pgcrypto with schema extensions;

create table if not exists public.game_rooms (
  id uuid primary key default gen_random_uuid(),
  pin text not null unique,
  room_name text not null,
  host_user_id uuid not null references auth.users(id) on delete cascade,
  game_state jsonb not null default '{"phase":"lobby","roundNumber":1,"rounds":[]}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.game_players (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.game_rooms(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 24),
  is_host boolean not null default false,
  joined_at timestamptz not null default now(),
  unique (room_id, user_id)
);

create table if not exists public.game_answers (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.game_rooms(id) on delete cascade,
  round_number integer not null check (round_number between 1 and 10),
  player_id uuid not null references public.game_players(id) on delete cascade,
  category_id text not null,
  answer text not null default '',
  decision text not null default 'approved' check (decision in ('approved', 'vetoed', 'duplicate')),
  updated_at timestamptz not null default now(),
  unique (room_id, round_number, player_id, category_id)
);

create index if not exists game_players_room_idx on public.game_players(room_id);
create index if not exists game_answers_room_round_idx on public.game_answers(room_id, round_number);

alter table public.game_rooms enable row level security;
alter table public.game_players enable row level security;
alter table public.game_answers enable row level security;

create or replace function public.is_game_room_member(p_room_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.game_players p where p.room_id = p_room_id and p.user_id = auth.uid());
$$;

create or replace function public.is_game_room_host(p_room_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.game_rooms r where r.id = p_room_id and r.host_user_id = auth.uid());
$$;

drop policy if exists "Room members can read their room" on public.game_rooms;
create policy "Room members can read their room" on public.game_rooms
  for select to authenticated using (public.is_game_room_member(id));

drop policy if exists "Room members can read the roster" on public.game_players;
create policy "Room members can read the roster" on public.game_players
  for select to authenticated using (public.is_game_room_member(room_id));

drop policy if exists "Players read own answers and room answers after stop" on public.game_answers;
create policy "Players read own answers and room answers after stop" on public.game_answers
  for select to authenticated using (
    exists (select 1 from public.game_players p where p.id = game_answers.player_id and p.user_id = (select auth.uid()))
    or exists (
      select 1 from public.game_rooms r
      where r.id = game_answers.room_id
        and public.is_game_room_member(r.id)
        and r.game_state->>'phase' in ('review', 'results', 'podium')
    )
  );

grant select on public.game_rooms, public.game_players, public.game_answers to authenticated;
grant execute on function public.is_game_room_member(uuid) to authenticated;
grant execute on function public.is_game_room_host(uuid) to authenticated;

create or replace function public.create_game_room(p_room_name text, p_player_name text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_room public.game_rooms;
  v_player public.game_players;
  v_pin text;
begin
  if auth.uid() is null then raise exception 'Debes iniciar una sesión para crear una sala.'; end if;
  if nullif(trim(p_player_name), '') is null then raise exception 'Escribe tu nombre.'; end if;
  loop
    v_pin := upper(substr(encode(gen_random_bytes(8), 'hex'), 1, 6));
    exit when not exists (select 1 from public.game_rooms where pin = v_pin);
  end loop;
  insert into public.game_rooms(pin, room_name, host_user_id)
    values (v_pin, left(trim(coalesce(nullif(p_room_name, ''), 'Sala ParaYA')), 32), auth.uid()) returning * into v_room;
  insert into public.game_players(room_id, user_id, display_name, is_host)
    values (v_room.id, auth.uid(), left(trim(p_player_name), 24), true) returning * into v_player;
  return jsonb_build_object('room', to_jsonb(v_room), 'player', to_jsonb(v_player));
end;
$$;

create or replace function public.join_game_room(p_pin text, p_player_name text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_room public.game_rooms;
  v_player public.game_players;
begin
  if auth.uid() is null then raise exception 'Debes iniciar una sesión para unirte.'; end if;
  if nullif(trim(p_player_name), '') is null then raise exception 'Escribe tu nombre.'; end if;
  select * into v_room from public.game_rooms where pin = upper(trim(p_pin)) for update;
  if not found then raise exception 'No encontramos una sala con ese PIN.'; end if;
  if v_room.game_state->>'phase' in ('podium', 'cancelled') then raise exception 'La sala ya está cerrada y no acepta nuevos jugadores.'; end if;
  if (select count(*) from public.game_players where room_id = v_room.id) >= 20
    and not exists (select 1 from public.game_players where room_id = v_room.id and user_id = auth.uid()) then
    raise exception 'La sala llegó al máximo de 20 jugadores.';
  end if;
  if exists (select 1 from public.game_players where room_id = v_room.id and lower(display_name) = lower(trim(p_player_name)) and user_id <> auth.uid()) then
    raise exception 'Ya hay un jugador con ese nombre en la sala.';
  end if;
  insert into public.game_players(room_id, user_id, display_name, is_host)
    values (v_room.id, auth.uid(), left(trim(p_player_name), 24), false)
    on conflict (room_id, user_id) do update set display_name = excluded.display_name
    returning * into v_player;
  return jsonb_build_object('room', to_jsonb(v_room), 'player', to_jsonb(v_player));
end;
$$;

create or replace function public.leave_game_room(p_room_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_room public.game_rooms;
  v_player public.game_players;
  v_next_host public.game_players;
begin
  if auth.uid() is null then raise exception 'Debes iniciar una sesión para salir de la sala.'; end if;
  select * into v_room from public.game_rooms where id = p_room_id for update;
  if not found then return; end if;
  select * into v_player from public.game_players where room_id = p_room_id and user_id = auth.uid() for update;
  if not found then return; end if;

  if v_room.host_user_id = auth.uid() then
    select * into v_next_host from public.game_players
      where room_id = p_room_id and id <> v_player.id
      order by joined_at, id
      limit 1 for update;
    if not found then
      delete from public.game_rooms where id = p_room_id;
      return;
    end if;
    delete from public.game_players where id = v_player.id;
    update public.game_players set is_host = (id = v_next_host.id) where room_id = p_room_id;
    update public.game_rooms set host_user_id = v_next_host.user_id, updated_at = now() where id = p_room_id;
  else
    delete from public.game_players where id = v_player.id;
  end if;
end;
$$;

create or replace function public.cancel_game_room(p_room_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.game_rooms
    set game_state = jsonb_set(game_state, '{phase}', '"cancelled"'::jsonb), updated_at = now()
    where id = p_room_id and host_user_id = auth.uid()
      and game_state->>'phase' not in ('podium', 'cancelled');
  if not found then raise exception 'No puedes cancelar esta sala o ya fue cerrada.'; end if;
end;
$$;

create or replace function public.rename_game_player(p_player_id uuid, p_display_name text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if nullif(trim(p_display_name), '') is null then raise exception 'El nombre no puede estar vacío.'; end if;
  update public.game_players set display_name = left(trim(p_display_name), 24)
    where id = p_player_id and (
      user_id = auth.uid()
      or exists (select 1 from public.game_players target join public.game_rooms room on room.id = target.room_id
        where target.id = p_player_id and room.host_user_id = auth.uid())
    );
  if not found then raise exception 'Solo puedes cambiar tu nombre o, como anfitrión, el de otro jugador.'; end if;
end;
$$;

create or replace function public.update_game_room(p_room_id uuid, p_game_state jsonb, p_room_name text default null)
returns public.game_rooms language plpgsql security definer set search_path = public as $$
declare
  v_room public.game_rooms;
  v_previous_phase text;
  v_round_count_text text;
  v_round_number_text text;
  v_duration_text text;
begin
  select game_state->>'phase' into v_previous_phase from public.game_rooms where id = p_room_id and host_user_id = auth.uid() for update;
  if not found then raise exception 'Solo el anfitrión puede actualizar la partida.'; end if;
  if v_previous_phase = 'cancelled' then raise exception 'La sala fue cancelada y ya no admite cambios.'; end if;
  if p_game_state->>'phase' = 'countdown' then
    if (select count(*) from public.game_players where room_id = p_room_id) < 2 then
      raise exception 'Invita al menos a otra persona para comenzar.';
    end if;
    if jsonb_typeof(p_game_state->'selectedCategories') is distinct from 'array' then raise exception 'Activa al menos una categoría.'; end if;
    if jsonb_array_length(p_game_state->'selectedCategories') = 0 then raise exception 'Activa al menos una categoría.'; end if;
    if jsonb_typeof(p_game_state->'letters') is distinct from 'array' then raise exception 'Selecciona al menos una letra.'; end if;
    if jsonb_array_length(p_game_state->'letters') = 0 then raise exception 'Selecciona al menos una letra.'; end if;
    if exists (
      select 1 from jsonb_array_elements_text(p_game_state->'letters') as selected(letter)
      where selected.letter not in ('A','B','C','D','E','F','G','H','I','J','K','L','M','N','Ñ','O','P','Q','R','S','T','U','V','W','X','Y','Z')
    ) then raise exception 'La selección contiene una letra no válida.'; end if;
    v_round_count_text := p_game_state->>'roundCount';
    if v_round_count_text is null or v_round_count_text !~ '^([2-9]|10)$' then raise exception 'El número de rondas debe estar entre 2 y 10.'; end if;
    if v_round_count_text::integer not between 2 and 10 then raise exception 'El número de rondas debe estar entre 2 y 10.'; end if;
    v_round_number_text := p_game_state->>'roundNumber';
    if v_round_number_text is null or v_round_number_text !~ '^([1-9]|10)$' then raise exception 'La ronda actual no es válida.'; end if;
    if v_round_number_text::integer < 1 or v_round_number_text::integer > v_round_count_text::integer then raise exception 'La ronda actual no es válida.'; end if;
    if p_game_state->>'mode' is null or p_game_state->>'mode' not in ('manual', 'automatic') then raise exception 'Selecciona un modo de juego válido.'; end if;
    v_duration_text := p_game_state->>'duration';
    if v_duration_text is null or v_duration_text !~ '^(30|[3-9][0-9]|[12][0-9]{2}|300)$' then raise exception 'La duración debe estar entre 30 y 300 segundos.'; end if;
    if v_duration_text::integer not between 30 and 300 then raise exception 'La duración debe estar entre 30 y 300 segundos.'; end if;
  end if;
  if p_game_state->>'phase' = 'lobby' and v_previous_phase <> 'lobby' then
    delete from public.game_answers where room_id = p_room_id;
  end if;
  update public.game_rooms set
    game_state = p_game_state,
    room_name = coalesce(left(nullif(trim(p_room_name), ''), 32), room_name),
    updated_at = now()
  where id = p_room_id and host_user_id = auth.uid()
  returning * into v_room;
  if not found then raise exception 'Solo el anfitrión puede actualizar la partida.'; end if;
  return v_room;
end;
$$;

create or replace function public.save_game_answer(p_room_id uuid, p_round_number integer, p_player_id uuid, p_category_id text, p_answer text)
returns void language plpgsql security definer set search_path = public as $$
declare v_phase text;
begin
  if not exists (select 1 from public.game_players where id = p_player_id and room_id = p_room_id and user_id = auth.uid()) then
    raise exception 'Solo puedes guardar tus propias respuestas.';
  end if;
  select game_state->>'phase' into v_phase from public.game_rooms where id = p_room_id;
  if v_phase <> 'playing' then raise exception 'La ronda está bloqueada.'; end if;
  insert into public.game_answers(room_id, round_number, player_id, category_id, answer)
    values (p_room_id, p_round_number, p_player_id, p_category_id, left(coalesce(p_answer, ''), 60))
  on conflict (room_id, round_number, player_id, category_id)
  do update set answer = excluded.answer, updated_at = now();
end;
$$;

create or replace function public.set_game_answer_decision(p_room_id uuid, p_round_number integer, p_player_id uuid, p_category_id text, p_decision text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_decision not in ('approved', 'vetoed', 'duplicate') then raise exception 'Decisión inválida.'; end if;
  if not exists (
    select 1 from public.game_rooms r
    where r.id = p_room_id and r.host_user_id = auth.uid() and r.game_state->>'phase' = 'review'
      and r.game_state->>'roundNumber' = p_round_number::text
      and exists (select 1 from jsonb_array_elements_text(r.game_state->'selectedCategories') c(category_id) where c.category_id = p_category_id)
  ) then
    raise exception 'Solo el anfitrión puede revisar respuestas.';
  end if;
  update public.game_answers set decision = p_decision, updated_at = now()
    where room_id = p_room_id and round_number = p_round_number and player_id = p_player_id and category_id = p_category_id;
end;
$$;

create or replace function public.host_edit_game_answer(p_room_id uuid, p_round_number integer, p_player_id uuid, p_category_id text, p_answer text, p_decision text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_decision not in ('approved', 'vetoed', 'duplicate') then raise exception 'Decisión inválida.'; end if;
  if not exists (
    select 1 from public.game_rooms r
    where r.id = p_room_id and r.host_user_id = auth.uid() and r.game_state->>'phase' = 'review'
      and r.game_state->>'roundNumber' = p_round_number::text
      and exists (select 1 from jsonb_array_elements_text(r.game_state->'selectedCategories') c(category_id) where c.category_id = p_category_id)
  ) then
    raise exception 'Solo el anfitrión puede editar respuestas durante la revisión.';
  end if;
  if not exists (select 1 from public.game_players where id = p_player_id and room_id = p_room_id) then
    raise exception 'El jugador no pertenece a esta sala.';
  end if;
  insert into public.game_answers(room_id, round_number, player_id, category_id, answer, decision)
    values (p_room_id, p_round_number, p_player_id, p_category_id, left(coalesce(p_answer, ''), 60), p_decision)
  on conflict (room_id, round_number, player_id, category_id)
    do update set answer = excluded.answer, decision = excluded.decision, updated_at = now();
end;
$$;

create or replace function public.stop_game_round(p_room_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_game_room_member(p_room_id) then raise exception 'No perteneces a esta sala.'; end if;
  update public.game_rooms set game_state = jsonb_set(game_state, '{phase}', '"stop-reveal"'::jsonb), updated_at = now()
    where id = p_room_id and game_state->>'phase' = 'playing';
  if not found then raise exception 'La ronda ya está detenida.'; end if;
end;
$$;

revoke all on function public.create_game_room(text, text) from public;
revoke all on function public.join_game_room(text, text) from public;
revoke all on function public.leave_game_room(uuid) from public;
revoke all on function public.cancel_game_room(uuid) from public;
revoke all on function public.rename_game_player(uuid, text) from public;
revoke all on function public.update_game_room(uuid, jsonb, text) from public;
revoke all on function public.save_game_answer(uuid, integer, uuid, text, text) from public;
revoke all on function public.set_game_answer_decision(uuid, integer, uuid, text, text) from public;
revoke all on function public.host_edit_game_answer(uuid, integer, uuid, text, text, text) from public;
revoke all on function public.stop_game_round(uuid) from public;
revoke all on function public.is_game_room_member(uuid) from public;
revoke all on function public.is_game_room_host(uuid) from public;
grant execute on function public.create_game_room(text, text) to authenticated;
grant execute on function public.join_game_room(text, text) to authenticated;
grant execute on function public.leave_game_room(uuid) to authenticated;
grant execute on function public.cancel_game_room(uuid) to authenticated;
grant execute on function public.rename_game_player(uuid, text) to authenticated;
grant execute on function public.update_game_room(uuid, jsonb, text) to authenticated;
grant execute on function public.save_game_answer(uuid, integer, uuid, text, text) to authenticated;
grant execute on function public.set_game_answer_decision(uuid, integer, uuid, text, text) to authenticated;
grant execute on function public.host_edit_game_answer(uuid, integer, uuid, text, text, text) to authenticated;
grant execute on function public.stop_game_round(uuid) to authenticated;

do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'game_rooms') then
    alter publication supabase_realtime add table public.game_rooms;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'game_players') then
    alter publication supabase_realtime add table public.game_players;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'game_answers') then
    alter publication supabase_realtime add table public.game_answers;
  end if;
end $$;
