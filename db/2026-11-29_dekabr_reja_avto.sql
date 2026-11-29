-- 2026-11-29 · Dekabr bosqichi (01–31.12.2026, 23 ish kuni) + avtomat reja (o'yin hech qachon savolsiz qolmaydi)
-- 1) Dekabr kunlik rejasi: content/dec.asc (shifrlangan, kalit — liga_bot_config.bank_key). 23 kun, 460 savol
--    (har kuni 15 provodka + 5 hisob/test, uz + ru), daraja 1 → 13. Yuklash (noyabrdagidek):
--      select net.http_get('https://raw.githubusercontent.com/murtozoabdubannonov90-byte/liga/main/content/dec.asc');
--      select public.liga_plan_load_sys(content) from net._http_response where id = <so'rov id>;
-- 2) Avtomat reja: liga_plan_auto_sys(p_days) — bugundan p_days kun oldinga qarab, ish kunida (du–ju) reja
--    bo'lmasa, o'tgan kunlarning (kamida 14 kun oldingi) savollaridan yangi bosqich yig'adi:
--    15 provodka + 5 boshqa, qiyinlik oy ichidagi o'rniga qarab (1 → 13), eng kam qayta ishlatilgan savollar birinchi.
--    Savollar yangi id bilan nusxalanadi (dYYYYMMDD-NN), darslik ham ishlaydi. Qo'lda yozilgan reja keyin
--    yuklansa (liga_plan_load_sys), u avtomatik rejaning ustiga yoziladi.
--    Cron `liga-reja-avto`: har kuni 07:45 va 22:00 (Toshkent), 3 kun oldinga.
--    Tekshirish: select * from public.liga_plan_status_sys();  -- qo'lda yozilgan reja necha ish kuniga yetadi

create table if not exists public.liga_plan_auto_src (
  qid text primary key,          -- yangi (nusxa) savol id
  src text not null,             -- asl savol id
  day date not null,
  created_at timestamptz not null default now()
);
create index if not exists liga_plan_auto_src_src on public.liga_plan_auto_src(src);
alter table public.liga_plan_auto_src enable row level security;

