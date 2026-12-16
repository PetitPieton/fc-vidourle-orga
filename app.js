// ===== Données partagées (Supabase) =====
const sb = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
let recovering = false; // arrivée depuis le lien "mot de passe oublié"
sb.auth.onAuthStateChange(ev => { if (ev === "PASSWORD_RECOVERY") recovering = true; });
let db = {users: [], matches: [], guests: []}, myId = null;
const me = () => db.users.find(u => u.id === myId);
const fail = e => { if (e) { alert("Erreur : " + e.message); throw e; } };
async function loadAll() {
  const [p, m, w, g, v, ms] = await Promise.all([sb.from("profiles").select("*").order("name"), sb.from("matches").select("*"), sb.from("wishes").select("*"), sb.from("guests").select("*").order("created_at"), sb.from("votes").select("*"), sb.from("messages").select("*").order("created_at")]);
  fail(p.error || m.error || w.error);
  db.guests = g.error ? [] : g.data;
  db.votes = v.error ? [] : v.data;
  db.messages = ms.error ? [] : ms.data;
  db.users = p.data;
  db.matches = m.data.map(x => ({...x, slots: x.slots.map(s => s || null), wishes: {}}));
  w.data.forEach(x => { const mm = db.matches.find(y => y.id === x.match_id); if (mm) mm.wishes[x.user_id] = {dispo: x.dispo, pos: x.pos, late: x.late}; });
}
// Crée le profil à la première connexion (à partir du test passé à l'inscription)
async function ensureProfile(user) {
  myId = user.id;
  await loadAll();
  if (!me() && user.user_metadata?.profile) {
    const pr = user.user_metadata.profile;
    fail((await sb.from("profiles").insert({id: user.id, name: user.user_metadata.name, main: pr.main, secondary: pr.secondary, traits: pr.traits})).error);
    if (user.user_metadata.invite) await sb.functions.invoke("admin", {body: {action: "claim_guest", guest_id: user.user_metadata.invite}});
    await loadAll();
  }
}
const saveSlots = async m => fail((await sb.from("matches").update({slots: m.slots}).eq("id", m.id)).error);
const saveProfile = async u => fail((await sb.from("profiles").update({main: u.main, secondary: u.secondary, traits: u.traits, number: u.number ?? null, avatar: u.avatar ?? null}).eq("id", u.id)).error);
const $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
const shuffle = a => a.map(v => [Math.random(), v]).sort((x, y) => x[0] - y[0]).map(v => v[1]);
const today = () => new Date().toISOString().slice(0, 10);
const fmtDate = d => new Date(d + "T12:00").toLocaleDateString("fr-FR", {weekday:"short", day:"numeric", month:"short"});

// ===== Thème =====
const isLight = () => localStorage.getItem("fcv_theme") === "light";
function applyTheme() {
  document.body.classList.toggle("light", isLight());
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", isLight() ? "#fbf1e4" : "#24110b");
}
function setLight(on) { localStorage.setItem("fcv_theme", on ? "light" : "dark"); applyTheme(); }
applyTheme();

// ===== Navigation =====
let quizState = null, pendingProfile = JSON.parse(sessionStorage.getItem("fcv_pending") || "null");
function go(view, arg) { location.hash = view + (arg ? "/" + arg : ""); }
window.addEventListener("hashchange", render);
async function render() {
  if (myId) await loadAll();
  const [view, arg] = location.hash.slice(1).split("/");
  const u = me();
  $("#nav").innerHTML = u
    ? [["team","Équipe","👥"],["next","Prochain","⚽"],["compos","Matchs","📅"],["photos","Photos","📸"],["profile","Profil","🙂"]]
        .map(([k, l, i]) => `<a href="#${k}" role="button" class="${view===k || (k==="compos" && ["compo","history","quick"].includes(view)) || (k==="team" && view==="player") || (k==="photos" && view==="album") || (k==="profile" && view==="about") ? "on" : ""}"><span class="ni">${i}</span><span>${l}</span></a>`).join("") + `<a href="#" role="button" class="out" onclick="logout();return false">Déconnexion</a>`
    : `<a href="#login" role="button">Se connecter</a>`;
  const views = {home, quiz, result, signup, login, team, next, compos, compo, profile, player, photos, album, about, history: teamHistory, recap};
  const needAuth = ["team","next","compos","compo","profile","player","photos","album","about","history","recap"];
  let v = views[view] ? view : (u ? "team" : "home");
  if (needAuth.includes(v) && !u) v = "home";
  if (u && ["home","login","signup"].includes(v)) v = "team";
  views[v](arg);
}
async function logout() { await sb.auth.signOut(); myId = null; db = {users: [], matches: []}; go("home"); }

// ===== Accueil =====
function about() {
  $("#app").innerHTML = `<p><a href="#profile">← Retour au profil</a></p>` + welcomeHtml() +
    `<p style="text-align:center;margin-top:20px"><button onclick="showGuide(0)">📖 Revoir le guide</button></p>`;
}
const inviteParams = new URLSearchParams(location.search);
if (inviteParams.get("invite")) { sessionStorage.setItem("fcv_invite", inviteParams.get("invite")); sessionStorage.setItem("fcv_invite_from", inviteParams.get("from") || ""); }
function home() {
  const from = sessionStorage.getItem("fcv_invite_from");
  $("#app").innerHTML = (sessionStorage.getItem("fcv_invite") ? `<div class="card invite-banner">🎉 <b>${from ? esc(from) + " t'invite" : "Tu es invité"} à rejoindre l'équipe !</b>
      Passe le test en bas de la page et crée ton compte : tes matchs joués en tant qu'invité seront gardés.</div>` : "") + welcomeHtml() + `
    <div class="card hero" style="margin-top:20px">
      <h1>Trouve <em>ton</em> poste</h1>
      <p class="mut">${QUIZ.length + SKILLS.length} petites mises en situation, à l'instinct. Pas de note, pas de classement : juste là où tu prends le plus de plaisir sur le terrain.</p>
      <button onclick="startQuiz()">C'est parti !</button> <button class="ghost" onclick="go('login')">J'ai déjà un compte</button></div>`;
}
function welcomeHtml() {
  return `<div class="card welcome"><img class="logo" src="logo.svg?v=5" alt="FC Vidourle">
      <div><h1>Bienvenue au <em>FC Vidourle</em> 👋</h1>
      <p>L'appli de notre équipe de foot loisir : on s'inscrit aux matchs en un clic, les équipes se font toutes seules en faisant tourner les postes,
      et chacun joue là où il prend du plaisir. Fini les messages à rallonge pour savoir qui vient !</p></div></div>
    <div class="feats">
      <div class="feat"><span class="ico">🎯</span><b>Ton poste</b><span class="mut">Un poste de prédilection et des postes secondaires pour varier les plaisirs.</span></div>
      <div class="feat"><span class="ico">🙋</span><b>Les matchs</b><span class="mut">Inscris-toi, dis à quel poste tu veux jouer, ramène des invités. Ou fais un effectif rapide au bord du terrain.</span></div>
      <div class="feat"><span class="ico">🤝</span><b>Des équipes équilibrées</b><span class="mut">Les équipes se font toutes seules, en faisant tourner tout le monde.</span></div>
      <div class="feat"><span class="ico">🔔</span><b>Rien à oublier</b><span class="mut">Notifications, rappel la veille, ajout à l'agenda et partage WhatsApp.</span></div>
      <div class="feat"><span class="ico">📸</span><b>Les souvenirs</b><span class="mut">Photos des matchs, votes fun de la soirée et album de fin de saison.</span></div>
      <div class="feat"><span class="ico">🚫</span><b>Pas de classement</b><span class="mut">Aucune note, aucun palmarès : on est là pour s'amuser.</span></div>
    </div>`;
}

// ===== Test =====
function startQuiz() {
  const qs = shuffle(QUIZ).map(q => ({...q, type:"pos", o: shuffle(q.o)}));
  const sk = SKILLS.map(q => ({...q, type:"skill"}));
  // les questions profil sont mélangées dans le test
  const all = [...qs];
  sk.forEach(s => all.splice(Math.floor(Math.random() * (all.length + 1)), 0, s));
  // pied fort en dernier (sert à déterminer le côté)
  const foot = all.findIndex(q => q.k === "Pied fort"); all.push(all.splice(foot, 1)[0]);
  quizState = {qs: all, i: 0, score: {}, traits: {}};
  go("quiz");
}
function quiz() {
  if (!quizState) return go("home");
  const {qs, i} = quizState, q = qs[i];
  $("#app").innerHTML = `<div class="card quiz">
    <div class="bar"><div style="width:${i / qs.length * 100}%"></div></div>
    <p class="mut">Question ${i + 1} / ${qs.length}${q.type==="skill" ? " · " + q.k : ""}</p>
    <h2>${esc(q.q)}</h2>
    <div class="opts">${q.o.map((o, j) => `<button class="opt" onclick="answer(${j})">${esc(o[0])}</button>`).join("")}</div></div>`;
}
function answer(j) {
  const q = quizState.qs[quizState.i], o = q.o[j];
  if (q.type === "pos") for (const [k, v] of Object.entries(o[1])) quizState.score[k] = (quizState.score[k] || 0) + v;
  else quizState.traits[q.k] = o[1];
  quizState.i++;
  if (quizState.i < quizState.qs.length) return quiz();
  pendingProfile = computeProfile(quizState.score, quizState.traits);
  sessionStorage.setItem("fcv_pending", JSON.stringify(pendingProfile));
  quizState = null; go("result");
}
function computeProfile(s, traits) {
  const f = traits["Pied fort"], sc = {};
  const split = (k, r, l) => {
    const v = s[k] || 0;
    if (f === "Gauche") { sc[l] = v; sc[r] = v * 0.55; }
    else if (f === "Droit") { sc[r] = v; sc[l] = v * 0.55; }
    else { sc[r] = v * 0.9; sc[l] = v * 0.9; }
  };
  ["GB","DC","MDC","MC","MOC","BU"].forEach(k => sc[k] = s[k] || 0);
  split("LAT", "DD", "DG"); split("AIL", "AD", "AG");
  const ranked = Object.entries(sc).sort((a, b) => b[1] - a[1]).filter(e => e[1] > 0).map(e => e[0]);
  const main = ranked[0];
  // secondaires : les 3 suivants (pas le gardien comme secondaire si ce n'est pas un vrai profil de gardien)
  const secondary = ranked.slice(1).filter(p => p !== "GB" || sc.GB >= sc[main] * 0.6).slice(0, 3);
  return {main, secondary, traits};
}
function profileHtml(p) {
  return `<h3>Poste de prédilection</h3><span class="tag main profile-main">⭐ ${POS[p.main]}</span>
    <h3 style="margin-top:16px">Postes secondaires</h3>${p.secondary.map(s => `<span class="tag sec">${POS[s]}</span>`).join("") || '<span class="mut">—</span>'}
    <h3 style="margin-top:16px">Profil de jeu</h3>${Object.entries(p.traits).map(([k, v]) => `<span class="tag">${k} : <b>${esc(v)}</b></span>`).join("")}`;
}
function result() {
  if (!pendingProfile) return go("home");
  $("#app").innerHTML = `<div class="card"><h1>🎉 Voilà ton profil !</h1>${profileHtml(pendingProfile)}
    <p class="mut" style="margin-top:18px">Crée ton compte pour rejoindre l'équipe avec ce profil.</p>
    <button onclick="go('signup')">Créer mon compte</button> <button class="ghost" onclick="startQuiz()">Refaire le test</button></div>`;
}

