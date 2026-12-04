/* Server (Supabase) bilan aloqa. Barcha yozuvlar shaxsiy kalit bilan. */
import { S, persist, bump } from "./state";
import { accStats, recalcWeek } from "./score";
import { setLigaStart } from "./time";
import { tgUser, inTelegram, W } from "../lib/tg";
import { t } from "../lib/i18n";
import { fetchT } from "../lib/net";

export const SUPA_URL = "https://bopzjxboembvcqycfwin.supabase.co";
const head = () => ({ apikey: S.key, Authorization: "Bearer " + S.key, "Content-Type": "application/json" });
export async function rpc<T = any>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const r = await fetchT(SUPA_URL + "/rest/v1/rpc/" + fn, { method: "POST", headers: head(), body: JSON.stringify(args || {}) }, 20000);
  const t = await r.text(); if (!r.ok) throw new Error(t); return (t ? JSON.parse(t) : null) as T;
}
export const ERR: Record<string, string> = {
  group_not_found: "Bunday jamoa kodi topilmadi yoki to'xtatilgan",
  phone_taken: "Bu raqam avval ro'yxatdan o'tgan. Yuqoridagi «Kirish» tugmasi orqali Telegram bilan kiring yoki administratorga murojaat qiling",
  bad_input: "Ma'lumotlarni tekshiring", too_many: "Juda ko'p urinish — birozdan keyin qayta urinib ko'ring",
  final_closed: "Final yopiq — faqat final kuni soat 10:00–13:00", not_qualified: "Siz bu oy finalga saralanmagansiz",
  not_winner: "Taklif faqat o'tgan hafta g'olibi uchun", bad_image: "Chek rasmini qayta tanlang (JPG yoki PNG)",
  not_host: "O'yinni faqat xona egasi boshlaydi", quad_few: "Boshlash uchun kamida 2 kishi xonada (ilovada) bo'lishi kerak",
  bad_token: "Hisobingiz bu telefonga ulanmagan — «Qayta ulanish» tugmasini bosing", duel_taken: "Bu duelni boshqa odam qabul qilgan",
  already_done: "Siz buni allaqachon bajargansiz", duel_expired: "Duel muddati tugagan", not_found: "Topilmadi",
  test_closed: "Test yopilgan", not_eligible: "Sertifikat uchun shart bajarilmagan", not_admin: "PIN noto'g'ri", unpaid: "Ligaga qo'shilish uchun obuna kerak", stage_closed: "Bosqich hozir yopiq",
  px_phone_only: "Sovrinli musobaqa faqat telefonda ishlaydi — Telegram'da telefoningizdan oching",
  px_unpaid: "Sovrinli musobaqada faqat to'lov qilganlar qatnashadi — qatnashish 30 000 so'm",
  px_receipt_paid: "To'lovingiz allaqachon tasdiqlangan — musobaqa ochiq",
  px_not_started: "Sovrinli musobaqa 22-oktabr soat 09:00 da boshlanadi",
  px_done_today: "Bugungi o'yinni tugatdingiz — ertaga soat 09:00 da yana o'ynaysiz",
  px_hours: "Sovrinli musobaqa har kuni 09:00 dan 18:00 gacha ochiq",
  receipt_dup: "Bu chek avval yuborilgan. Bitta chek faqat bir marta qabul qilinadi",
  receipt_pending: "Oldingi chekingiz hali tekshirilmoqda — administrator javobini kuting",
  receipt_blocked: "Oxirgi cheklaringiz tasdiqlanmagani uchun chek qabul qilish vaqtincha to'xtatildi. Administrator: @murtozo_44",
};
export function errKey(e: unknown): string { const m = String((e as any)?.message || e); return Object.keys(ERR).find((k) => m.includes(k)) || "net"; }
export function errMsg(e: unknown): string { const k = errKey(e); return t(k === "net" ? "Serverga ulanib bo'lmadi — internetni tekshiring" : ERR[k]); }

