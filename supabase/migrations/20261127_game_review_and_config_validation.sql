-- Validaciones de seguridad al iniciar, además de las restricciones visuales del formulario.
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

revoke all on function public.join_game_room(text, text) from public;
grant execute on function public.join_game_room(text, text) to authenticated;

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

-- Permite al anfitrión corregir respuestas y su clasificación durante la revisión.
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

revoke all on function public.host_edit_game_answer(uuid, integer, uuid, text, text, text) from public;
grant execute on function public.host_edit_game_answer(uuid, integer, uuid, text, text, text) to authenticated;