// ===== Comptes =====
function signup() {
  if (!pendingProfile) return go("home");
  $("#app").innerHTML = `<div class="card" style="max-width:440px;margin:auto"><h1>Créer mon compte</h1>
    <label>Prénom / surnom</label><input id="nm">
    <label>Email</label><input id="em" type="email">
    <label>Mot de passe (6 caractères min.)</label><input id="pw" type="password">
    <label>Confirmer le mot de passe</label><input id="pw2" type="password">
    <p class="err" id="er"></p><button onclick="doSignup()">Créer le compte</button></div>`;
}
async function doSignup() {
  const nm = $("#nm").value.trim(), em = $("#em").value.trim().toLowerCase(), pw = $("#pw").value;
  const er = t => $("#er").textContent = t;
  if (!nm) return er("Indique ton prénom.");
  if (!/^\S+@\S+\.\S+$/.test(em)) return er("Email invalide.");
  if (pw.length < 6) return er("Mot de passe trop court.");
  if (pw !== $("#pw2").value) return er("Les mots de passe ne correspondent pas.");
  const {data, error} = await sb.auth.signUp({email: em, password: pw, options: {data: {name: nm, profile: pendingProfile, invite: sessionStorage.getItem("fcv_invite") || null}}});
  if (error) return er(error.message);
  sessionStorage.removeItem("fcv_pending"); pendingProfile = null;
  if (!data.session) return $("#app").innerHTML = `<div class="card"><h1>Vérifie tes mails</h1>
    <p class="mut">Un lien de confirmation a été envoyé à ${esc(em)}. Clique dessus puis connecte-toi : ton profil sera créé automatiquement.</p>
    <button onclick="go('login')">Se connecter</button></div>`;
  await ensureProfile(data.user); go("team"); setTimeout(maybeGuide, 600);
}
function login() {
  $("#app").innerHTML = `<div class="card" style="max-width:440px;margin:auto"><h1>Connexion</h1>
    <label>Email</label><input id="em" type="email"><label>Mot de passe</label><input id="pw" type="password">
    <p class="err" id="er"></p><button onclick="doLogin()">Se connecter</button>
    <p><a href="#" onclick="forgot();return false">Mot de passe oublié ?</a></p>
    <p class="mut">Pas encore de compte ? <a href="#home" style="color:var(--acc)">Passe d'abord le test</a>.</p></div>`;
}
async function forgot() {
  const em = $("#em").value.trim().toLowerCase();
  if (!/^\S+@\S+\.\S+$/.test(em)) return $("#er").textContent = "Tape d'abord ton email dans le champ ci-dessus.";
  const {error} = await sb.auth.resetPasswordForEmail(em, {redirectTo: location.origin + location.pathname});
  $("#er").textContent = "";
  $("#app").innerHTML = `<div class="card" style="max-width:440px;margin:auto"><h1>📧 Vérifie tes mails</h1>
    <p class="mut">${error ? "Erreur : " + esc(error.message) : `Si un compte existe pour <b>${esc(em)}</b>, un lien pour choisir un nouveau mot de passe vient d'être envoyé. Pense à regarder dans les spams.`}</p>
    <button class="ghost" onclick="login()">Retour à la connexion</button></div>`;
}
function newPassword() {
  history.replaceState(null, "", location.pathname);
  $("#app").innerHTML = `<div class="card" style="max-width:440px;margin:auto"><h1>🔑 Nouveau mot de passe</h1>
    <label>Nouveau mot de passe (6 caractères min.)</label><input id="np" type="password">
    <label>Confirmer</label><input id="np2" type="password">
    <p class="err" id="er"></p><button onclick="saveNewPassword()">Enregistrer</button></div>`;
}
async function saveNewPassword() {
  const pw = $("#np").value;
  if (pw.length < 6) return $("#er").textContent = "Mot de passe trop court.";
  if (pw !== $("#np2").value) return $("#er").textContent = "Les mots de passe ne correspondent pas.";
  const {error} = await sb.auth.updateUser({password: pw});
  if (error) return $("#er").textContent = error.message;
  recovering = false; alert("✅ Mot de passe changé !"); go("team");
}
async function doLogin() {
  const {data, error} = await sb.auth.signInWithPassword({email: $("#em").value.trim().toLowerCase(), password: $("#pw").value});
  if (error) return $("#er").textContent = "Email ou mot de passe incorrect.";
  await ensureProfile(data.user);
  if (!me()) return $("#er").textContent = "Aucun profil trouvé pour ce compte : passe d'abord le test.";
  go("team"); setTimeout(maybeGuide, 600);
}

// ===== Équipe =====
const played = id => db.matches.filter(m => !m.cancelled && m.date < today() && m.slots.includes(id)).length;
const nextMatch = () => db.matches.filter(m => !m.cancelled && m.date >= today()).sort((a, b) => a.date.localeCompare(b.date))[0];
function team() {
  const nm = nextMatch();
  $("#app").innerHTML = `<div class="card"><div class="row" style="justify-content:space-between"><h1 style="margin:0">L'équipe (${db.users.length})</h1>
    <button class="small" onclick="invitePal()">📨 Inviter un pote</button></div><div style="height:12px"></div>
    <table><tr><th>Joueur</th><th>Poste</th><th>Secondaires</th><th>Matchs joués</th>${nm ? `<th>Prochain match</th>` : ""}</tr>
    ${db.users.map(u => {
      const w = nm?.wishes?.[u.id];
      return `<tr style="cursor:pointer" onclick="go('player','${u.id}')"><td><div class="who">${avHtml(u)}<b>${esc(u.name)}</b>${u.number ? `<span class="num">${u.number}</span>` : ""}${u.is_admin ? ' <span title="Administrateur">🛡️</span>' : ""}${paused(u) ? ` <span class="tag" title="En pause jusqu'au ${fmtDate(u.pause_until)}">🩹 en pause</span>` : ""}</div></td><td><span class="tag main">${u.main}</span></td>
      <td>${u.secondary.map(s => `<span class="tag sec">${s}</span>`).join("")}</td><td class="mut">${played(u.id)} match(s)</td>
      ${nm ? `<td>${w?.dispo ? "✅ inscrit" + (w.pos ? ", veut " + w.pos : "") : '<span class="mut">pas inscrit</span>'}</td>` : ""}</tr>`;
    }).join("")}</table>
    <p class="mut">Postes : ${Object.entries(POS).map(([k, v]) => `${k} = ${v}`).join(" · ")}</p></div>`;
}

// ===== Prochain match : renvoie vers la page du match =====
function next() {
  const m = nextMatch();
  if (!m) return $("#app").innerHTML = `<div class="card"><h1>Prochain match</h1><p class="mut">Aucun match programmé.</p>
    <button onclick="go('compos')">Programmer un match</button></div>`;
  go("compo", m.id);
}

// ===== Matchs : match interne, équipe A contre équipe B =====
// slots = [équipe A..., équipe B...]
function layout(m) {
  const F = FORMATIONS[m.formation] || FORMATIONS["7 contre 7"];
  return [...F.map(f => [...f, "A"]), ...F.map(f => [...f, "B"])];
}
function slotsOf(m) {
  const L = layout(m);
  if (m.slots.length !== L.length) m.slots = L.map((_, i) => m.slots[i] || null);
  return L;
}
const posCount = (id, pos) => db.matches.filter(m => !m.cancelled && m.date < today()).reduce((n, m) => {
  const L = layout(m); return n + m.slots.filter((s, i) => s === id && L[i]?.[0] === pos).length;
}, 0);
// le créateur et ses 2 suppléants sont les seuls à pouvoir modifier le match
const isManager = m => m.created_by === myId || (m.deputies || []).includes(myId);
const joined = (u, m) => m.quick ? (m.present || []).includes(u.id) : m.wishes?.[u.id]?.dispo === true;
const available = joined;
// Invités : profil temporaire, seulement pour un match
const asPerson = g => ({id: g.id, name: g.name, main: g.pos || "MC", secondary: [], traits: {}, guest: true, invited_by: g.invited_by});
const guestsOf = m => (db.guests || []).filter(g => g.match_id === m.id).map(asPerson);
const person = id => db.users.find(u => u.id === id) || (db.guests || []).filter(g => g.id === id).map(asPerson)[0];
// tous ceux qui jouent ce match : membres inscrits + invités
const people = m => [...db.users.filter(u => joined(u, m)), ...guestsOf(m)];
const nameOf = id => esc(person(id)?.name || "?");
function compos() {
  const list = [...db.matches].sort((a, b) => b.date.localeCompare(a.date));
  const others = db.users.filter(u => u.id !== myId);
  const depSel = n => `<select id="dep${n}" style="width:auto"><option value="">Suppléant ${n}…</option>${others.map(u => `<option value="${u.id}">${esc(u.name)}</option>`).join("")}</select>`;
  $("#app").innerHTML = `<div class="card"><div class="row" style="justify-content:space-between"><h1 style="margin:0">📅 Matchs</h1><div class="row"><button class="small" onclick="startQuick()">⚡ Effectif rapide</button><button class="small ghost" onclick="go('history')">📜 Historique des équipes</button></div></div><div style="height:12px"></div>${list.length ? `<table>${list.map(m => { slotsOf(m);
      const n = people(m).length;
      return `<tr style="cursor:pointer" onclick="go('compo','${m.id}')"><td><b>${fmtDate(m.date)}${m.time ? " · " + m.time.slice(0, 5) : ""}</b><br><span class="mut">${m.place ? "📍 " + esc(m.place) : esc(m.opp)}</span></td><td>${m.formation}</td>
      <td>${m.cancelled ? '<span class="err">🚫 Annulé</span>' : `👥 ${n} ${m.quick ? "présent(s)" : "inscrit(s)"}`}${m.quick ? '<br><span class="tag">⚡ Effectif rapide</span>' : ""}</td><td>${joined(me(), m) ? "✅ J'y vais" : `<button class="small">Voir</button>`}</td></tr>`; }).join("")}</table>` : '<p class="mut">Aucun match.</p>'}</div>
    <details class="card newmatch"><summary><span>➕ Créer mon match</span><span class="mut">▾</span></summary><div class="row" style="margin-top:14px">
    <input id="dt" type="date" value="${today()}" style="width:auto"><input id="tm" type="time" value="19:00" style="width:auto"><input id="pl" value="Stade Hubert Rouger, Calvisson (30)" placeholder="📍 Lieu" style="width:auto;flex:1"><input id="op" placeholder="Remarque (facultatif)" style="width:auto;flex:1">
    <select id="fm" style="width:auto">${Object.keys(FORMATIONS).map(f => `<option ${f === "7 contre 7" ? "selected" : ""}>${f}</option>`).join("")}</select></div>
    <p class="mut" style="margin:4px 0">Choisis 2 suppléants qui pourront aussi gérer le match si tu oublies :</p>
    <div class="row">${depSel(1)}${depSel(2)}<button onclick="newMatch()">Créer le match</button></div><p class="err" id="er"></p></details>`;

}
async function newMatch() {
  const f = $("#fm").value, d1 = $("#dep1").value, d2 = $("#dep2").value;
  const need = Math.min(2, db.users.length - 1);
  const deps = [...new Set([d1, d2].filter(Boolean))];
  if (deps.length < need) return $("#er").textContent = need === 2 ? "Choisis 2 suppléants différents." : "Choisis un suppléant.";
  const {data, error} = await sb.from("matches").insert({date: $("#dt").value || today(), time: $("#tm").value || null, place: $("#pl").value.trim() || null, opp: $("#op").value.trim(), formation: f,
    slots: [...FORMATIONS[f], ...FORMATIONS[f]].map(() => null), deputies: deps}).select().single();
  fail(error); go("compo", data.id);
}
// 3 = poste souhaité ou de prédilection, 2 = secondaire, 1 = hors profil
function fit(u, pos, m) {
  const w = m.wishes?.[u.id];
  if (u.main === pos || w?.pos === pos) return 3;
  return u.secondary.includes(pos) ? 2 : 1;
}
// pied fort affiché sous le joueur : G = gaucher, D = droitier, G/D = les deux
const FOOT = {Gauche: ["G", "gaucher"], Droit: ["D", "droitier"], Ambidextre: ["G/D", "des deux pieds"]};
function footHtml(u) {
  const f = FOOT[u.traits?.["Pied fort"]];
  return f ? `<span class="ft ${f[0] === "G" ? "l" : f[0] === "D" ? "r" : "b"}" title="Pied fort : ${f[1]}">${f[0]}</span>` : "";
}
// ===== Maillot virtuel =====
const JCOLORS = ["#ff8a3d", "#ffc547", "#d93a2e", "#2f7de1", "#1b2a6b", "#2e9a44", "#7b4fd6", "#ff6fae", "#ffffff", "#1a1a1a"];
const JPATS = {uni: "Uni", rayures: "Rayures", cerceaux: "Cerceaux", moitie: "Moitié-moitié", bande: "Bande diagonale", col: "Manches et col"};
const SHIRT = "M30 8 L42 4 Q50 13 58 4 L70 8 L95 25 L84 44 L74 37 L74 95 L26 95 L26 37 L16 44 L5 25 Z";
let jid = 0;
function jerseySvg(j, num, w = 54) {
  const id = "j" + (++jid), c1 = j.c1 || "#ff8a3d", c2 = j.c2 || "#ffffff";
  const pat = {
    rayures: [20, 36, 52, 68].map(x => `<rect x="${x}" y="0" width="8" height="100" fill="${c2}"/>`).join(""),
    cerceaux: [30, 50, 70].map(y => `<rect x="0" y="${y}" width="100" height="10" fill="${c2}"/>`).join(""),
    moitie: `<rect x="50" y="0" width="50" height="100" fill="${c2}"/>`,
    bande: `<polygon points="20,0 40,0 90,100 70,100" fill="${c2}"/>`,
    col: `<polygon points="0,0 30,0 30,40 0,50" fill="${c2}"/><polygon points="70,0 100,0 100,50 70,40" fill="${c2}"/><path d="M40 3 Q50 16 60 3" stroke="${c2}" stroke-width="6" fill="none"/>`,
  }[j.pat] || "";
  const light = ["#ffffff", "#ffc547", "#ff6fae"].includes(c1) && !["moitie"].includes(j.pat);
  const txt = light ? "#1a1a1a" : "#ffffff";
  return `<svg viewBox="0 0 100 100" width="${w}" height="${w}" class="shirt"><defs><clipPath id="${id}"><path d="${SHIRT}"/></clipPath></defs>
    <g clip-path="url(#${id})"><rect width="100" height="100" fill="${c1}"/>${pat}</g>
    <path d="${SHIRT}" fill="none" stroke="#0007" stroke-width="2.5"/>
    ${num ? `<text x="50" y="${j.name ? 64 : 70}" text-anchor="middle" font-family="Baloo 2,sans-serif" font-weight="800" font-size="${j.name ? 30 : 36}" fill="${txt}" stroke="#0006" stroke-width="1.5" paint-order="stroke">${num}</text>` : ""}
    ${j.name ? `<text x="50" y="${num ? 84 : 66}" text-anchor="middle" font-family="Nunito,sans-serif" font-weight="800" font-size="12" fill="${txt}" stroke="#0006" stroke-width="1" paint-order="stroke">${esc(j.name.toUpperCase())}</text>` : ""}</svg>`;
}
const hasJersey = u => u?.jersey?.on;

function pitchHtml(m, L, team, edit) {
  return `<div class="card"><h3 style="text-align:center">Équipe ${team}</h3><div class="pitch${L.length > 22 ? " dense" : ""}">${L.map(([pos, x, y, t], i) => {
    if (t !== team) return "";
    const u = person(m.slots[i]);
    const jr = hasJersey(u), ph = u?.avatar && !jr;
    const inner = !u ? pos : `${jr ? jerseySvg(u.jersey, u.number, 46) : u.avatar ? "" : esc(u.name[0].toUpperCase())}${u.number && !jr ? `<span class="n">${u.number}</span>` : ""}<span class="p">${pos}</span>${footHtml(u)}${u.guest ? '<span class="gst">👋</span>' : ""}`;
    return `<div class="slot" style="left:${x}%;top:${y}%"><div class="dot ${u ? "filled f" + fit(u, pos, m) + (ph ? " photo" : "") + (jr ? " jersey" : "") : ""}"
      ${ph ? `style="background-image:url('${u.avatar}')"` : ""} ${edit ? `onclick="pick('${m.id}',${i})"` : 'style="cursor:default"'}>${inner}</div>
      <div class="nm">${u ? (gone(u, m) ? "❌ " : m.wishes?.[u.id]?.late ? "⏰ " : "") + esc(u.name) : "—"}</div></div>`;
  }).join("")}</div><div style="text-align:center;margin-top:10px">${teamTraits(m, team)}</div></div>`;
}
// Page "avant de rejoindre"
function lobby(m) {
  const n = people(m);
  $("#app").innerHTML = `<p><a href="#compos">← Retour aux matchs</a></p><div class="card hero">
    <h1>${fmtDate(m.date)}</h1>${whenWhere(m)}<p class="mut">${m.opp ? esc(m.opp) + " · " : ""}${m.formation} · 👥 ${n.length} inscrit(s)</p>
    <p>${n.map(u => avHtml(u)).join(" ") || '<span class="mut">Personne pour l\'instant, lance-toi !</span>'}</p>
    ${m.cancelled ? `<div class="cancelled">🚫 <b>Match annulé</b>${m.cancel_reason ? " : " + esc(m.cancel_reason) : ""}</div>` : `<button onclick="askJoin('${m.id}')">🙋 Rejoindre le match</button>`}</div>`;
}
const guestRow = () => `<div class="row guest-row"><input placeholder="Prénom de l'invité" class="g-name">
  <select class="g-pos"><option value="">Poste : peu importe</option>${Object.entries(POS).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select>
  <button class="small ghost" onclick="this.parentNode.remove()">✕</button></div>`;
function guestModal(id, title, sub, okLabel, onOk) {
  const d = document.createElement("div");
  d.className = "modal";
  d.innerHTML = `<div class="card"><h2>${title}</h2><p class="mut">${sub}</p>
    <div style="text-align:left;margin:14px 0"><b>👋 Tu viens avec des invités ?</b>
      <p class="mut" style="margin:4px 0 8px;font-size:13px">Des personnes qui ne viennent pas d'habitude : juste leur prénom, leur profil ne sert que pour ce match.</p>
      <div class="guests"></div><button class="small ghost" onclick="this.previousElementSibling.insertAdjacentHTML('beforeend', guestRow())">+ Ajouter un invité</button></div>
    <div class="row" style="justify-content:center"><button class="ok">${okLabel}</button>
    <button class="ghost" onclick="this.closest('.modal').remove()">Non</button></div></div>`;
  d.querySelector(".ok").onclick = async () => {
    const gs = [...d.querySelectorAll(".guest-row")].map(r => ({name: r.querySelector(".g-name").value.trim(), pos: r.querySelector(".g-pos").value})).filter(g => g.name);
    d.remove(); await onOk(gs);
  };
  document.body.appendChild(d);
}
function askJoin(id) {
  guestModal(id, "Tu es vraiment sûr de venir ?", "Les autres comptent sur toi pour faire les équipes 😉", "Oui, je viens !", gs => joinMatch(id, true, gs));
}
function askGuests(id) {
  guestModal(id, "Ajouter des invités", "Ils seront comptés dans l'effectif de ce match.", "Ajouter", gs => addGuests(id, gs));
}
async function addGuests(id, gs, refresh = true) {
  if (gs.length) fail((await sb.from("guests").insert(gs.map(g => ({match_id: id, invited_by: myId, name: g.name.slice(0, 40), pos: g.pos})))).error);
  if (refresh) { await loadAll(); compo(id); }
}
async function delGuest(mid, gid) {
  if (!confirm("Retirer cet invité du match ?")) return;
  const m = db.matches.find(x => x.id === mid), i = m.slots.indexOf(gid);
  fail((await sb.from("guests").delete().eq("id", gid)).error);
  if (i >= 0 && isManager(m)) { m.slots[i] = null; await saveSlots(m); }
  await loadAll(); compo(mid);
}
async function joinMatch(id, yes, guests = []) {
  const m = getM(id);
  fail((await sb.from("wishes").upsert({match_id: id, user_id: myId, dispo: yes, pos: m.wishes?.[myId]?.pos || ""})).error);
  if (yes && guests.length) await addGuests(id, guests, false);
  if (!yes) { // se désinscrire : on le retire aussi des équipes s'il y était
    const i = m.slots.indexOf(myId);
    if (i >= 0 && isManager(m)) { m.slots[i] = null; await saveSlots(m); }
  }
  await loadAll(); // la base a pu agrandir le format
  compo(id);
}
async function saveWish(id) {
  const pos = $("#p").value;
  fail((await sb.from("wishes").upsert({match_id: id, user_id: myId, dispo: true, pos})).error);
  getM(id).wishes[myId].pos = pos;
  $("#ok").textContent = "Enregistré ✔";
}
function compo(id) {
  const m = getM(id); if (!m) return go("compos");
  const u = me();
  if (!m.quick && !joined(u, m) && !isManager(m)) return lobby(m);
  const L = slotsOf(m), mgr = isManager(m);
  const players = people(m);
  const enough = players.length >= MIN_PLAYERS, edit = mgr && enough;
  const used = new Set(m.slots.filter(Boolean));
  const bench = players.filter(x => !used.has(x.id));
  const w = m.wishes?.[u.id] || {};
  const opts = [u.main, ...u.secondary, ...Object.keys(POS).filter(p => p !== u.main && !u.secondary.includes(p))];
  const others = db.users.filter(x => x.id !== m.created_by);
  $("#app").innerHTML = `<p><a href="#compos">← Retour aux matchs</a></p>
    <div class="card"><div class="row" style="justify-content:space-between">
    <h1 style="margin:0">${fmtDate(m.date)}${m.opp ? " — " + esc(m.opp) : ""} <span class="mut">(${m.formation})</span></h1>
    ${mgr ? `<div class="row"><button onclick="autoCompo('${id}')" ${enough ? "" : "disabled"}>⚡ Équipes auto (rotation)</button>
    <label class="mut" style="display:inline-flex;gap:6px;align-items:center;font-weight:600"><input type="checkbox" style="width:auto;margin:0" ${useAff() ? "checked" : ""} onchange="localStorage.setItem('fcv_aff',this.checked?1:0)">Tenir compte des affinités</label>
    <button class="ghost" onclick="notifyTeams('${id}')" ${m.slots.some(Boolean) ? "" : "disabled"}>📣 Prévenir : équipes prêtes</button><button class="ghost" onclick="clearCompo('${id}')">Vider</button>${m.cancelled ? `<button class="ghost" onclick="cancelMatch('${id}',false)">↩️ Rétablir le match</button>` : `<button class="ghost danger" onclick="cancelMatch('${id}',true)">🚫 Annuler le match</button>`}<button class="ghost" onclick="delMatch('${id}')">Supprimer</button></div>` : ""}</div>
    ${m.cancelled ? `<div class="cancelled">🚫 <b>Match annulé</b>${m.cancel_reason ? " : " + esc(m.cancel_reason) : ""}</div>` : ""}
    ${whenWhere(m)}
    <div class="row share"><a class="btn small wa" href="${waLink(m)}" target="_blank" rel="noopener">💬 Partager sur WhatsApp</a>
      <button class="small ghost" onclick="calMenu('${id}')">📅 Ajouter à mon agenda</button></div>
    ${mgr ? `<details class="mut" style="margin-bottom:8px"><summary style="cursor:pointer">✏️ Modifier l'heure / le lieu</summary><div class="row" style="margin-top:8px">
      <input id="etm" type="time" value="${m.time ? m.time.slice(0, 5) : ""}" style="width:auto;margin:0"><input id="epl" value="${esc(m.place || "")}" placeholder="📍 Lieu" style="flex:1;margin:0">
      <button class="small" onclick="saveWhere('${id}')">Enregistrer</button></div></details>` : ""}
    <p class="mut">Organisé par <b>${nameOf(m.created_by)}</b> · suppléants : ${(m.deputies || []).map(nameOf).join(", ") || "—"}</p>
    ${mgr ? `<p class="mut">Format : <select style="width:auto;margin:0" onchange="setFormat('${id}',this.value)">${Object.keys(FORMATIONS).map(f => `<option ${f === m.formation ? "selected" : ""}>${f}</option>`).join("")}</select>
      · Suppléants : ${[0, 1].map(k => `<select style="width:auto;margin:0" onchange="setDeputy('${id}',${k},this.value)"><option value="">—</option>${others.map(x => `<option value="${x.id}" ${(m.deputies || [])[k] === x.id ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</select>`).join(" ")}</p>` : ""}
    ${!enough ? `<p class="err">⏳ ${players.length}/${MIN_PLAYERS} inscrits : il faut au moins ${MIN_PLAYERS} joueurs (5 contre 5) pour faire les équipes.</p>` : ""}
    <p class="legend mut"><span>🟢 poste de prédilection / souhaité</span><span>🟡 poste secondaire</span><span>🔴 hors profil</span><span>🦶 G gaucher · D droitier · G/D les deux</span></p>
    <p class="legend mut">Sous chaque terrain : ${Object.entries(TRAIT_ICO).map(([k, v]) => `<span>${v} ${k}</span>`).join("")} — les équipes auto les répartissent équitablement.</p></div>
    ${m.quick ? presenceCard(m, mgr) : `<div class="card">${joined(u, m) ? `<div class="row"><b>✅ Tu es inscrit.</b> <span class="mut">Poste que je veux jouer :</span>
      <select id="p" style="width:auto;margin:0"><option value="">Peu importe</option>${opts.map(p => `<option value="${p}" ${w.pos === p ? "selected" : ""}>${POS[p]}${p === u.main ? " (prédilection)" : u.secondary.includes(p) ? " (secondaire)" : ""}</option>`).join("")}</select>
      <button class="small" onclick="saveWish('${id}')">Enregistrer</button><span id="ok" class="mut"></span>
      </div>
      ${m.date >= today() ? `<div class="row lastmin"><span class="mut">Imprévu ?</span>
        <select style="width:auto;margin:0" onchange="if(this.value)sayLate('${id}',+this.value)"><option value="">⏰ Je serai en retard…</option>${[5, 10, 15, 20, 30, 45].map(n => `<option value="${n}" ${w.late === n ? "selected" : ""}>~${n} min</option>`).join("")}</select>
        ${w.late ? `<button class="small ghost" onclick="sayLate('${id}',null)">Finalement à l'heure</button>` : ""}
        <button class="small ghost danger" onclick="dropOut('${id}')">❌ Je ne peux plus venir</button></div>` : ""}`
      : `<div class="row"><b>Tu n'es pas inscrit à ce match.</b><button class="small" onclick="askJoin('${id}')">🙋 Rejoindre</button></div>`}</div>`}
    <div class="grid2">${pitchHtml(m, L, "A", edit)}${pitchHtml(m, L, "B", edit)}</div>
    ${votesHtml(m)}
    ${chatHtml(m, mgr)}
    ${bibsHtml(m, mgr)}
    <div class="card"><div class="row" style="justify-content:space-between"><h3 style="margin:0">📸 Photos du match</h3>
      <label class="btn small" style="color:#3a1a10;padding:7px 14px;font-size:13px">+ Ajouter des photos<input type="file" accept="image/*" multiple style="display:none" onchange="uploadPhotos('${id}',this.files)"></label></div>
      <div class="gallery" id="gal-${id}"><span class="mut">Chargement…</span></div></div>
    <div class="grid2"><div class="card" id="picker"><p class="mut">${edit ? "Clique sur un poste du terrain pour choisir un joueur." : mgr ? "Les équipes pourront être faites quand il y aura assez d'inscrits." : "Seuls l'organisateur et ses suppléants peuvent faire les équipes."}</p></div>
    <div class="card"><div class="row" style="justify-content:space-between"><h3 style="margin:0">👥 Inscrits (${players.length})</h3>
      ${joined(u, m) ? `<button class="small ghost" onclick="askGuests('${id}')">+ Ajouter des invités</button>` : ""}</div>
      <div style="margin-top:10px">${players.map(x => `<span class="tag ${x.guest ? "guest" : ""}">${x.guest ? "👋 " : ""}${m.wishes?.[x.id]?.late ? "⏰ " : ""}${esc(x.name)} · ${x.main}${m.wishes?.[x.id]?.late ? ` <i>(retard ~${m.wishes[x.id].late} min)</i>` : ""}${m.wishes?.[x.id]?.pos ? " → veut " + m.wishes[x.id].pos : ""}${x.guest ? ` · <i>invité par ${nameOf(x.invited_by)}</i> <a href="#" title="L'inviter à créer son compte" onclick="inviteGuest('${x.id}');return false">📨</a>` : ""}${used.has(x.id) ? "" : " · <i>pas placé</i>"}${x.guest && (x.invited_by === myId || mgr) ? ` <a href="#" onclick="delGuest('${id}','${x.id}');return false">✕</a>` : ""}</span>`).join("") || '<span class="mut">—</span>'}</div></div></div>`;
  loadGallery(id);
  const box = document.querySelector(".chat-list"); if (box) box.scrollTop = box.scrollHeight;
  clearInterval(window.chatTimer);
  window.chatTimer = setInterval(() => refreshChat(id), 15000);
}
// ===== Effectif rapide : match fait au bord du terrain, visible par toute l'équipe =====
// L'organisateur coche lui-même les présents (colonne "present"), ajoute les invités et fait les équipes.
const getM = id => db.matches.find(x => x.id === id);
function startQuick() {
  if (confirm("Créer un effectif rapide pour aujourd'hui ? Il sera visible par toute l'équipe.")) quick();
}
async function quick() {
  const now = new Date().toTimeString().slice(0, 5);
  const {data, error} = await sb.from("matches").insert({date: today(), time: now, place: "Stade Hubert Rouger, Calvisson (30)", opp: "",
    formation: "5 contre 5", quick: true, present: [], slots: Array(10).fill(null), deputies: []}).select().single();
  fail(error); await loadAll(); go("compo", data.id);
}
const fmtFor = n => { const w = Math.min(16, Math.max(5, Math.ceil(n / 2))); return w === 11 ? "11 contre 11 (4-4-2)" : w + " contre " + w; };
// enregistre les présents et adapte le format au nombre de joueurs
async function savePresent(m, present) {
  m.present = present;
  const patch = {present, slots: m.slots.map(s => !s || present.includes(s) || guestsOf(m).some(g => g.id === s) ? s : null)};
  const f = fmtFor(people(m).length);
  if (f !== m.formation) { patch.formation = f; patch.slots = [...FORMATIONS[f], ...FORMATIONS[f]].map(() => null); }
  fail((await sb.from("matches").update(patch).eq("id", m.id)).error);
  Object.assign(m, patch); compo(m.id);
}
const qToggle = (id, uid) => { const m = getM(id), p = m.present || []; savePresent(m, p.includes(uid) ? p.filter(x => x !== uid) : [...p, uid]); };
const qAll = (id, on) => savePresent(getM(id), on ? db.users.map(u => u.id) : []);
async function qAddGuest(id) {
  const n = $("#qg").value.trim(); if (!n) return;
  fail((await sb.from("guests").insert({match_id: id, invited_by: myId, name: n.slice(0, 40), pos: $("#qgp").value})).error);
  await loadAll(); const m = getM(id); await savePresent(m, m.present || []); $("#qg")?.focus();
}
function presenceCard(m, mgr) {
  if (!mgr) return `<div class="card"><b>⚡ Effectif fait au bord du terrain</b> par ${nameOf(m.created_by)}.
    <span class="mut">${joined(me(), m) ? "✅ Tu fais partie des présents." : "Tu n'es pas dans les présents."}</span></div>`;
  const id = m.id, gs = guestsOf(m);
  return `<div class="card"><div class="row" style="justify-content:space-between"><h3 style="margin:0">✅ Présents (${people(m).length})</h3>
      <div class="row"><button class="small ghost" onclick="qAll('${id}',true)">Tout le monde</button><button class="small ghost" onclick="qAll('${id}',false)">Personne</button></div></div>
    <p class="mut" style="margin:6px 0 0">Touche les prénoms des présents. Le format s'adapte au nombre de joueurs.</p>
    <div style="margin-top:10px">${db.users.map(u => `<button class="chip ${(m.present || []).includes(u.id) ? "on" : ""}" onclick="qToggle('${id}','${u.id}')">${esc(u.name)}</button>`).join("")}</div>
    <h3 style="margin-top:16px">👋 Invités</h3>
    <div>${gs.map(g => `<span class="tag guest">👋 ${esc(g.name)}${g.main ? " · " + g.main : ""} <a href="#" onclick="delGuest('${id}','${g.id}');return false">✕</a></span>`).join("") || '<span class="mut">Aucun invité.</span>'}</div>
    <div class="row guest-row" style="margin-top:10px"><input id="qg" placeholder="Prénom de l'invité" onkeydown="if(event.key==='Enter')qAddGuest('${id}')">
      <select id="qgp"><option value="">Poste : peu importe</option>${Object.entries(POS).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select>
      <button class="small" onclick="qAddGuest('${id}')">+ Ajouter</button></div></div>`;
}

function teamHistory() {
  const ms = db.matches.filter(m => !m.cancelled && m.date < today() && m.slots.some(Boolean)).sort((a, b) => b.date.localeCompare(a.date));
  const team = (m, t) => { const L = layout(m); return m.slots.map((id, i) => id && L[i]?.[3] === t ? person(id) : null).filter(Boolean)
    .map(u => `<span class="tag ${u.id === myId ? "sec" : ""}">${u.guest ? "👋 " : ""}${esc(u.name)}</span>`).join(""); };
  $("#app").innerHTML = `<p><a href="#compos">← Retour aux matchs</a></p><h1>📜 Historique des équipes</h1>
    <p class="mut">Les compositions jouées. Les équipes auto évitent de remettre ensemble ceux qui l'étaient aux 3 derniers matchs.</p>` +
    (ms.length ? ms.map(m => `<div class="card"><h3 style="cursor:pointer" onclick="go('compo','${m.id}')">${fmtDate(m.date)} · ${m.formation}</h3>
      <div class="grid2"><div><b>🟠 Équipe A</b>${m.bibs === "A" ? " 🦺" : ""}<div>${team(m, "A")}</div></div><div><b>🔵 Équipe B</b>${m.bibs === "B" ? " 🦺" : ""}<div>${team(m, "B")}</div></div></div></div>`).join("")
      : '<div class="card"><p class="mut">Pas encore de match joué avec des équipes.</p></div>');
}
async function cancelMatch(id, yes) {
  let reason = null;
  if (yes) { reason = prompt("Annuler le match ? Tous les inscrits seront prévenus.\n\nRaison (facultatif, ex : pluie, terrain fermé) :"); if (reason === null) return; }
  else if (!confirm("Rétablir ce match ?")) return;
  fail((await sb.from("matches").update({cancelled: yes, cancel_reason: reason?.trim() || null}).eq("id", id)).error);
  sb.functions.invoke("notify", {body: {type: yes ? "cancelled" : "restored", match_id: id}});
  await loadAll(); compo(id);
}
async function setFormat(id, f) {
  const m = getM(id);
  if (m.slots.some(Boolean) && !confirm("Changer le format vide les équipes. Continuer ?")) return compo(id);
  m.formation = f; m.slots = [];
  const L = slotsOf(m);
  fail((await sb.from("matches").update({formation: f, slots: L.map(() => null)}).eq("id", id)).error);
  compo(id);
}
async function setDeputy(id, k, uid) {
  const m = getM(id);
  const d = [...(m.deputies || [])]; d[k] = uid || null;
  m.deputies = [...new Set(d.filter(Boolean))];
  fail((await sb.from("matches").update({deputies: m.deputies}).eq("id", id)).error);
  compo(id);
}
function pick(id, i) {
  const m = getM(id), L = slotsOf(m), pos = L[i][0];
  const c = people(m).map(u => ({u, f: fit(u, pos, m), p: posCount(u.id, pos)}))
    .sort((a, b) => b.f - a.f || a.p - b.p);
  const lbl = {3: "🟢", 2: "🟡", 1: "🔴"};
  $("#picker").innerHTML = `<h3>Équipe ${L[i][3]} · ${POS[pos]}</h3><table>${c.map(({u, f, p}) => {
    const at = m.slots.indexOf(u.id);
    return `<tr><td>${lbl[f]} ${avHtml(u)} <b>${esc(u.name)}</b>${u.number ? ` <span class="num">${u.number}</span>` : ""}<br><span class="mut">${u.main} · ${u.secondary.join(", ")}${m.wishes?.[u.id]?.pos ? " · veut " + m.wishes[u.id].pos : ""}</span></td>
    <td class="mut">${p} fois à ce poste${at >= 0 ? `<br>placé ${L[at][0]} (${L[at][3]})` : ""}</td>
    <td><button class="small" onclick="setSlot('${id}',${i},'${u.id}')">Placer</button></td></tr>`;
  }).join("")}</table><button class="ghost small" onclick="setSlot('${id}',${i},'')">Laisser vide</button>`;
}
async function setSlot(id, i, userId) {
  const m = getM(id);
  const prev = m.slots.indexOf(userId);
  if (userId && prev >= 0) m.slots[prev] = m.slots[i]; // échange si déjà placé
  m.slots[i] = userId || null; compo(id); await saveSlots(m);
}
async function autoCompo(id) {
  const m = getM(id), L = slotsOf(m);
  const players = shuffle(people(m));
  if (players.length < MIN_PLAYERS) return;
  // score : poste voulu / prédilection / secondaire, malus si déjà beaucoup joué à ce poste (rotation), aléa pour varier
  const pairs = [];
  L.forEach(([pos], i) => players.forEach(u => {
    const w = m.wishes?.[u.id]?.pos === pos, f = fit(u, pos, m);
    let s = (w ? 7 : 0) + (u.main === pos ? 5 : 0) + (f === 2 ? 3 : 0) + (f === 1 ? -6 : 0) - posCount(u.id, pos) * 0.6 + Math.random() * 2;
    if (pos === "GB" && f === 1) s -= 10;
    pairs.push({i, u: u.id, s});
  }));
  pairs.sort((a, b) => b.s - a.s);
  const slots = L.map(() => null), taken = new Set();
  for (const p of pairs) if (!slots[p.i] && !taken.has(p.u)) { slots[p.i] = p.u; taken.add(p.u); }
  balance(slots, L.length / 2);
  m.slots = slots; compo(id); await saveSlots(m);
}
// ===== Heure et lieu =====
function whenWhere(m) {
  if (!m.time && !m.place) return "";
  const maps = m.place ? "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(m.place) : "";
  return `<p class="where">${m.time ? `<span>🕖 <b>${m.time.slice(0, 5)}</b></span>` : ""}${m.place ? `<a href="${maps}" target="_blank" rel="noopener">📍 ${esc(m.place)} <span class="mut">· Itinéraire ↗</span></a>` : ""}</p>`;
}
async function saveWhere(id) {
  const patch = {time: $("#etm").value || null, place: $("#epl").value.trim() || null};
  fail((await sb.from("matches").update(patch).eq("id", id)).error);
  Object.assign(getM(id), patch); compo(id);
}

// ===== Inviter un pote / un invité à devenir membre =====
async function shareText(text, url) {
  if (navigator.share) { try { await navigator.share({text, url}); return; } catch (e) { if (e.name === "AbortError") return; } }
  window.open("https://wa.me/?text=" + encodeURIComponent(text + " " + url), "_blank");
}
function invitePal() {
  const u = new URL(SITE); u.searchParams.set("from", me().name);
  shareText(`⚽ Viens jouer avec nous au FC Vidourle ! Passe le petit test pour trouver ton poste et inscris-toi aux matchs :`, u.toString());
}
function inviteGuest(gid) {
  const g = (db.guests || []).find(x => x.id === gid); if (!g) return;
  const u = new URL(SITE); u.searchParams.set("invite", gid); u.searchParams.set("from", me().name);
  shareText(`⚽ Salut ${g.name} ! Tu as joué avec nous, rejoins l'équipe sur l'appli du FC Vidourle : passe le test, crée ton compte et tes matchs seront gardés.`, u.toString());
}

// ===== Partage WhatsApp =====
const SITE = location.origin + location.pathname;
function waLink(m) {
  const L = layout(m), team = t => m.slots.map((id, i) => id && L[i]?.[3] === t ? `${L[i][0]} ${person(id)?.name || ""}` : null).filter(Boolean);
  let txt = `⚽ *Match ${fmtDate(m.date)}*${m.time ? " à " + m.time.slice(0, 5).replace(":", "h") : ""}\n` +
    (m.place ? `📍 ${m.place}\n` : "") + `${m.formation} · 👥 ${people(m).length} inscrit(s)\n`;
  if (m.slots.some(Boolean)) txt += `\n🟠 *Équipe A* : ${team("A").join(", ")}\n🔵 *Équipe B* : ${team("B").join(", ")}\n` + (m.bibs ? `🦺 Chasubles : équipe ${m.bibs}\n` : "");
  txt += `\n👉 ${SITE}#compo/${m.id}`;
  return "https://wa.me/?text=" + encodeURIComponent(txt);
}

// ===== Agenda =====
function matchTimes(m) {
  const start = new Date(`${m.date}T${(m.time || "19:00").slice(0, 5)}:00`); // heure locale (France)
  return [start, new Date(start.getTime() + 90 * 60000)];
}
const icsDate = d => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
function calMenu(id) {
  const m = getM(id), [a, b] = matchTimes(m), title = "⚽ Match FC Vidourle (" + m.formation + ")";
  const details = "Page du match : " + SITE + "#compo/" + m.id;
  const g = "https://calendar.google.com/calendar/render?action=TEMPLATE&text=" + encodeURIComponent(title) + "&dates=" + icsDate(a) + "/" + icsDate(b) +
    "&details=" + encodeURIComponent(details) + "&location=" + encodeURIComponent(m.place || "");
  const d = document.createElement("div"); d.className = "modal"; d.onclick = e => e.target === d && d.remove();
  d.innerHTML = `<div class="card"><h2>📅 Ajouter à mon agenda</h2><div style="display:grid;gap:10px">
    <a class="btn" href="${g}" target="_blank" rel="noopener" style="text-align:center;text-decoration:none">Google Agenda</a>
    <button onclick="downloadIcs('${id}')">iPhone / Outlook / autre (.ics)</button>
    <button class="ghost" onclick="this.closest('.modal').remove()">Fermer</button></div></div>`;
  document.body.appendChild(d);
}
function downloadIcs(id) {
  const m = getM(id), [a, b] = matchTimes(m);
  const esc2 = t => String(t).replace(/[,;\\]/g, c => "\\" + c);
  const ics = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//FC Vidourle//Orga//FR", "BEGIN:VEVENT", "UID:" + m.id + "@fcvidourle",
    "DTSTAMP:" + icsDate(new Date()), "DTSTART:" + icsDate(a), "DTEND:" + icsDate(b), "SUMMARY:" + esc2("⚽ Match FC Vidourle (" + m.formation + ")"),
    "LOCATION:" + esc2(m.place || ""), "DESCRIPTION:" + esc2("Page du match : " + SITE + "#compo/" + m.id),
    "BEGIN:VALARM", "TRIGGER:-PT2H", "ACTION:DISPLAY", "DESCRIPTION:Match dans 2h", "END:VALARM", "END:VEVENT", "END:VCALENDAR"].join("\r\n");
  const url = URL.createObjectURL(new Blob([ics], {type: "text/calendar"}));
  const l = document.createElement("a"); l.href = url; l.download = "match-" + m.date + ".ics"; l.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

// ===== Imprévus de dernière minute =====
const gone = (u, m) => !u.guest && !joined(u, m); // placé dans une équipe mais désinscrit
async function sayLate(id, min) {
  fail((await sb.from("wishes").update({late: min}).match({match_id: id, user_id: myId})).error);
  if (min) sb.functions.invoke("notify", {body: {type: "late", match_id: id, minutes: min}});
  await loadAll(); compo(id);
}
async function dropOut(id) {
  if (!confirm("Tu ne peux plus venir ? L'organisateur sera prévenu.")) return;
  await sb.functions.invoke("notify", {body: {type: "dropout", match_id: id}});
  await joinMatch(id, false);
}

// ===== Discussion sous le match =====
const msgsOf = m => (db.messages || []).filter(x => x.match_id === m.id);
const fmtTime = t => new Date(t).toLocaleString("fr-FR", {weekday: "short", hour: "2-digit", minute: "2-digit"});
function chatItems(m, mgr) {
  return msgsOf(m).map(x => { const u = person(x.user_id); return `<div class="msg ${x.user_id === myId ? "me" : ""}">
    ${u ? avHtml(u) : ""}<div class="bubble"><b>${nameOf(x.user_id)}</b> <span class="mut">${fmtTime(x.created_at)}</span>
    ${x.user_id === myId || mgr ? `<a href="#" class="del" onclick="delMsg('${m.id}','${x.id}');return false">✕</a>` : ""}<br>${esc(x.body)}</div></div>`; }).join("")
    || '<p class="mut">Pas encore de message. Lance la discussion !</p>';
}
function chatHtml(m, mgr) {
  return `<div class="card"><h3>💬 Discussion</h3><div class="chat-list">${chatItems(m, mgr)}</div>
    <div class="row chat-input"><input id="msg" maxlength="500" placeholder="Écris un message…" onkeydown="if(event.key==='Enter')sendMsg('${m.id}')">
    <button class="small" onclick="sendMsg('${m.id}')">Envoyer</button></div></div>`;
}
async function sendMsg(id) {
  const t = $("#msg").value.trim(); if (!t) return;
  fail((await sb.from("messages").insert({match_id: id, user_id: myId, body: t.slice(0, 500)})).error);
  $("#msg").value = ""; await refreshChat(id); $("#msg")?.focus();
}
async function delMsg(mid, id) {
  if (!confirm("Supprimer ce message ?")) return;
  fail((await sb.from("messages").delete().eq("id", id)).error); refreshChat(mid);
}
async function refreshChat(id) {
  const box = document.querySelector(".chat-list");
  if (!box || !location.hash.includes(id)) return clearInterval(window.chatTimer);
  const {data} = await sb.from("messages").select("*").eq("match_id", id).order("created_at");
  if (!data) return;
  db.messages = [...(db.messages || []).filter(x => x.match_id !== id), ...data];
  const m = getM(id), atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
  box.innerHTML = chatItems(m, isManager(m)); if (atBottom) box.scrollTop = box.scrollHeight;
}


// ===== Votes fun après le match =====
const VOTE_CATS = {geste: "🎩 Geste du match", parade: "🧤 Parade de la soirée", fun: "😂 Moment le plus drôle", combat: "🦁 Le guerrier du soir"};
const votesOf = m => (db.votes || []).filter(v => v.match_id === m.id);
function votesHtml(m) {
  if (m.date > today()) return "";
  const vs = votesOf(m), canVote = joined(me(), m), ppl = people(m).filter(x => x.id !== myId);
  return `<div class="card"><h3>🏆 Les votes de la soirée</h3><p class="mut">Pour rire, pas pour noter : un vote par catégorie, pas pour soi-même.</p>
    <div class="votes">${Object.entries(VOTE_CATS).map(([k, label]) => {
      const c = {}; vs.filter(v => v.category === k).forEach(v => c[v.target] = (c[v.target] || 0) + 1);
      const top = Object.entries(c).sort((a, b) => b[1] - a[1]);
      const mine = vs.find(v => v.category === k && v.voter === myId)?.target || "";
      return `<div class="vote"><b>${label}</b>
        ${top.length ? `<div class="winner">${top[0][1] === top[1]?.[1] ? "Égalité : " + top.filter(t => t[1] === top[0][1]).map(t => nameOf(t[0])).join(", ") : "👑 " + nameOf(top[0][0])} <span class="mut">(${top[0][1]} vote${top[0][1] > 1 ? "s" : ""})</span></div>` : '<div class="mut">Pas encore de vote</div>'}
        ${canVote ? `<select onchange="vote('${m.id}','${k}',this.value)"><option value="">Mon vote…</option>${ppl.map(x => `<option value="${x.id}" ${mine === x.id ? "selected" : ""}>${x.guest ? "👋 " : ""}${esc(x.name)}</option>`).join("")}</select>` : ""}</div>`;
    }).join("")}</div></div>`;
}
async function vote(mid, cat, target) {
  if (target) fail((await sb.from("votes").upsert({match_id: mid, voter: myId, category: cat, target})).error);
  else fail((await sb.from("votes").delete().match({match_id: mid, voter: myId, category: cat})).error);
  await loadAll(); compo(mid);
}

// ===== Statistiques perso =====
// avec qui on a le plus joué (même équipe / en face), membres seulement
function mates(id, ms) {
  const w = {}, v = {};
  ms.forEach(m => { const L = layout(m), i = m.slots.indexOf(id); if (i < 0 || !L[i]) return;
    m.slots.forEach((s, j) => { if (!s || s === id || !L[j] || !db.users.some(u => u.id === s)) return;
      const o = L[j][3] === L[i][3] ? w : v; o[s] = (o[s] || 0) + 1; }); });
  const top = o => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, 3);
  return {with: top(w), vs: top(v)};
}
const matesTags = l => l.map(([t, n]) => `<span class="tag">${avHtml(person(t))} ${nameOf(t)} · <b>${n}</b></span>`).join("");
function statsHtml(id) {
  const past = db.matches.filter(m => !m.cancelled && m.date < today()).sort((a, b) => a.date.localeCompare(b.date));
  const was = past.map(m => joined({id}, m));
  const pres = was.filter(Boolean).length;
  let cur = 0, best = 0, run = 0;
  was.forEach(x => { run = x ? run + 1 : 0; best = Math.max(best, run); });
  for (let i = was.length - 1; i >= 0 && was[i]; i--) cur++;
  const counts = {};
  past.forEach(m => { const L = layout(m); m.slots.forEach((s, i) => { if (s === id && L[i]) counts[L[i][0]] = (counts[L[i][0]] || 0) + 1; }); });
  const troph = {};
  past.concat(db.matches.filter(m => m.date === today())).forEach(m => {
    for (const k of Object.keys(VOTE_CATS)) {
      const c = {}; votesOf(m).filter(v => v.category === k).forEach(v => c[v.target] = (c[v.target] || 0) + 1);
      const mx = Math.max(0, ...Object.values(c));
      if (mx && c[id] === mx) troph[k] = (troph[k] || 0) + 1;
    }
  });
  const tile = (n, l) => `<div class="stat"><b>${n}</b><span>${l}</span></div>`;
  return `<div class="card"><h2>📊 Statistiques</h2>
    <div class="stats">${tile(pres, "présence" + (pres > 1 ? "s" : ""))}${tile(past.length ? Math.round(pres / past.length * 100) + "%" : "—", "des matchs")}${tile(cur, "d'affilée en ce moment")}${tile(best, "meilleure série")}</div>
    <h3 style="margin-top:18px">Postes joués</h3>${Object.keys(counts).length
      ? Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([p, n]) => `<span class="tag">${POS[p]} : <b>${n}</b></span>`).join("")
      : '<p class="mut">Pas encore de match joué.</p>'}
    <h3 style="margin-top:18px">Trophées des votes</h3>${Object.keys(troph).length
      ? Object.entries(troph).map(([k, n]) => `<span class="tag sec">${VOTE_CATS[k]} × ${n}</span>`).join("")
      : '<p class="mut">Aucun pour l\'instant.</p>'}
    ${(() => { const mt = mates(id, past); return mt.with.length || mt.vs.length ? `<h3 style="margin-top:18px">🤝 Joue le plus avec</h3>${matesTags(mt.with) || '<span class="mut">—</span>'}
      <h3 style="margin-top:14px">⚔️ Joue le plus contre</h3>${matesTags(mt.vs) || '<span class="mut">—</span>'}` : ""; })()}
    <div style="margin-top:18px"><button class="small" onclick="go('recap','${id}')">🎬 Rétrospective de la saison</button></div></div>`;
}

// ===== Rétrospective de la saison (façon "bilan de l'année") =====
function recap(id) {
  id = id || myId; const u = person(id); if (!u) return go("team");
  const y = seasonOf(today()), all = db.matches.filter(m => !m.cancelled && m.date <= today() && seasonOf(m.date) === y).sort((a, b) => a.date.localeCompare(b.date));
  const mine = all.filter(m => joined({id}, m)), mt = mates(id, mine), mine1 = id === myId;
  const pos = {}; mine.forEach(m => { const L = layout(m), i = m.slots.indexOf(id); if (i >= 0 && L[i]) pos[L[i][0]] = (pos[L[i][0]] || 0) + 1; });
  const fav = Object.entries(pos).sort((a, b) => b[1] - a[1])[0];
  let best = 0, run = 0; all.forEach(m => { run = joined({id}, m) ? run + 1 : 0; best = Math.max(best, run); });
  const troph = {}; mine.forEach(m => { for (const k of Object.keys(VOTE_CATS)) {
    const c = {}; votesOf(m).filter(v => v.category === k).forEach(v => c[v.target] = (c[v.target] || 0) + 1);
    const mx = Math.max(0, ...Object.values(c)); if (mx && c[id] === mx) troph[k] = (troph[k] || 0) + 1; } });
  const goals = mine.reduce((a, m) => a + people(m).length, 0);
  const tu = mine1 ? "Tu as" : esc(u.name) + " a";
  const slide = (big, txt, cls = "") => `<div class="card recap ${cls}"><div class="bigtxt">${big}</div><p>${txt}</p></div>`;
  $("#app").innerHTML = `<p><a href="#${mine1 ? "profile" : "player/" + id}">← Retour</a></p>
    <div class="card hero recap-hero">${avHtml(u, "big")}<h1>La saison <em>${y}-${y + 1}</em></h1><p class="mut">de ${esc(u.name)}</p></div>` +
    (!mine.length ? '<div class="card"><p class="mut">Pas encore de match joué cette saison. Rendez-vous sur le terrain ! ⚽</p></div>' :
    slide(mine.length, `${tu} joué <b>${mine.length} match${mine.length > 1 ? "s" : ""}</b> sur ${all.length} cette saison${all.length ? ` (${Math.round(mine.length / all.length * 100)}%)` : ""}.`) +
    slide("📅", `Premier match le <b>${fmtDate(mine[0].date)}</b>${mine.length > 1 ? `, dernier le <b>${fmtDate(mine[mine.length - 1].date)}</b>` : ""}`) +
    (best > 1 ? slide("🔥 " + best, `matchs d'affilée : ${mine1 ? "ta" : "sa"} <b>meilleure série</b> de la saison.`) : "") +
    (fav ? slide(fav[0], `${mine1 ? "Ton" : "Son"} poste le plus joué : <b>${POS[fav[0]]}</b> (${fav[1]} fois).`) : "") +
    (mt.with.length ? slide("🤝", `${mine1 ? "Tes" : "Ses"} coéquipiers les plus fréquents<br>${matesTags(mt.with)}`) : "") +
    (mt.vs.length ? slide("⚔️", `${mine1 ? "Tes" : "Ses"} adversaires les plus fréquents<br>${matesTags(mt.vs)}`) : "") +
    slide("👥 " + goals, `joueurs croisés sur le terrain au total (en comptant chaque match).`) +
    (Object.keys(troph).length ? slide("🏆", `Trophées des votes<br>${Object.entries(troph).map(([k, n]) => `<span class="tag sec">${VOTE_CATS[k]} × ${n}</span>`).join("")}`) : "") +
    `<div class="card recap"><div class="bigtxt">💛</div><p>Merci pour cette saison${mine1 ? "" : ", " + esc(u.name)} !</p>
      <button class="small wa" onclick="shareText('🎬 Ma saison au FC Vidourle : ${mine.length} match(s)${fav ? ", surtout " + POS[fav[0]] : ""}${best > 1 ? ", meilleure série " + best : ""} ⚽', SITE)">💬 Partager</button></div>`);
}

// ===== Galerie photos (Supabase Storage, dossier par match) =====
const BUCKET = "photos";
async function loadGallery(matchId) {
  const el = document.getElementById("gal-" + matchId); if (!el) return;
  const {data, error} = await sb.storage.from(BUCKET).list(matchId, {sortBy: {column: "created_at", order: "desc"}});
  if (error) return el.innerHTML = `<span class="err">${esc(error.message)}</span>`;
  const files = (data || []).filter(f => f.name.endsWith(".jpg"));
  const paths = files.map(f => matchId + "/" + f.name);
  const signed = paths.length ? (await sb.storage.from(BUCKET).createSignedUrls(paths, 3600)).data || [] : [];
  el.innerHTML = files.length ? files.map((f, k) => {
    const path = paths[k], url = signed[k]?.signedUrl || "";
    const mine = f.name.split("_")[1]?.startsWith(myId);
    return `<div class="ph"><img src="${url}" loading="lazy" onclick="lightbox('${url}')">${mine ? `<button class="small ghost" title="Supprimer" onclick="delPhoto('${matchId}','${path}')">✕</button>` : ""}</div>`;
  }).join("") : '<span class="mut">Pas encore de photo. Ajoute les tiennes !</span>';
}
// redimensionne (1600 px max) avant l'envoi pour rester léger
function shrink(file, max = 1600) {
  return new Promise((ok, ko) => {
    const img = new Image();
    img.onload = () => {
      const r = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement("canvas");
      c.width = Math.round(img.width * r); c.height = Math.round(img.height * r);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(img.src);
      c.toBlob(ok, "image/jpeg", 0.82);
    };
    img.onerror = ko; img.src = URL.createObjectURL(file);
  });
}
async function uploadPhotos(matchId, files) {
  const el = document.getElementById("gal-" + matchId);
  for (const [i, f] of [...files].entries()) {
    if (el) el.insertAdjacentHTML("afterbegin", `<span class="mut" id="up${i}">Envoi ${i + 1}/${files.length}…</span>`);
    const blob = await shrink(f);
    const {error} = await sb.storage.from(BUCKET).upload(`${matchId}/${Date.now()}_${myId}.jpg`, blob, {contentType: "image/jpeg"});
    if (error) { alert("Erreur d'envoi : " + error.message); break; }
  }
  loadGallery(matchId);
}
async function delPhoto(matchId, path) {
  if (!confirm("Supprimer cette photo ?")) return;
  fail((await sb.storage.from(BUCKET).remove([path])).error); loadGallery(matchId);
}
function lightbox(url) {
  const d = document.createElement("div"); d.className = "modal"; d.onclick = () => d.remove();
  d.innerHTML = `<img src="${url}" style="max-width:95vw;max-height:90vh;border-radius:14px;box-shadow:var(--shadow)">`;
  document.body.appendChild(d);
}
function photos() {
  const list = [...db.matches].filter(m => m.date <= today()).sort((a, b) => b.date.localeCompare(a.date));
  const seasons = [...new Set(db.matches.filter(m => m.date <= today()).map(m => seasonOf(m.date)))].sort().reverse();
  $("#app").innerHTML = `<div class="row" style="justify-content:space-between;margin-bottom:14px"><h1 style="margin:0">📸 Galerie</h1>
    <div class="row">${seasons.map(y => `<button class="small" onclick="go('album','${y}')">📖 Album ${y}-${y + 1}</button>`).join("")}</div></div>` + (list.length ? list.map(m => `<div class="card"><div class="row" style="justify-content:space-between">
    <h3 style="margin:0;cursor:pointer" onclick="go('compo','${m.id}')">${fmtDate(m.date)}${m.opp ? " — " + esc(m.opp) : ""}</h3>
    <label class="btn small" style="color:#3a1a10;padding:7px 14px;font-size:13px">+ Ajouter<input type="file" accept="image/*" multiple style="display:none" onchange="uploadPhotos('${m.id}',this.files)"></label></div>
    <div class="gallery" id="gal-${m.id}"><span class="mut">Chargement…</span></div></div>`).join("") : '<div class="card"><p class="mut">Aucun match joué pour l\'instant.</p></div>');
  list.forEach(m => loadGallery(m.id));
}

// ===== Album de fin de saison (saison = 1er août -> 31 juillet) =====
const seasonOf = d => { const [y, mo] = d.split("-").map(Number); return mo >= 8 ? y : y - 1; };
async function album(arg) {
  const y = +arg || seasonOf(today());
  const ms = db.matches.filter(m => !m.cancelled && m.date <= today() && seasonOf(m.date) === y).sort((a, b) => a.date.localeCompare(b.date));
  const ppl = new Set(), guests = new Set(); let goals = 0;
  ms.forEach(m => { people(m).forEach(x => (x.guest ? guests : ppl).add(x.guest ? x.name : x.id)); });
  const fmt = {}; ms.forEach(m => fmt[m.formation] = (fmt[m.formation] || 0) + 1);
  const topFmt = Object.entries(fmt).sort((a, b) => b[1] - a[1])[0];
  // trophées de la saison par catégorie (ceux qui ont gagné au moins un vote)
  const tro = {};
  ms.forEach(m => { for (const k of Object.keys(VOTE_CATS)) {
    const c = {}; votesOf(m).filter(v => v.category === k).forEach(v => c[v.target] = (c[v.target] || 0) + 1);
    const mx = Math.max(0, ...Object.values(c));
    if (mx) Object.keys(c).filter(t => c[t] === mx).forEach(t => { (tro[k] ||= {})[t] = (tro[k][t] || 0) + 1; });
  }});
  const always = [...ppl].filter(id => ms.length > 2 && ms.every(m => joined({id}, m)));
  const tile = (n, l) => `<div class="stat"><b>${n}</b><span>${l}</span></div>`;
  $("#app").innerHTML = `<p><a href="#photos">← Retour à la galerie</a></p>
    <div class="card hero"><img class="logo" src="logo.svg?v=5" alt="" style="width:110px"><h1>Album <em>${y}-${y + 1}</em></h1>
      <p class="mut">Une saison de foot entre potes, en souvenirs.</p></div>
    <div class="card"><div class="stats">${tile(ms.length, "matchs joués")}${tile(ppl.size, "joueurs")}${tile(guests.size, "invités")}${tile(topFmt ? topFmt[0].split(" ")[0] + "v" + topFmt[0].split(" ")[0] : "—", "format préféré")}</div></div>
    ${always.length ? `<div class="card"><h2>💯 Jamais absents</h2><p class="mut">Présents à tous les matchs de la saison, chapeau !</p>${always.map(id => `<span class="tag sec">${avHtml(person(id))} ${nameOf(id)}</span>`).join("")}</div>` : ""}
    <div class="card"><h2>🏆 Les trophées de la saison</h2>${Object.keys(tro).length ? Object.entries(VOTE_CATS).filter(([k]) => tro[k]).map(([k, label]) =>
      `<div style="margin:10px 0"><b>${label}</b><br>${Object.entries(tro[k]).sort((a, b) => b[1] - a[1]).map(([t, n]) => `<span class="tag">${nameOf(t)}${n > 1 ? " × " + n : ""}</span>`).join("")}</div>`).join("")
      : '<p class="mut">Pas encore de votes cette saison.</p>'}</div>
    <div class="card"><h2>📸 Les photos</h2><div class="gallery" id="album-gal"><span class="mut">Chargement…</span></div></div>
    <div class="card"><h2>📅 Tous les matchs</h2>${ms.map(m => {
      const g = Object.entries(votesOf(m).filter(v => v.category === "geste").reduce((c, v) => (c[v.target] = (c[v.target] || 0) + 1, c), {})).sort((a, b) => b[1] - a[1])[0];
      return `<p style="cursor:pointer" onclick="go('compo','${m.id}')"><b>${fmtDate(m.date)}</b> · ${m.formation} · 👥 ${people(m).length}${g ? ` · 🎩 ${nameOf(g[0])}` : ""}</p>`;
    }).join("") || '<p class="mut">Aucun match.</p>'}</div>`;
  // photos de toute la saison
  const el = $("#album-gal"), all = [];
  for (const m of ms) {
    const {data} = await sb.storage.from(BUCKET).list(m.id, {sortBy: {column: "created_at", order: "asc"}});
    (data || []).filter(f => f.name.endsWith(".jpg")).forEach(f => all.push(m.id + "/" + f.name));
  }
  if (!el) return;
  if (!all.length) return el.innerHTML = '<span class="mut">Pas de photo cette saison.</span>';
  const signed = (await sb.storage.from(BUCKET).createSignedUrls(all, 3600)).data || [];
  el.innerHTML = signed.map(x => `<div class="ph"><img src="${x.signedUrl}" loading="lazy" onclick="lightbox('${x.signedUrl}')"></div>`).join("");
}

// ===== Équilibrage : répartir les profils de jeu entre A et B =====
// On échange des joueurs placés au même poste dans les deux équipes (le poste reste bon), pour équilibrer les traits.
const traitsOf = id => Object.entries(person(id)?.traits || {}).filter(([k]) => k !== "Pied fort").map(([k, v]) => k + ":" + v);
// affinités (ensemble / contre) et équipes des derniers matchs, pour éviter de refaire les mêmes
const useAff = () => localStorage.getItem("fcv_aff") !== "0";
function pairCost(a, b) {
  const ua = person(a), ub = person(b); let c = 0;
  if (useAff()) {
    if (ua?.friends?.includes(b)) c -= 2; if (ub?.friends?.includes(a)) c -= 2;
    if (ua?.rivals?.includes(b)) c += 2; if (ub?.rivals?.includes(a)) c += 2;
  }
  return c + (recentTogether[a + "|" + b] || 0) * 0.7;
}
let recentTogether = {};
function computeRecent() {
  recentTogether = {};
  db.matches.filter(m => !m.cancelled && m.date < today() && m.slots.some(Boolean)).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 3).forEach(m => {
    const L = layout(m);
    for (const t of ["A", "B"]) {
      const ids = m.slots.filter((id, i) => id && L[i]?.[3] === t);
      ids.forEach(a => ids.forEach(b => { if (a !== b) recentTogether[a + "|" + b] = (recentTogether[a + "|" + b] || 0) + 1; }));
    }
  });
}
function teamPairs(slots, n) {
  let c = 0;
  for (const [s, e] of [[0, n], [n, 2 * n]]) {
    const ids = slots.slice(s, e).filter(Boolean);
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) c += pairCost(ids[i], ids[j]);
  }
  return c;
}
function imbalance(slots, n) {
  const c = {};
  slots.forEach((id, i) => id && traitsOf(id).forEach(t => c[t] = (c[t] || 0) + (i < n ? 1 : -1)));
  const cnt = slots.slice(0, n).filter(Boolean).length - slots.slice(n).filter(Boolean).length;
  return Object.values(c).reduce((a, v) => a + Math.abs(v), 0) + Math.abs(cnt) * 3 + teamPairs(slots, n);
}
function balance(slots, n) {
  computeRecent();
  let best = imbalance(slots, n), improved = true;
  while (improved) {
    improved = false;
    for (let i = 0; i < n; i++) {
      [slots[i], slots[i + n]] = [slots[i + n], slots[i]];
      const v = imbalance(slots, n);
      if (v < best) { best = v; improved = true; } else [slots[i], slots[i + n]] = [slots[i + n], slots[i]];
    }
  }
}
// petit résumé des profils d'une équipe, affiché sous le terrain
const KEY_TRAITS = {"Vitesse":"Explosif","Physique":"Gros réservoir","Dribble":"Provocateur","Tir":"Frappe de loin","Passe":"Jeu long","Duels":"Costaud"};
const TRAIT_ICO = {"Explosif":"⚡","Gros réservoir":"🔋","Provocateur":"🪄","Frappe de loin":"🚀","Jeu long":"🎯","Costaud":"💪"};
function teamTraits(m, team) {
  const L = layout(m), c = {};
  m.slots.forEach((id, i) => {
    if (!id || L[i]?.[3] !== team) return;
    const t = person(id)?.traits || {};
    for (const [k, v] of Object.entries(KEY_TRAITS)) if (t[k] === v) c[v] = (c[v] || 0) + 1;
  });
  return Object.keys(TRAIT_ICO).map(v => `<span class="tag" title="${v}">${TRAIT_ICO[v]} ${c[v] || 0}</span>`).join("");
}