export async function joinServer(force = false): Promise<{ ok: boolean; msg: string }> {
  try {
    if (S.pid && !S.token && !S.tokenLost && !force) {
      try { S.token = await rpc<string>("liga_claim", { p_id: S.pid }); S.joinErr = ""; persist(); await pushMe(); return { ok: true, msg: "Hisobingiz himoyalandi" }; }
      catch (e) { if (!/already_claimed/.test(String((e as any).message))) throw e; }
    }
    const r = (await rpc<any[]>("liga_join3", { p_first: S.user.first, p_last: S.user.last, p_phone: S.user.phone, p_group: S.group?.code || "ASOSIY",
      p_region: S.user.region || null, p_ref: S.ref || null, p_lang: S.lang || "uz" }))[0];
    const had = S.pid; S.pid = r.id; S.token = r.token; S.tokenLost = false; S.joinErr = "";
    S.me = { ...(S.me || {}), ref_code: r.ref_code }; persist(); await pushMe(); linkTelegram();
    return { ok: true, msg: had === r.id ? "Hisobingiz tiklandi" : "Ligaga qo'shildingiz" };
  } catch (e) {
    const k = errKey(e); if (k === "phone_taken" || k === "group_not_found") { S.joinErr = ERR[k]; persist(); }
    return { ok: false, msg: errMsg(e) };
  }
}
export async function pushMe() {
  if (!S.pid || !S.token) return;
  const P = S.week.part, ac = accStats();
  try {
    await rpc("liga_save", { p_id: S.pid, p_token: S.token, p_xp: S.xp, p_stages: Object.keys(S.stars).length, p_streak: S.streak,
      /* 2026-12-04: ism telefondan serverga yuborilmaydi — server ismi asosiy (admin o'zgartirsa, telefon eskisini qaytarmasin) */
      p_first: null, p_last: null, p_week_daily: P.daily || 0, p_week_blitz: P.blitz || 0, p_week_bonus: P.bonus || 0,
      p_week_stages: S.week.stages || {}, p_region: S.user.region || null, p_acc_ok: ac.ok, p_acc_total: ac.n });
  } catch (e) { if (/bad_token/.test(String((e as any).message))) { S.token = ""; S.tokenLost = true; persist(); } }
}
/* serverdagi ball telefondagidan katta bo'lsa (yangi telefon, xotira tozalangan) — olib kelinadi */
async function mergeMe() {
  try {
    const m = (await rpc<any[]>("liga_me", { p_id: S.pid, p_token: S.token }))?.[0]; if (!m) return;
    let ch = false;
    if ((m.xp || 0) > S.xp) { S.xp = m.xp; ch = true; }
    if (m.week_id && m.week_id === S.week.id && m.week_id === m.cur_week) {
      for (const [k, v] of Object.entries(m.week_stages || {})) if ((Number(v) || 0) > (S.week.stages[k] || 0)) { S.week.stages[k] = Number(v); ch = true; }
      if (ch) recalcWeek();
    }
    /* ism-familiya serverdan (admin o'zgartirgan bo'lsa Profil yangilanadi) */
    try {
      const n = (await rpc<any[]>("liga_my_name", { p_id: S.pid, p_token: S.token }))?.[0];
      const f = (n?.first_name || "").trim(), l = (n?.last_name || "").trim();
      if (f && (f !== S.user.first || l !== (S.user.last || ""))) { S.user = { ...S.user, first: f, last: l }; S.name = f; ch = true; }
    } catch { /* */ }
    if (ch) { persist(); bump(); }
  } catch { /* */ }
}
/* Trafik tejash (Supabase bepul tarif — oyiga 5 GB):
   - 2026-11-13: fonda yangilash 10 daqiqada bir; kubok ro'yxati (80 KB) 15 daqiqada, natijalar soatda, a'zolar 3 soatda bir;
   - fonda yangilash 5 daqiqada bir (ilova ochilganda / qaytganda ham shu chegara);
   - majburiy yangilash (bosqich tugadi va h.k.) — 20 soniyada ko'pi bilan bir marta;
   - kam o'zgaradigan ma'lumot (reja, yangiliklar, chempionlar...) telefonda saqlanadi va soatlab qayta olinmaydi. */
