// Actions réservées aux administrateurs : retirer un membre, donner / retirer le rôle admin.
import { createClient } from "npm:@supabase/supabase-js@2";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info" };
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const token = (req.headers.get("authorization") || "").replace("Bearer ", "");
  const { data: { user } } = await db.auth.getUser(token);
  if (!user) return json({ error: "non connecté" }, 401);
  const body = await req.json().catch(() => ({}));
  if (body.action === "delete_self") return removeMember(user.id, null);
  if (body.action === "claim_guest") return claimGuest(user.id, body.guest_id);

  const { data: me } = await db.from("profiles").select("is_admin").eq("id", user.id).single();
  if (!me?.is_admin) return json({ error: "réservé aux administrateurs" }, 403);
  const { action, user_id: target, value } = body;
  if (!target || target === user.id) return json({ error: "action impossible sur soi-même" }, 400);

  if (action === "set_admin") {
    const { error } = await db.from("profiles").update({ is_admin: !!value }).eq("id", target);
    return error ? json({ error: error.message }, 500) : json({ ok: true });
  }

  if (action === "remove_member") return removeMember(target, user.id);
  return json({ error: "action inconnue" }, 400);
});

// Retire un membre. heir = qui récupère ses matchs (l'admin qui le retire) ; null = suppression de son propre compte
async function removeMember(target: string, heir: string | null) {
  const { data: admins } = await db.from("profiles").select("id").eq("is_admin", true).neq("id", target);
  const { data: ms } = await db.from("matches").select("id, created_by, deputies, slots, bibs_by");
  for (const m of ms || []) {
    const deputies = (m.deputies || []).filter((d: string) => d !== target);
    const patch: Record<string, unknown> = {};
    if (m.created_by === target) {
      const next = heir || deputies[0] || admins?.[0]?.id;
      if (!next) { await db.from("matches").delete().eq("id", m.id); continue; }
      patch.created_by = next;
    }
    if (deputies.length !== (m.deputies || []).length || (patch.created_by && deputies.includes(patch.created_by)))
      patch.deputies = deputies.filter((d: string) => d !== patch.created_by);
    if ((m.slots || []).includes(target)) patch.slots = m.slots.map((s: string) => (s === target ? null : s));
    if (m.bibs_by === target) patch.bibs_by = null;
    if (Object.keys(patch).length) await db.from("matches").update(patch).eq("id", m.id);
  }
  await db.from("votes").delete().eq("target", target);
  // la suppression du compte efface aussi son profil, ses inscriptions, ses invités, ses votes et ses abonnements
  const { error } = await db.auth.admin.deleteUser(target);
  return error ? json({ error: error.message }, 500) : json({ ok: true });
}

// Un invité crée son compte : il récupère ses matchs joués en tant qu'invité (même prénom)
async function claimGuest(uid: string, guestId: string) {
  const { data: g } = await db.from("guests").select("name").eq("id", guestId).single();
  if (!g) return json({ ok: true, claimed: 0 });
  const { data: gs } = await db.from("guests").select("id, match_id, pos").ilike("name", g.name);
  let n = 0;
  for (const x of gs || []) {
    const { data: m } = await db.from("matches").select("id, slots, quick, present").eq("id", x.match_id).single();
    if (!m) continue;
    const patch: Record<string, unknown> = { slots: (m.slots || []).map((s: string) => (s === x.id ? uid : s)) };
    if (m.quick) patch.present = [...new Set([...(m.present || []), uid])];
    await db.from("matches").update(patch).eq("id", m.id);
    if (!m.quick) await db.from("wishes").upsert({ match_id: m.id, user_id: uid, dispo: true, pos: x.pos || "" });
    await db.from("votes").update({ target: uid }).eq("target", x.id);
    await db.from("guests").delete().eq("id", x.id);
    n++;
  }
  return json({ ok: true, claimed: n });
}
