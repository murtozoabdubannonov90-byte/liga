-- 2026-12-01: 7+ kun ilovaga kirmaganlarni qaytarish xabari (bir martalik, admin tugmasi bilan)
-- Bot: winback_preview (adminlarga namuna + «Yuborish» tugmasi), an:wb (boshlash), winback_tick (100 tadan yuboradi)

create or replace function public.liga_winback_list_sys(p_after bigint, p_limit integer default 100)
returns table(tg_user_id bigint, first_name text, lang text, in_group boolean)
language sql stable security definer set search_path to 'public' as $$
  select s.tg_user_id, s.first_name, s.lang, coalesce(s.discuss_status, '') = 'in'
    from public.safari_players s
   where s.tg_user_id is not null and s.tg_user_id > coalesce(p_after, 0)
     and (s.last_active is null or s.last_active < now() - interval '7 days')
   order by s.tg_user_id limit p_limit
$$;

create or replace function public.liga_winback_count_sys()
returns integer language sql stable security definer set search_path to 'public' as $$
  select count(*)::int from public.safari_players s
   where s.tg_user_id is not null and (s.last_active is null or s.last_active < now() - interval '7 days')
$$;

revoke all on function public.liga_winback_list_sys(bigint, integer) from public, anon, authenticated;
revoke all on function public.liga_winback_count_sys() from public, anon, authenticated;
grant execute on function public.liga_winback_list_sys(bigint, integer) to service_role;
grant execute on function public.liga_winback_count_sys() to service_role;

-- ish kunlari 09:00–17:57 (Toshkent) har 3 daqiqada; wb_go bugungi sana bo'lmasa hech narsa qilmaydi
select cron.schedule('liga-qaytarish', '*/3 4-12 * * 1-5', $$select public.liga_bot_call('winback_tick')$$);

-- ishga tushirish: select public.liga_bot_call2('winback_preview', '{}'::jsonb);
-- (adminlarga namuna keladi, «📢 Yuborish» bosilgandan keyin yuborish boshlanadi)

-- 2026-12-01: hamma uchun bepul (free_until = 2099-12-31) va «Liga yana ochiq» xabari hammaga
-- update liga_bot_config set value = '2099-12-31' where key = 'free_until';  (qo'llandi)
create or replace function public.liga_open_list_sys(p_after bigint, p_limit integer default 100)
returns table(tg_user_id bigint, first_name text, lang text)
language sql stable security definer set search_path to 'public' as $$
  select s.tg_user_id, s.first_name, s.lang from public.safari_players s
   where s.tg_user_id is not null and s.tg_user_id > coalesce(p_after, 0)
   order by s.tg_user_id limit p_limit
$$;
revoke all on function public.liga_open_list_sys(bigint, integer) from public, anon, authenticated;
grant execute on function public.liga_open_list_sys(bigint, integer) to service_role;
select cron.schedule('liga-ochildi', '*/2 4-12 * * 1-5', $$select public.liga_bot_call('open_tick')$$);