const SOFT_GAP = 10 * 60000, HARD_GAP = 20000, MIN = 60000, HOUR = 60 * MIN;
/* hafta almashsa yoki boshqa hisob bilan kirilsa — saqlangan vaqtlar bekor */
export const resetCache = () => { (S as any).rl = {}; };
export const due = (k: string, ms: number) => {
  const A = S as any; if (A.rlPid !== (S.pid || "")) { A.rl = {}; A.rlPid = S.pid || ""; }
  const rl = (A.rl ||= {}) as Record<string, number>, now = Date.now();
  if (rl[k] && now - rl[k] < ms && now >= rl[k]) return false;
  rl[k] = now; return true;
};
let lastPull = 0, pulling = false;
export async function pull(force = false) {
  const gap = Date.now() - lastPull;
  if (pulling || gap < (force ? HARD_GAP : SOFT_GAP)) return;
  pulling = true; lastPull = Date.now();
  try {
    const p = S.pid || null;
    const [res, cnt, mem] = await Promise.all([
      due("res", HOUR) || !S.lastRes ? rpc<any[]>("liga_results", { p_id: p }).catch(() => null) : Promise.resolve(null),
      due("count", 30 * MIN) ? rpc<number>("liga_count", { p_id: p }).catch(() => null) : Promise.resolve(null),
      due("members", 3 * HOUR) || !S.members ? rpc<any[]>("liga_members2", { p_id: p }).catch(() => null) : Promise.resolve(null)]);
    if (res) S.lastRes = res.length ? { id: res[0].week_id, rows: res.map((x) => ({ n: x.name, x: x.week_xp, me: x.is_me, d: x.week_stages || {} })) } : null;
    if (cnt != null) S.pcount = cnt;
    if (mem) S.members = mem.map((x) => ({ n: x.name, me: x.is_me, m: x.medal || 0, tier: x.tier || 0 }));
    if (S.pid) {
      const r = await Promise.all([
        rpc<any[]>("liga_group_info", { p_id: S.pid }).catch(() => null),
        due("champs", 2 * HOUR) ? rpc<any[]>("liga_champions", { p_id: S.pid }).catch(() => null) : null,
        rpc<any[]>("liga_wq_state", { p_id: S.pid }).catch(() => null), rpc<any[]>("liga_final_info", { p_id: S.pid }).catch(() => null),
        due("region", 30 * MIN) ? rpc<any[]>("liga_region_league", { p_id: S.pid }).catch(() => null) : null,
        rpc<any[]>("liga_player_status2", { p_id: S.pid }).catch(() => null),
        due("cq", HOUR) ? rpc<any[]>("liga_cq_list", { p_id: S.pid }).catch(() => null) : null,
        due("certs", HOUR) ? rpc<any[]>("liga_my_certs", { p_id: S.pid }).catch(() => null) : null]);
      const [gi, ch, wq, fin, reg, me, cq, certs] = r;
      if (gi && gi[0]) { S.group = { code: gi[0].code, name: gi[0].name, until: gi[0].paid_until, ok: gi[0].ok, members: gi[0].members, start: gi[0].start_date }; setLigaStart(S.group.start); }
      if (ch) S.champs = ch; if (wq) S.wq = wq[0] || null; if (fin) S.fin = fin[0] || null; if (reg) S.regL = reg;
      if (me && me[0]) { S.me = { ...me[0] }; S.tier = me[0].tier; }
      if (cq) S.customQ = cq; if (certs) S.certs = certs;
      if (S.token) {
        await mergeMe();
        const st = await rpc<any[]>("liga_stage_status", { p_id: S.pid, p_token: S.token }).catch(() => null);
        if (st) { const { setStageStatus } = await import("./remote"); setStageStatus(st); }
      }
      const [mi, nw, tc] = await Promise.all([rpc<any>("liga_match_info", { p_id: S.pid }).catch(() => null),
        due("news", 30 * MIN) ? rpc<any[]>("liga_news_list").catch(() => null) : null,
        due("taxcal", 6 * HOUR) ? rpc<any[]>("liga_tax_cal_list").catch(() => null) : null]);
      if (mi) S.match = mi; if (nw) S.news = nw; if (tc) S.taxCal = tc;
      if (due("extras", HOUR)) import("./remote").then((m) => m.pullExtras()).catch(() => {});
      const [di, dd] = await Promise.all([rpc<any>("liga_day_info", { p_id: S.pid }).catch(() => null), rpc<any>("liga_day_duel_me", { p_id: S.pid }).catch(() => undefined)]);
      if (di) S.day = di; if (dd !== undefined) S.dd = dd;
      const [dl, dm] = await Promise.all([due("cup", 15 * MIN) || !S.dl ? rpc<any[]>("liga_cup_list", { p_id: S.pid }).catch(() => null) : null, rpc<any>("liga_cup_me2", { p_id: S.pid }).catch(() => null)]);
      if (dl) S.dl = dl; if (dm) S.dm = dm;
      if (S.token && due("discuss", 3 * HOUR)) { const dm2 = await rpc<any>("liga_discuss_me", { p_id: S.pid, p_token: S.token }).catch(() => undefined);
        if (dm2 !== undefined) { S.discuss = dm2?.link || ""; (S as any).discussIn = !!dm2?.in; } }
    }
    if (due("trial", 6 * HOUR)) rpc<boolean>("liga_trial").then((v) => { S.trial = !!v; persist(); }).catch(() => {});
    if (due("freedays", 6 * HOUR)) rpc<number>("liga_free_days").then((v) => { S.freeDays = Number(v) || 0; persist(); }).catch(() => {});
    if (S.pid && due("grand", HOUR)) rpc<any>("liga_grand_info", { p_id: S.pid }).then((v) => { if (v) { S.grand = v; persist(); } }).catch(() => {});
    if (due("plans", 6 * HOUR) || !(S as any).plans) rpc<any[]>("liga_day_plans").then((v) => { if (Array.isArray(v)) { (S as any).plans = v; persist(); } }).catch(() => {});
    if (due("paycfg", 6 * HOUR) || !S.payCfg) rpc<any[]>("liga_pay_config2").then((c) => { if (c && c[0]) { S.payCfg = c[0]; persist(); } }).catch(() => {});
    if (S.adminPin) rpc<any[]>("liga_admin_list2", { p_pin: S.adminPin }).then((x) => { S.adminRows = x; persist(); }).catch(() => {});
    persist();
  } finally { pulling = false; }
}
let tmr: any = null;
/* har to'g'ri javobdan keyin faqat ball yoziladi; to'liq yangilash — bosqich oxirida (syncNow) yoki 5 daqiqalik navbatda */
export const syncSoon = () => { clearTimeout(tmr); tmr = setTimeout(() => { pushMe().then(() => pull()); }, 2500); };
export const syncNow = async () => { await pushMe(); await pull(true); };

