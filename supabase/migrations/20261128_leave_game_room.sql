-- Elimina al jugador que sale, borra sus respuestas y transfiere el anfitrión si hace falta.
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

revoke all on function public.leave_game_room(uuid) from public;
grant execute on function public.leave_game_room(uuid) to authenticated;
