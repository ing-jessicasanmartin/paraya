-- Permite al anfitrión cerrar la sala desde cualquier fase anterior al podio.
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

revoke all on function public.cancel_game_room(uuid) from public;
grant execute on function public.cancel_game_room(uuid) to authenticated;

-- Impide que una actualización retrasada del anfitrión reabra una sala cancelada.
create or replace function public.update_game_room(p_room_id uuid, p_game_state jsonb, p_room_name text default null)
returns public.game_rooms language plpgsql security definer set search_path = public as $$
declare
  v_room public.game_rooms;
  v_previous_phase text;
  v_round_count_text text;
  v_round_number_text text;
  v_duration_text text;
begin
  select game_state->>'phase' into v_previous_phase from public.game_rooms
    where id = p_room_id and host_user_id = auth.uid() for update;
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
    if exists (select 1 from jsonb_array_elements_text(p_game_state->'letters') as selected(letter)
      where selected.letter not in ('A','B','C','D','E','F','G','H','I','J','K','L','M','N','Ñ','O','P','Q','R','S','T','U','V','W','X','Y','Z')) then
      raise exception 'La selección contiene una letra no válida.';
    end if;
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
  update public.game_rooms set game_state = p_game_state,
    room_name = coalesce(left(nullif(trim(p_room_name), ''), 32), room_name), updated_at = now()
    where id = p_room_id and host_user_id = auth.uid() returning * into v_room;
  if not found then raise exception 'Solo el anfitrión puede actualizar la partida.'; end if;
  return v_room;
end;
$$;

revoke all on function public.update_game_room(uuid, jsonb, text) from public;
grant execute on function public.update_game_room(uuid, jsonb, text) to authenticated;
