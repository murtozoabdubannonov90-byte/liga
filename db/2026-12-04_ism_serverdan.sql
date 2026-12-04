-- 2026-12-04: ism-familiya serverdan olinadi (admin o'zgartirsa telefondagi Profil ham yangilanadi; telefon eski ismni qaytarmaydi)
create or replace function public.liga_my_name(p_id uuid, p_token text)
returns table(first_name text, last_name text)
language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not public.liga_auth(p_id, p_token) then raise exception 'bad_token'; end if;
  return query select s.first_name, s.last_name from public.safari_players s where s.id = p_id;
end $$;
revoke all on function public.liga_my_name(uuid, text) from public;
grant execute on function public.liga_my_name(uuid, text) to anon, authenticated, service_role;
-- Ilova (engine/server.ts): liga_save ga p_first/p_last = null yuboriladi; mergeMe ismni liga_my_name dan oladi.
