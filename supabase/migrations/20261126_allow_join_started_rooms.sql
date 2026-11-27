-- Permite unirse a una sala durante la partida; el podio ya se considera cerrada.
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
  if v_room.game_state->>'phase' = 'podium' then raise exception 'La partida ya terminó y no acepta nuevos jugadores.'; end if;
  if (select count(*) from public.game_players where room_id = v_room.id) >= 20 then raise exception 'La sala llegó al máximo de 20 jugadores.'; end if;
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
