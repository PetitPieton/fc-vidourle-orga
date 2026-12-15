// Envoie les notifications push de l'équipe.
// Appelée par la base (nouveau match, format agrandi, rappels de la veille) avec le secret x-notify-secret,
// ou par l'organisateur depuis l'appli ("les équipes sont prêtes") avec son jeton de connexion.
import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2";

const SITE = "https://petitpieton.github.io/fc-vidourle-orga/";
const MIN_PLAYERS = 10;
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
webpush.setVapidDetails("mailto:fcvidourle@example.invalid", Deno.env.get("VAPID_PUBLIC")!, Deno.env.get("VAPID_PRIVATE")!);
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info" };
const at = (m: any) => (m.time ? " à " + String(m.time).slice(0, 5).replace(":", "h") : "") + (m.place ? " · " + m.place : "");
const fmtDate = (d: string) => new Date(d + "T12:00:00Z").toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Paris" });

async function send(userIds: string[], title: string, body: string, url = SITE) {
  if (!userIds.length) return 0;
  const { data: subs } = await db.from("push_subs").select("endpoint, sub").in("user_id", userIds);
  let n = 0;
  await Promise.all((subs || []).map(async (s) => {
    try { await webpush.sendNotification(s.sub, JSON.stringify({ title, body, url })); n++; }
    catch (e) { if ([404, 410].includes((e as any).statusCode)) await db.from("push_subs").delete().eq("endpoint", s.endpoint); }
  }));
  return n;
}
async function matchInfo(id: string) {
  const { data: m } = await db.from("matches").select("*").eq("id", id).single();
  const { data: w } = await db.from("wishes").select("user_id").eq("match_id", id).eq("dispo", true);
  // les joueurs en pause (blessure, vacances) ne reçoivent pas les appels aux nouveaux matchs
  const day = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });
  const { data: users } = await db.from("profiles").select("id").or(`pause_until.is.null,pause_until.lt.${day}`);
  const { count } = await db.from("guests").select("id", { count: "exact", head: true }).eq("match_id", id);
  const joined = m?.quick ? (m.present || []) : (w || []).map((x) => x.user_id);
  return { m, joined, all: (users || []).map((x) => x.id), guests: count || 0 };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const p = await req.json().catch(() => ({}));
  const system = req.headers.get("x-notify-secret") === Deno.env.get("NOTIFY_SECRET");
  let caller: { id: string } | null = null;
  if (!system) {
    // appel depuis l'appli : "teams" (organisateur / suppléant), "late" et "dropout" (le joueur lui-même)
    const token = (req.headers.get("authorization") || "").replace("Bearer ", "");
    const { data: { user } } = await db.auth.getUser(token);
    if (!user || !["teams", "late", "dropout", "cancelled", "restored"].includes(p.type)) return new Response("interdit", { status: 403, headers: cors });
    caller = user;
    const { data: m } = await db.from("matches").select("created_by, deputies").eq("id", p.match_id).single();
    if (!m) return new Response("interdit", { status: 403, headers: cors });
    if (["teams", "cancelled", "restored"].includes(p.type) && m.created_by !== user.id && !(m.deputies || []).includes(user.id)) return new Response("interdit", { status: 403, headers: cors });
  }
  let sent = 0;
  if (p.type === "reminders") {
    const tomorrow = new Date(Date.now() + 86400000).toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });
    const { data: ms } = await db.from("matches").select("id").eq("date", tomorrow).eq("cancelled", false);
    for (const { id } of ms || []) {
      const { m, joined, all, guests } = await matchInfo(id);
      const total = joined.length + guests;
      const url = SITE + "#compo/" + id;
      sent += await send(joined, "⏰ Match demain !", `${m.formation}${at(m)}. Prépare tes crampons 👟`, url);
      if (total < MIN_PLAYERS)
        sent += await send(all.filter((u) => !joined.includes(u)), "🙏 Il manque du monde pour demain", `Encore ${MIN_PLAYERS - total} joueur(s) pour pouvoir jouer. Tu viens ?`, url);
    }
  } else {
    const { m, joined, all, guests } = await matchInfo(p.match_id);
    if (!m) return new Response("match introuvable", { status: 404, headers: cors });
    const url = SITE + "#compo/" + m.id;
    if (p.type === "new_match")
      sent = await send(all.filter((u) => u !== m.created_by), "⚽ Nouveau match !", `${fmtDate(m.date)}${at(m)} · ${m.formation}. Rejoins-le dans l'appli !`, url);
    if (p.type === "format_grow")
      sent = await send(joined, "📈 Le match grandit !", `On est ${joined.length + guests} : ça passe en ${m.formation} le ${fmtDate(m.date)}.`, url);
    if (p.type === "late" || p.type === "dropout") {
      const { data: me } = await db.from("profiles").select("name").eq("id", caller!.id).single();
      const managers = [m.created_by, ...(m.deputies || [])].filter((u: string) => u && u !== caller!.id);
      const left = joined.filter((u) => u !== caller!.id).length + guests;
      sent = p.type === "late"
        ? await send(managers, "⏰ Retard annoncé", `${me?.name || "Un joueur"} sera en retard (~${Number(p.minutes) || "?"} min) pour le match du ${fmtDate(m.date)}.`, url)
        : await send(managers, "❌ Désistement", `${me?.name || "Un joueur"} ne peut plus venir le ${fmtDate(m.date)}. Il reste ${left} inscrit(s) : pense à refaire les équipes.`, url);
    }
    if (p.type === "cancelled")
      sent = await send(joined.filter((u) => u !== caller?.id), "🚫 Match annulé", `Le match du ${fmtDate(m.date)} est annulé${m.cancel_reason ? " : " + m.cancel_reason : ""}.`, url);
    if (p.type === "restored")
      sent = await send(joined.filter((u) => u !== caller?.id), "✅ Match rétabli !", `Finalement le match du ${fmtDate(m.date)}${at(m)} a bien lieu. On t'attend !`, url);
    if (p.type === "teams")
      sent = await send(joined, "📋 Les équipes sont prêtes !", `Va voir ton équipe et ton poste pour le ${fmtDate(m.date)}.`, url);
  }
  return new Response(JSON.stringify({ sent }), { headers: { ...cors, "Content-Type": "application/json" } });
});