// ===== Chasubles =====
const bibsCount = id => db.matches.filter(m => !m.cancelled && m.date < today() && m.bibs_by === id).length;
function bibsHtml(m, mgr) {
  const players = db.users.filter(x => joined(x, m));
  const sugg = [...players].sort((a, b) => bibsCount(a.id) - bibsCount(b.id))[0];
  if (!mgr) return `<div class="card"><h3>🦺 Chasubles</h3><p>${m.bibs ? `L'<b>équipe ${m.bibs}</b> porte les chasubles.` : '<span class="mut">Pas encore décidé.</span>'}
    ${m.bibs_by ? `<br>C'est <b>${nameOf(m.bibs_by)}</b> qui les ramène et les lave${m.bibs_by === myId ? " — n'oublie pas ! 😄" : "."}` : ""}</p></div>`;
  return `<div class="card"><h3>🦺 Chasubles</h3><div class="row">
    <span class="mut">Équipe en chasubles :</span><select style="width:auto;margin:0" onchange="setBibs('${m.id}',{bibs:this.value||null})">
      <option value="">—</option><option ${m.bibs === "A" ? "selected" : ""}>A</option><option ${m.bibs === "B" ? "selected" : ""}>B</option></select>
    <span class="mut">Qui les ramène et les lave :</span><select style="width:auto;margin:0" onchange="setBibs('${m.id}',{bibs_by:this.value||null})">
      <option value="">—</option>${players.map(x => `<option value="${x.id}" ${m.bibs_by === x.id ? "selected" : ""}>${esc(x.name)} (${bibsCount(x.id)} fois)</option>`).join("")}</select>
    ${sugg && !m.bibs_by ? `<button class="small ghost" onclick="setBibs('${m.id}',{bibs_by:'${sugg.id}'})">À son tour : ${esc(sugg.name)}</button>` : ""}</div></div>`;
}
async function setBibs(id, patch) {
  const m = getM(id); Object.assign(m, patch);
  fail((await sb.from("matches").update(patch).eq("id", id)).error); compo(id);
}

async function clearCompo(id) { const m = getM(id); m.slots.fill(null); compo(id); await saveSlots(m); }
async function delMatch(id) { if (confirm("Supprimer ce match ?")) { fail((await sb.from("matches").delete().eq("id", id)).error); go("compos"); } }

// ===== Mon profil =====
// numéros conseillés selon le poste
const NUMS = {GB:[1,16,30],DC:[4,5,15],DD:[2,12],DG:[3,13],MDC:[6,18],MC:[8,14],MOC:[10,20],AD:[7,17],AG:[11,21],BU:[9,19]};
function avHtml(u, cls = "") {
  return u.avatar ? `<img class="av ${cls}" src="${u.avatar}" alt="">` : `<span class="av ${cls}">${esc(u.name[0].toUpperCase())}</span>`;
}
function profile() {
  const u = me();
  const rec = new Set([u.main, ...u.secondary].flatMap(p => NUMS[p] || []));
  const taken = new Map(db.users.filter(x => x.id !== u.id && x.number).map(x => [x.number, x.name]));
  $("#app").innerHTML = `<div class="card"><div class="prof-head">
      <label style="cursor:pointer;position:relative">${avHtml(u, "big")}
        <input type="file" accept="image/*" style="display:none" onchange="setAvatar(this.files[0])">
        <span class="tag" style="position:absolute;bottom:-6px;left:50%;transform:translateX(-50%);white-space:nowrap">📷 Photo</span></label>
      <div><h1 style="margin:0">${esc(u.name)} ${u.number ? `<span class="num" style="font-size:22px;height:36px;min-width:36px">${u.number}</span>` : ""}</h1>
      <p style="margin:6px 0 0"><a href="#" onclick="editName();return false">✏️ Modifier mon prénom</a></p>
      <p class="mut" style="margin:4px 0 0">Clique sur la photo pour la changer${u.avatar ? ` · <a href="#" onclick="setAvatarData(null);return false">retirer</a>` : ""}</p></div></div>
    ${profileHtml(u)}</div>
    ${statsHtml(u.id)}
    <div class="card" id="notif"></div>
    <div class="card"><h2>🎽 Mon numéro</h2>
    ${u.number && !numPickOpen ? `<div class="row"><span class="num" style="font-size:34px;height:58px;min-width:58px;border-radius:14px">${u.number}</span>
      <button class="ghost" onclick="numPickOpen=true;profile()">Changer de numéro ?</button></div>` : `
    <p class="mut">Les numéros entourés en jaune collent à tes postes. Ceux barrés sont déjà pris.</p>
    <div class="nums">${Array.from({length: 99}, (_, i) => i + 1).map(n => `<button class="${u.number === n ? "on" : rec.has(n) ? "rec" : ""}"
      ${taken.has(n) ? `disabled title="Pris par ${esc(taken.get(n))}"` : ""} onclick="setNumber(${n})">${n}</button>`).join("")}</div>
    ${u.number ? `<p style="margin-top:10px"><button class="small ghost" onclick="numPickOpen=false;profile()">Garder le n°${u.number}</button></p>` : ""}`}</div>
    <div class="card"><h2>👕 Mon maillot</h2>${jerseyEditor(u)}</div>
    <div class="card"><h2>🩹 Pause / blessure</h2>
      ${paused(u) ? `<p><b>Tu es en pause jusqu'au ${fmtDate(u.pause_until)}.</b> Tu ne reçois pas les notifications de nouveaux matchs.</p>
        <button class="small" onclick="setPause(0)">💪 Je suis de retour !</button>`
      : `<p class="mut">Blessé, en vacances, débordé ? Mets-toi en pause : plus de notifications de nouveaux matchs pendant ce temps, et l'équipe saura pourquoi tu n'es pas là.</p>
        <div class="row">${[[7, "1 semaine"], [14, "2 semaines"], [30, "1 mois"], [60, "2 mois"]].map(([d, l]) => `<button class="small ghost" onclick="setPause(${d})">${l}</button>`).join("")}</div>`}</div>
    <div class="card"><h2>🎨 Préférences</h2>
      <div class="row"><label style="display:inline-flex;gap:8px;align-items:center"><input type="checkbox" style="width:auto;margin:0" ${isLight() ? "checked" : ""} onchange="setLight(this.checked)">☀️ Mode clair (plus lisible en plein soleil)</label></div>
</div>
    <div class="card"><h2>🤝 Mes affinités</h2>
      <p class="mut">Facultatif, jusqu'à 3 par liste. Les équipes auto essaieront d'en tenir compte (sans garantie : les postes passent avant).</p>
      <h3>💚 J'aime jouer avec</h3><div>${affChips(u, "friends")}</div>
      <h3 style="margin-top:14px">⚔️ J'aime jouer contre</h3><div>${affChips(u, "rivals")}</div></div>
    <div class="card"><h2>🔁 Mes postes secondaires</h2><p class="mut">Utile pour faire tourner les équipes :</p>
    <div>${Object.keys(POS).filter(p => p !== u.main).map(p => `<label style="display:inline-flex;gap:6px;margin-right:14px;align-items:center">
      <input type="checkbox" style="width:auto;margin:0" ${u.secondary.includes(p) ? "checked" : ""} onchange="toggleSec('${p}',this.checked)">${POS[p]}</label>`).join("")}</div>
    <p style="margin-top:16px" class="row"><button class="ghost" onclick="retake()">Repasser le test</button><button class="ghost" onclick="logout()">Se déconnecter</button></p></div>
    <p style="text-align:center"><button class="ghost" onclick="go('about')">ℹ️ Infos sur l'appli</button></p>
    <p style="text-align:center;margin-top:30px"><a href="#" class="mut" style="color:var(--bad)" onclick="deleteMe();return false">Supprimer mon compte</a></p>`;
  notifCard();
}
// Fiche d'un joueur (lecture seule)
function player(id) {
  const u = db.users.find(x => x.id === id); if (!u) return go("team");
  if (u.id === myId) return go("profile");
  const nm = nextMatch(), w = nm?.wishes?.[id];
  $("#app").innerHTML = `<p><a href="#team">← Retour à l'équipe</a></p>
    ${paused(u) ? `<div class="card">🩹 <b>${esc(u.name)} est en pause</b> jusqu'au ${fmtDate(u.pause_until)}. Reviens vite ! 💪</div>` : ""}
    <div class="card"><div class="prof-head">${avHtml(u, "big")}
      <div><h1 style="margin:0">${esc(u.name)} ${u.number ? `<span class="num" style="font-size:22px;height:36px;min-width:36px">${u.number}</span>` : ""}</h1>
      <p class="mut" style="margin:4px 0 0">${played(id)} match(s) joué(s)${nm ? ` · Prochain match : ${w?.dispo ? "✅ inscrit" + (w.pos ? ", veut jouer " + POS[w.pos] : "") : "pas inscrit"}` : ""}</p></div></div>
    ${profileHtml(u)}</div>
    ${statsHtml(id)}
    ${me()?.is_admin ? `<div class="card admin"><h2>🛡️ Administration</h2>
      <p class="mut">${u.is_admin ? "Ce membre est administrateur." : "Membre classique."}</p>
      <div class="row"><button class="ghost" onclick="adminAct('set_admin','${id}',${!u.is_admin})">${u.is_admin ? "Retirer le rôle admin" : "🛡️ Nommer administrateur"}</button>
      <button class="ghost danger" onclick="removeMember('${id}')">🗑️ Retirer ce membre</button></div></div>` : ""}`;
}
// ===== Administration =====
async function adminAct(action, id, value) {
  const {data, error} = await sb.functions.invoke("admin", {body: {action, user_id: id, value}});
  if (error || data?.error) { alert("Erreur : " + (data?.error || error.message)); return false; }
  await loadAll(); return true;
}
async function removeMember(id) {
  const u = db.users.find(x => x.id === id);
  const typed = prompt(`Retirer ${u.name} de l'équipe ?\n\nSon compte, son profil, ses inscriptions et ses photos de profil seront supprimés définitivement. Les matchs qu'il organisait te seront transférés.\n\nTape son prénom pour confirmer :`);
  if (typed === null) return;
  if (typed.trim().toLowerCase() !== u.name.trim().toLowerCase()) return alert("Le prénom ne correspond pas, rien n'a été supprimé.");
  if (await adminAct("remove_member", id)) { alert(`${u.name} a été retiré de l'équipe.`); go("team"); }
}
async function editName() {
  const u = me(), n = prompt("Ton prénom / surnom :", u.name);
  if (n === null || !n.trim() || n.trim() === u.name) return;
  fail((await sb.from("profiles").update({name: n.trim().slice(0, 40)}).eq("id", myId)).error);
  u.name = n.trim().slice(0, 40); render();
}
async function deleteMe() {
  const t = prompt("Supprimer ton compte ?\n\nTon profil, tes inscriptions, tes invités et tes votes seront effacés définitivement. Les matchs que tu organises passeront à un suppléant.\n\nTape SUPPRIMER pour confirmer :");
  if (t === null) return;
  if (t.trim().toUpperCase() !== "SUPPRIMER") return alert("Rien n'a été supprimé.");
  const {data, error} = await sb.functions.invoke("admin", {body: {action: "delete_self"}});
  if (error || data?.error) return alert("Erreur : " + (data?.error || error.message));
  await sb.auth.signOut(); myId = null; db = {users: [], matches: [], guests: []};
  alert("Ton compte a été supprimé. À bientôt sur le terrain ! ⚽"); go("home");
}
function affChips(u, key) {
  const sel = u[key] || [], other = u[key === "friends" ? "rivals" : "friends"] || [];
  return db.users.filter(x => x.id !== u.id && !other.includes(x.id)).map(x => `<button class="chip ${sel.includes(x.id) ? "on" : ""}" ${!sel.includes(x.id) && sel.length >= 3 ? "disabled" : ""}
    onclick="toggleAff('${key}','${x.id}')">${esc(x.name)}</button>`).join("") || '<span class="mut">Personne d\'autre pour l\'instant.</span>';
}
async function toggleAff(key, id) {
  const u = me(), cur = u[key] || [];
  u[key] = cur.includes(id) ? cur.filter(x => x !== id) : [...cur, id].slice(0, 3);
  fail((await sb.from("profiles").update({[key]: u[key]}).eq("id", myId)).error); profile();
}
const paused = u => u?.pause_until && u.pause_until >= today();
async function setPause(days) {
  const v = days ? new Date(Date.now() + days * 864e5).toLocaleDateString("sv-SE") : null;
  fail((await sb.from("profiles").update({pause_until: v}).eq("id", myId)).error);
  me().pause_until = v; profile();
}
let jDraft = null;
function jerseyEditor(u) {
  const j = jDraft ||= {on: false, c1: "#ff8a3d", c2: "#ffffff", pat: "uni", name: "", ...(u.jersey || {})};
  const sw = k => JCOLORS.map(c => `<button class="sw ${j[k] === c ? "on" : ""}" style="background:${c}" onclick="jDraft.${k}='${c}';profile()" aria-label="couleur"></button>`).join("");
  return `<div class="jedit"><div class="jprev">${jerseySvg(j, u.number, 150)}</div><div style="flex:1;min-width:220px">
    <label>Couleur principale</label><div class="sws">${sw("c1")}</div>
    <label>Motif</label><select onchange="jDraft.pat=this.value;profile()">${Object.entries(JPATS).map(([k, v]) => `<option value="${k}" ${j.pat === k ? "selected" : ""}>${v}</option>`).join("")}</select>
    ${j.pat !== "uni" ? `<label>Couleur du motif</label><div class="sws">${sw("c2")}</div>` : ""}
    <label>Nom au dos (facultatif)</label><input maxlength="10" value="${esc(j.name || "")}" placeholder="${esc(u.name)}" oninput="jDraft.name=this.value;document.querySelector('.jprev').innerHTML=jerseySvg(jDraft,me().number,150)">
    <label style="display:flex;gap:8px;align-items:center;margin-top:10px"><input type="checkbox" style="width:auto;margin:0" ${j.on ? "checked" : ""} onchange="jDraft.on=this.checked">Afficher mon maillot sur le terrain (à la place de ma photo)</label>
    <button class="small" style="margin-top:10px" onclick="saveJersey()">Enregistrer le maillot</button>${u.number ? "" : '<p class="mut">Astuce : choisis un numéro plus haut, il s\'affichera sur le maillot.</p>'}</div></div>`;
}
async function saveJersey() {
  const j = {...jDraft, name: (jDraft.name || "").trim().slice(0, 10)};
  fail((await sb.from("profiles").update({jersey: j}).eq("id", myId)).error);
  me().jersey = j; jDraft = null; profile();
}
let numPickOpen = false;
async function setNumber(n) {
  const u = me(); u.number = n; numPickOpen = false; await saveProfile(u); profile();
}
// photo recadrée en carré 200 px, stockée directement avec le profil
function setAvatar(file) {
  if (!file) return;
  const img = new Image();
  img.onload = () => {
    const c = document.createElement("canvas"), S = 200, m = Math.min(img.width, img.height);
    c.width = c.height = S;
    c.getContext("2d").drawImage(img, (img.width - m) / 2, (img.height - m) / 2, m, m, 0, 0, S, S);
    URL.revokeObjectURL(img.src); setAvatarData(c.toDataURL("image/jpeg", 0.82));
  };
  img.src = URL.createObjectURL(file);
}
async function setAvatarData(d) { const u = me(); u.avatar = d; await saveProfile(u); profile(); }
function toggleSec(p, on) {
  const u = me(); u.secondary = on ? [...new Set([...u.secondary, p])] : u.secondary.filter(x => x !== p); saveProfile(u);
}
function retake() {
  if (!confirm("Repasser le test remplacera ton poste et ton profil. Continuer ?")) return;
  const id = me().id;
  const orig = answer;
  startQuiz();
  // à la fin du test, on met à jour le compte au lieu d'en créer un
  window.answer = j => { orig(j); if (!quizState && pendingProfile) {
    const u = db.users.find(x => x.id === id); Object.assign(u, pendingProfile); saveProfile(u);
    sessionStorage.removeItem("fcv_pending"); pendingProfile = null; window.answer = orig; go("profile"); } };
}