/* Telegram orqali ochilgan bo'lsa — shaxsiy eslatmalar uchun bog'lash (bot initData ni tekshiradi) */
export const BOT_API = SUPA_URL + "/functions/v1/liga-bot/app";
export async function botApp(action: string, extra: Record<string, unknown> = {}) {
  const r = await fetchT(BOT_API, { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, initData: inTelegram ? W.initData : "", p_id: S.pid, token: S.token, ...extra }) }, 15000);
  const j = await r.json().catch(() => ({})); if (!r.ok || j.error) throw new Error(j.error || "net"); return j;
}
/* bosqich yakunlandi — bot o'yinchiga shaxsan natijasini yuboradi (Telegram ulangan bo'lsa) */
export async function stageDoneNotify(si: number, right: number, total: number, stars: number) {
  if (!S.pid || !S.token) return; try { await botApp("stage_done", { si, right, total, stars }); } catch { /* ulanmagan */ }
}
/* Telegram'ga ulash havolasi (bot /start link_KOD) */
export async function tgLinkCode(): Promise<string> { return rpc<string>("liga_tg_link_code", { p_id: S.pid, p_token: S.token }); }
/* ---------- Telegram hisobi orqali kirish ---------- */
export function applyLogin(d: any) {
  S.pid = d.id; S.token = d.token; S.tokenLost = false; S.joinErr = "";
  S.user = { first: d.first || "", last: d.last || "", phone: d.phone || "", region: d.region || S.user.region };
  S.name = d.first || ""; S.group = { ...(S.group || {}), code: d.group || "ASOSIY" };
  if (d.xp > S.xp) S.xp = d.xp;
  if (!S.lang && d.lang) S.lang = d.lang;
  S.me = { ...(S.me || {}), ref_code: d.ref_code };
  if (inTelegram && tgUser()) S.tgLinked = String(tgUser().id) as any;
  persist(); bump();
}
/* Telegram ichida: tasdiqlangan Telegram ID bo'yicha (yangi telefon, kompyuter — ro'yxatsiz kirish) */
export async function tgLogin(): Promise<boolean> {
  if (!inTelegram || !tgUser()) return false;
  try { const d = await botApp("tg_login"); if (d && d.found) { applyLogin(d); return true; } } catch { /* */ }
  return false;
}
/* brauzer / Android: bot orqali tasdiqlash (kod → bot → ilova kutadi) */
export async function loginViaBot(open: (code: string) => void, onWait?: (left: number) => void): Promise<boolean> {
  const code = await rpc<string>("liga_login_begin");
  open(code);
  const until = Date.now() + 5 * 60000;
  while (Date.now() < until) {
    await new Promise((r) => setTimeout(r, 2500));
    onWait && onWait(Math.round((until - Date.now()) / 1000));
    try { const d = await rpc<any>("liga_login_poll", { p_code: code }); if (d && d.token) { applyLogin(d); return true; } } catch { /* */ }
  }
  return false;
}
export async function linkTelegram() {
  if (!inTelegram || !S.pid || !S.token || !tgUser()) return;
  const uid = String(tgUser().id); if (S.tgLinked === uid as any) return;
  try { await botApp("link"); S.tgLinked = uid as any; persist(); } catch { /* keyinroq */ }
}
export function setLangServer() { if (S.pid && S.token) rpc("liga_set_lang", { p_id: S.pid, p_token: S.token, p_lang: S.lang }).catch(() => {}); }
export { bump };
