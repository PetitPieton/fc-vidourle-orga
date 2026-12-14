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
  const { data: me } = await db.from("profiles").select("is_admin").eq("id", user.id).single();
  if (!me?.is_admin) return json({ error: "réservé aux administrateurs" }, 403);

  const { action, user_id: target, value } = await req.json().catch(() => ({}));
  if (!target || target === user.id) return json({ error: "action impossible sur soi-même" }, 400);

  if (action === "set_admin") {
    const { error } = await db.from("profiles").update({ is_admin: !!value }).eq("id", target);
    return error ? json({ error: error.message }, 500) : json({ ok: true });
  }

  if (action === "remove_member") {
    // les matchs qu'il organisait passent à l'admin, on le retire des suppléants, des équipes et des votes reçus
    await db.from("matches").update({ created_by: user.id }).eq("created_by", target);
    const { data: ms } = await db.from("matches").select("id, deputies, slots, bibs_by");
    for (const m of ms || []) {
      const patch: Record<string, unknown> = {};
      if ((m.deputies || []).includes(target)) patch.deputies = m.deputies.filter((d: string) => d !== target);
      if ((m.slots || []).includes(target)) patch.slots = m.slots.map((s: string) => (s === target ? null : s));
      if (m.bibs_by === target) patch.bibs_by = null;
      if (Object.keys(patch).length) await db.from("matches").update(patch).eq("id", m.id);
    }
    await db.from("votes").delete().eq("target", target);
    // la suppression du compte efface aussi son profil, ses inscriptions, ses invités, ses votes et ses abonnements
    const { error } = await db.auth.admin.deleteUser(target);
    return error ? json({ error: error.message }, 500) : json({ ok: true });
  }
  return json({ error: "action inconnue" }, 400);
});