// ===== Notifications push =====
const pushOK = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
function b64ToBytes(b) {
  const p = "=".repeat((4 - b.length % 4) % 4), raw = atob((b + p).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, c => c.charCodeAt(0));
}
async function pushState() {
  if (!pushOK()) return isIOS() && !isStandalone() ? "ios" : "unsupported";
  if (Notification.permission === "denied") return "denied";
  const reg = await navigator.serviceWorker.ready;
  return (await reg.pushManager.getSubscription()) ? "on" : "off";
}
async function enablePush() {
  if (await Notification.requestPermission() !== "granted") return profile();
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.subscribe({userVisibleOnly: true, applicationServerKey: b64ToBytes(VAPID_PUBLIC)});
  const j = sub.toJSON();
  fail((await sb.from("push_subs").upsert({endpoint: j.endpoint, user_id: myId, sub: j})).error);
  document.querySelector(".notif-banner")?.remove();
  if (location.hash.startsWith("#profile")) profile();
}
async function disablePush() {
  const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
  if (sub) { await sb.from("push_subs").delete().eq("endpoint", sub.endpoint); await sub.unsubscribe(); }
  profile();
}
async function notifCard() {
  const st = await pushState(), el = document.getElementById("notif"); if (!el) return;
  el.innerHTML = `<h2>🔔 Notifications</h2><p class="mut">Nouveau match, rappel la veille, match qui s'agrandit, équipes prêtes.</p>` + ({
    on: `<p>✅ Activées sur cet appareil.</p><button class="ghost small" onclick="disablePush()">Désactiver</button>`,
    off: `<button onclick="enablePush()">Activer les notifications</button>`,
    denied: `<p class="err">Bloquées dans les réglages du navigateur. Autorise les notifications pour ce site puis reviens ici.</p>`,
    ios: `<p>Sur iPhone, installe d'abord l'appli : <b>Partager</b> ⎋ → <b>« Sur l'écran d'accueil »</b>, puis ouvre-la et reviens ici.</p>`,
    unsupported: `<p class="mut">Ce navigateur ne gère pas les notifications.</p>`,
  })[st];
}
// petit bandeau d'invitation (une fois connecté, si pas encore activé)
async function notifBanner() {
  if (!myId || document.querySelector(".modal.guide") || localStorage.getItem("fcv_nonotif") || document.querySelector(".notif-banner") || await pushState() !== "off") return;
  const d = document.createElement("div"); d.className = "install notif-banner";
  d.innerHTML = `<span style="font-size:30px">🔔</span><div><b>Active les notifications</b><br><span class="mut">Pour ne rater aucun match.</span></div>
    <button class="small" onclick="enablePush()">Activer</button><button class="small ghost" onclick="localStorage.setItem('fcv_nonotif',1);this.parentNode.remove()">✕</button>`;
  document.body.appendChild(d);
}
async function notifyTeams(id) {
  const {data, error} = await sb.functions.invoke("notify", {body: {type: "teams", match_id: id}});
  alert(error ? "Erreur : " + error.message : `📣 Prévenu ! (${data.sent} notification(s) envoyée(s))`);
}