create or replace function public.liga_plan_auto_sys(p_days int default 3)
returns jsonb language plpgsql security definer set search_path = public as $$
declare d date; pl text; lvl int; rk int; tot int; npv int; noth int; made jsonb := '[]'::jsonb; th_uz text; th_ru text;
begin
  for d in select g::date from generate_series(public.liga_today(), public.liga_today() + greatest(p_days, 0), interval '1 day') g
           where extract(isodow from g) between 1 and 5 order by 1 loop
    if exists (select 1 from public.liga_day_plan where day = d) then continue; end if;
    pl := 'd' || to_char(d, 'YYYYMMDD');
    -- qiyinlik: oyning nechanchi ish kuni → 1..13
    select count(*) filter (where g::date <= d), count(*) into rk, tot
      from generate_series(date_trunc('month', d), date_trunc('month', d) + interval '1 month' - interval '1 day', interval '1 day') g
     where extract(isodow from g) between 1 and 5;
    lvl := 1 + floor(12.0 * (rk - 1) / greatest(tot - 1, 1))::int;

    delete from public.liga_bank where pool = pl;   -- eski chala nusxa bo'lsa
    with cand as (
      select b.*, p.level src_level, p.title src_title,
             (select count(*) from public.liga_plan_auto_src s where s.src = b.id) used
        from public.liga_bank b
        join public.liga_day_plan p on p.pool = b.pool
       where b.active and p.day < d - 14
         and not exists (select 1 from public.liga_plan_auto_src s where s.qid = b.id)
    ), pick as (
      (select c.*, 0 grp from cand c where c.t = 'pv'
        order by c.used, abs(c.src_level - lvl), md5(c.id || pl) limit 15)
      union all
      (select c.*, 1 grp from cand c where c.t in ('calc', 'mc')
        order by c.used, abs(c.src_level - lvl), md5(c.id || pl) limit 5)
    ), num as (
      select pk.*, row_number() over (order by grp, src_level, md5(pk.id || pl)) n from pick pk
    ), ins as (
      insert into public.liga_bank(id, pool, t, uz, ru, dt, kt, a, active)
      select pl || '-' || lpad(n::text, 2, '0'), pl, t, uz, ru, dt, kt, a, true from num
      returning id
    )
    insert into public.liga_plan_auto_src(qid, src, day)
    select pl || '-' || lpad(n::text, 2, '0'), id, d from num;

    select count(*) filter (where t = 'pv'), count(*) filter (where t <> 'pv') into npv, noth from public.liga_bank where pool = pl;
    if npv + noth < 10 then delete from public.liga_bank where pool = pl; continue; end if;   -- bank juda kam — eski rejim (s0..s11) ishlaydi

    select string_agg('<li>' || (p.title->>'uz') || '</li>', '' order by p.day), string_agg('<li>' || (p.title->>'ru') || '</li>', '' order by p.day)
      into th_uz, th_ru
      from public.liga_day_plan p where p.pool in (
        select b.pool from public.liga_plan_auto_src s join public.liga_bank b on b.id = s.src where s.day = d group by b.pool);

    insert into public.liga_day_plan(day, pool, level, icon, title, story, theory, n_pv, n_other)
    values (d, pl, lvl, '🔁',
      jsonb_build_object('uz', 'Takrorlash: o''tgan mavzulardan aralash', 'ru', 'Повторение: микс прошлых тем'),
      jsonb_build_object('uz', 'Bugun — takrorlash kuni. Bosqich o''tgan kunlarning mavzularidan yig''ildi: bilganlaringizni mustahkamlang va xatolaringizni tuzating.',
                         'ru', 'Сегодня — день повторения. Этап собран из тем прошлых дней: закрепите знания и исправьте ошибки.'),
      jsonb_build_object('uz', '<p>Bugungi savollar quyidagi mavzulardan:</p><ul>' || coalesce(th_uz, '') || '</ul><p>Har provodkada avval qaysi schyot ko''payishi va qaysi biri kamayishini aniqlang.</p>',
                         'ru', '<p>Сегодняшние вопросы — из тем:</p><ul>' || coalesce(th_ru, '') || '</ul><p>В каждой проводке сначала определите, какой счёт увеличивается, а какой уменьшается.</p>'),
      npv, noth);
    made := made || jsonb_build_object('day', d, 'level', lvl, 'pv', npv, 'other', noth);
  end loop;
  return jsonb_build_object('made', made, 'authored_left', (select count(*) from public.liga_day_plan p
    where p.day >= public.liga_today() and p.icon is distinct from '🔁'));
end $$;
revoke all on function public.liga_plan_auto_sys(int) from public, anon, authenticated;

-- holat: qo'lda yozilgan reja qaysi kungacha, oldinda avtomatik kunlar bormi
create or replace function public.liga_plan_status_sys()
returns table(last_authored date, authored_left int, auto_ahead int)
language sql stable security definer set search_path = public as $$
  select max(day) filter (where icon is distinct from '🔁'),
         (count(*) filter (where day >= public.liga_today() and icon is distinct from '🔁'))::int,
         (count(*) filter (where day >= public.liga_today() and icon = '🔁'))::int
  from public.liga_day_plan
$$;
revoke all on function public.liga_plan_status_sys() from public, anon, authenticated;

-- qo'lda yozilgan reja keyin yuklansa — avtomatik nusxa izi tozalanadi
create or replace function public.liga_plan_auto_clear_trg() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.icon is distinct from '🔁' then delete from public.liga_plan_auto_src where day = new.day; end if;
  return new;
end $$;
drop trigger if exists liga_plan_auto_clear on public.liga_day_plan;
create trigger liga_plan_auto_clear after insert or update on public.liga_day_plan for each row execute function public.liga_plan_auto_clear_trg();

select cron.schedule('liga-reja-avto', '45 2,17 * * *', $c$select public.liga_plan_auto_sys(3)$c$);