// ===== Guide de première connexion =====
const GUIDE = [
  ["👋", "Bienvenue dans l'équipe !", "Ton profil est prêt : ton poste, tes postes secondaires et ton style de jeu. Dans <b>Profil</b>, ajoute une <b>photo</b>, choisis ton <b>numéro</b> et indique tes <b>affinités</b> : avec qui tu aimes jouer, et contre qui."],
  ["⚽", "Rejoindre un match", "Dans <b>Matchs</b>, ouvre un match et appuie sur <b>Rejoindre</b>. Tu peux ramener des <b>invités</b>, dire à quel <b>poste</b> tu veux jouer, l'<b>ajouter à ton agenda</b> ou le <b>partager sur WhatsApp</b>."],
  ["⏰", "Un imprévu ?", "Sur la page du match : <b>« Je serai en retard »</b> ou <b>« Je ne peux plus venir »</b>. L'organisateur est prévenu tout de suite. L'itinéraire vers le stade est aussi là, en un clic."],
  ["📅", "Organiser un match", "En bas de <b>Matchs</b>, <b>« Créer mon match »</b> : date, heure, lieu, format, et 2 suppléants pour t'aider. Le format grandit tout seul si beaucoup de monde s'inscrit. Tu peux aussi l'<b>annuler</b> (pluie…) : tout le monde est prévenu."],
  ["⚡", "Effectif rapide", "Un foot organisé hors de l'appli ? <b>Matchs → ⚡ Effectif rapide</b> : coche les présents, ajoute les invités et fais les équipes au bord du terrain. Toute l'équipe le voit."],
  ["🤝", "Les équipes", "Dès 10 joueurs, <b>⚡ Équipes auto</b> : les postes tournent, les profils sont répartis, les affinités respectées et les mêmes équipes évitées. Chasubles, <b>📣 équipes prêtes</b> et <b>📜 historique</b> sont là aussi."],
  ["🏆", "Après le match", "Votez pour le <b>geste du match</b> et les autres trophées, ajoutez vos <b>photos</b>, et retrouvez tes <b>statistiques</b> dans Profil et l'<b>album de la saison</b> dans Photos. Toujours sans note ni classement !"],
  ["🔔", "Les notifications", "Nouveau match, rappel la veille, équipes prêtes, retard, match annulé… Active-les pour ne rien rater.", "notif"],
  ["📱", "L'appli sur ton téléphone", "Installe-la sur ton écran d'accueil pour l'ouvrir en un clic, comme une vraie appli. Tu peux revoir ce guide dans <b>Profil → ℹ️ Infos</b>.", "install"],
];
function showGuide(i = 0) {
  document.querySelector(".modal.guide")?.remove();
  const [ico, title, txt, extra] = GUIDE[i], last = i === GUIDE.length - 1;
  const d = document.createElement("div"); d.className = "modal guide";
  d.innerHTML = `<div class="card"><div class="g-ico">${ico}</div><h2>${title}</h2><p>${txt}</p>
    ${extra === "notif" ? `<p><button class="small" onclick="enablePush().then(()=>showGuide(${i + 1}))">🔔 Activer les notifications</button></p>` : ""}
    ${extra === "install" ? (isStandalone() ? "<p>✅ Déjà installée !</p>" : installEvt ? `<p><button class="small" onclick="doInstall()">📲 Installer</button></p>`
      : isIOS() ? "<p class='mut'>Sur iPhone : <b>Partager</b> ⎋ puis <b>« Sur l'écran d'accueil »</b>.</p>" : "<p class='mut'>Utilise le menu du navigateur : « Installer l'application ».</p>") : ""}
    <div class="dots">${GUIDE.map((_, k) => `<span class="${k === i ? "on" : ""}"></span>`).join("")}</div>
    <div class="row" style="justify-content:center">${i ? `<button class="ghost" onclick="showGuide(${i - 1})">←</button>` : ""}
      <button onclick="${last ? "endGuide()" : `showGuide(${i + 1})`}">${last ? "C'est parti ! ⚽" : "Suivant →"}</button></div>
    ${last ? "" : `<p style="margin:10px 0 0"><a href="#" class="mut" onclick="endGuide();return false">Passer le guide</a></p>`}</div>`;
  document.body.appendChild(d);
}
function endGuide() { localStorage.setItem("fcv_guide2_" + myId, 1); document.querySelector(".modal.guide")?.remove(); }
function maybeGuide() {
  if (myId && !localStorage.getItem("fcv_guide2_" + myId)) { document.querySelector(".notif-banner")?.remove(); showGuide(0); return true; }
  return false;
}

// ===== Installer comme une appli =====
let installEvt = null;
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js");
window.addEventListener("beforeinstallprompt", e => { e.preventDefault(); installEvt = e; showInstall(); });
const isStandalone = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone;
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent);
function showInstall() {
  if (isStandalone() || localStorage.getItem("fcv_noinstall") || document.querySelector(".install")) return;
  if (!installEvt && !isIOS()) return;
  const d = document.createElement("div"); d.className = "install";
  d.innerHTML = `<img src="icon-192.png" alt=""><div><b>Installe l'appli FC Vidourle</b><br><span class="mut">${installEvt ? "Accès en un clic depuis ton écran d'accueil." : "Appuie sur <b>Partager</b> ⎋ puis <b>« Sur l'écran d'accueil »</b>."}</span></div>
    ${installEvt ? `<button class="small" onclick="doInstall()">Installer</button>` : ""}<button class="small ghost" onclick="localStorage.setItem('fcv_noinstall',1);this.parentNode.remove()">✕</button>`;
  document.body.appendChild(d);
}
async function doInstall() { installEvt.prompt(); await installEvt.userChoice; installEvt = null; document.querySelector(".install")?.remove(); }
setTimeout(showInstall, 1500);

// Démarrage : reprend la session si déjà connecté
(async () => {
  if (SUPABASE_URL.includes("VOTRE-PROJET")) return $("#app").innerHTML = `<div class="card"><h1>Configuration requise</h1>
    <p class="mut">Renseigne l'URL et la clé de ton projet Supabase dans <b>config.js</b>.</p></div>`;
  const {data} = await sb.auth.getSession();
  if (data.session) await ensureProfile(data.session.user);
  if (recovering && data.session) return newPassword();
  if (location.hash.includes("access_token") || location.hash.includes("error_description")) history.replaceState(null, "", location.pathname);
  render();
  setTimeout(() => maybeGuide() || notifBanner(), 1500);
})();
