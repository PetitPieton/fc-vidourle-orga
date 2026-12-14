// ===== Données partagées (Supabase) =====
const sb = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
let db = {users: [], matches: []}, myId = null;
const me = () => db.users.find(u => u.id === myId);
const fail = e => { if (e) { alert("Erreur : " + e.message); throw e; } };
async function loadAll() {
  const [p, m, w] = await Promise.all([sb.from("profiles").select("*").order("name"), sb.from("matches").select("*"), sb.from("wishes").select("*")]);
  fail(p.error || m.error || w.error);
  db.users = p.data;
  db.matches = m.data.map(x => ({...x, slots: x.slots.map(s => s || null), wishes: {}}));
  w.data.forEach(x => { const mm = db.matches.find(y => y.id === x.match_id); if (mm) mm.wishes[x.user_id] = {dispo: x.dispo, pos: x.pos}; });
}
// Crée le profil à la première connexion (à partir du test passé à l'inscription)
async function ensureProfile(user) {
  myId = user.id;
  await loadAll();
  if (!me() && user.user_metadata?.profile) {
    const pr = user.user_metadata.profile;
    fail((await sb.from("profiles").insert({id: user.id, name: user.user_metadata.name, main: pr.main, secondary: pr.secondary, traits: pr.traits})).error);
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

// ===== Navigation =====
let quizState = null, pendingProfile = JSON.parse(sessionStorage.getItem("fcv_pending") || "null");
function go(view, arg) { location.hash = view + (arg ? "/" + arg : ""); }
window.addEventListener("hashchange", render);
async function render() {
  if (myId) await loadAll();
  const [view, arg] = location.hash.slice(1).split("/");
  const u = me();
  $("#nav").innerHTML = u
    ? [["team","Équipe"],["next","Prochain match"],["compos","Compositions"],["profile","Mon profil"]]
        .map(([k, l]) => `<a class="${view===k?"on":""}" onclick="go('${k}')">${l}</a>`).join("") + `<a onclick="logout()">Déconnexion</a>`
    : `<a onclick="go('login')">Se connecter</a>`;
  const views = {home, quiz, result, signup, login, team, next, compos, compo, profile, player};
  const needAuth = ["team","next","compos","compo","profile","player"];
  let v = views[view] ? view : (u ? "team" : "home");
  if (needAuth.includes(v) && !u) v = "home";
  if (u && ["home","login","signup"].includes(v)) v = "team";
  views[v](arg);
}
async function logout() { await sb.auth.signOut(); myId = null; db = {users: [], matches: []}; go("home"); }

// ===== Accueil =====
function home() {
  $("#app").innerHTML = `<div class="card hero"><img class="logo" src="logo.svg?v=5" alt="FC Vidourle">
    <h1>Trouve <em>ton</em> poste</h1>
    <p class="mut">${QUIZ.length + SKILLS.length} petites mises en situation, à l'instinct. Pas de note, pas de classement : juste là où tu prends le plus de plaisir sur le terrain.</p>
    <button onclick="startQuiz()">C'est parti !</button> <button class="ghost" onclick="go('login')">J'ai déjà un compte</button></div>
    <div class="feats">
      <div class="feat"><span class="ico">🎯</span><b>Ton poste</b><span class="mut">Un poste de prédilection et des postes secondaires pour varier les plaisirs.</span></div>
      <div class="feat"><span class="ico">🙋</span><b>Ton envie du jour</b><span class="mut">Dis à quel poste tu veux jouer au prochain match.</span></div>
      <div class="feat"><span class="ico">🤝</span><b>Des équipes équilibrées</b><span class="mut">Les équipes se font toutes seules, en faisant tourner tout le monde.</span></div>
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
  const {data, error} = await sb.auth.signUp({email: em, password: pw, options: {data: {name: nm, profile: pendingProfile}}});
  if (error) return er(error.message);
  sessionStorage.removeItem("fcv_pending"); pendingProfile = null;
  if (!data.session) return $("#app").innerHTML = `<div class="card"><h1>Vérifie tes mails</h1>
    <p class="mut">Un lien de confirmation a été envoyé à ${esc(em)}. Clique dessus puis connecte-toi : ton profil sera créé automatiquement.</p>
    <button onclick="go('login')">Se connecter</button></div>`;
  await ensureProfile(data.user); go("team");
}
function login() {
  $("#app").innerHTML = `<div class="card" style="max-width:440px;margin:auto"><h1>Connexion</h1>
    <label>Email</label><input id="em" type="email"><label>Mot de passe</label><input id="pw" type="password">
    <p class="err" id="er"></p><button onclick="doLogin()">Se connecter</button>
    <p class="mut">Pas encore de compte ? <a href="#home" style="color:var(--acc)">Passe d'abord le test</a>.</p></div>`;
}
async function doLogin() {
  const {data, error} = await sb.auth.signInWithPassword({email: $("#em").value.trim().toLowerCase(), password: $("#pw").value});
  if (error) return $("#er").textContent = "Email ou mot de passe incorrect.";
  await ensureProfile(data.user);
  if (!me()) return $("#er").textContent = "Aucun profil trouvé pour ce compte : passe d'abord le test.";
  go("team");
}

// ===== Équipe =====
const played = id => db.matches.filter(m => m.date < today() && m.slots.includes(id)).length;
const nextMatch = () => db.matches.filter(m => m.date >= today()).sort((a, b) => a.date.localeCompare(b.date))[0];
function team() {
  const nm = nextMatch();
  $("#app").innerHTML = `<div class="card"><h1>L'équipe (${db.users.length})</h1>
    <table><tr><th>Joueur</th><th>Poste</th><th>Secondaires</th><th>Matchs joués</th>${nm ? `<th>Prochain match</th>` : ""}</tr>
    ${db.users.map(u => {
      const w = nm?.wishes?.[u.id];
      return `<tr style="cursor:pointer" onclick="go('player','${u.id}')"><td><div class="who">${avHtml(u)}<b>${esc(u.name)}</b>${u.number ? `<span class="num">${u.number}</span>` : ""}</div></td><td><span class="tag main">${u.main}</span></td>
      <td>${u.secondary.map(s => `<span class="tag sec">${s}</span>`).join("")}</td><td>${played(u.id)}</td>
      ${nm ? `<td>${!w ? '<span class="mut">pas répondu</span>' : w.dispo ? "✅ " + (w.pos ? "veut " + w.pos : "") : "❌ absent"}</td>` : ""}</tr>`;
    }).join("")}</table>
    <p class="mut">Postes : ${Object.entries(POS).map(([k, v]) => `${k} = ${v}`).join(" · ")}</p></div>`;
}

// ===== Prochain match : dispo + poste souhaité =====
function next() {
  const m = nextMatch(), u = me();
  if (!m) return $("#app").innerHTML = `<div class="card"><h1>Prochain match</h1><p class="mut">Aucun match programmé.</p>
    <button onclick="go('compos')">Programmer un match</button></div>`;
  const w = m.wishes?.[u.id] || {dispo: true, pos: ""};
  const opts = [u.main, ...u.secondary, ...Object.keys(POS).filter(p => p !== u.main && !u.secondary.includes(p))];
  $("#app").innerHTML = `<div class="card" style="max-width:520px;margin:auto">
    <h1>${fmtDate(m.date)} — ${esc(m.opp || "Match")}</h1>
    <label>Disponibilité</label><select id="d"><option value="1">✅ Disponible</option><option value="0" ${w.dispo ? "" : "selected"}>❌ Absent</option></select>
    <label>Poste que je veux jouer</label><select id="p"><option value="">Peu importe</option>
      ${opts.map(p => `<option value="${p}" ${w.pos === p ? "selected" : ""}>${POS[p]}${p === u.main ? " (prédilection)" : u.secondary.includes(p) ? " (secondaire)" : ""}</option>`).join("")}</select>
    <button onclick="saveWish('${m.id}')">Enregistrer</button> <span id="ok" class="mut"></span></div>`;
}
async function saveWish(id) {
  fail((await sb.from("wishes").upsert({match_id: id, user_id: myId, dispo: $("#d").value === "1", pos: $("#p").value})).error);
  $("#ok").textContent = "Enregistré ✔";
}

// ===== Compositions : match interne, équipe A contre équipe B =====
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
// combien de fois un joueur a joué à ce poste dans les matchs passés (pour faire tourner)
const posCount = (id, pos) => db.matches.filter(m => m.date < today()).reduce((n, m) => {
  const L = layout(m); return n + m.slots.filter((s, i) => s === id && L[i]?.[0] === pos).length;
}, 0);
function compos() {
  const list = [...db.matches].sort((a, b) => b.date.localeCompare(a.date));
  $("#app").innerHTML = `<div class="card"><h1>Nouveau match</h1><div class="row">
    <input id="dt" type="date" value="${today()}" style="width:auto"><input id="op" placeholder="Lieu / remarque (facultatif)" style="width:auto;flex:1">
    <select id="fm" style="width:auto">${Object.keys(FORMATIONS).map(f => `<option ${f === "7 contre 7" ? "selected" : ""}>${f}</option>`).join("")}</select>
    <button onclick="newMatch()">Créer</button></div></div>
    <div class="card"><h1>Matchs</h1>${list.length ? `<table>${list.map(m => { slotsOf(m); return `<tr><td>${fmtDate(m.date)}</td><td>${esc(m.opp)}</td><td>${m.formation}</td>
      <td>${m.slots.filter(Boolean).length}/${m.slots.length} placés</td><td><button class="small" onclick="go('compo','${m.id}')">Ouvrir</button></td></tr>`; }).join("")}</table>` : '<p class="mut">Aucun match.</p>'}</div>`;
}
async function newMatch() {
  const f = $("#fm").value;
  const {data, error} = await sb.from("matches").insert({date: $("#dt").value || today(), opp: $("#op").value.trim(), formation: f, slots: [...FORMATIONS[f], ...FORMATIONS[f]].map(() => null)}).select().single();
  fail(error); go("compo", data.id);
}
// 3 = poste souhaité ou de prédilection, 2 = secondaire, 1 = hors profil
function fit(u, pos, m) {
  const w = m.wishes?.[u.id];
  if (u.main === pos || w?.pos === pos) return 3;
  return u.secondary.includes(pos) ? 2 : 1;
}
const available = (u, m) => m.wishes?.[u.id]?.dispo !== false;
function pitchHtml(m, L, team) {
  return `<div class="card"><h3 style="text-align:center">Équipe ${team}</h3><div class="pitch">${L.map(([pos, x, y, t], i) => {
    if (t !== team) return "";
    const u = db.users.find(z => z.id === m.slots[i]);
    const inner = !u ? pos : `${u.avatar ? "" : esc(u.name[0].toUpperCase())}${u.number ? `<span class="n">${u.number}</span>` : ""}<span class="p">${pos}</span>`;
    return `<div class="slot" style="left:${x}%;top:${y}%"><div class="dot ${u ? "filled f" + fit(u, pos, m) + (u.avatar ? " photo" : "") : ""}"
      ${u?.avatar ? `style="background-image:url('${u.avatar}')"` : ""} onclick="pick('${m.id}',${i})">${inner}</div>
      <div class="nm">${u ? esc(u.name) : "—"}</div></div>`;
  }).join("")}</div></div>`;
}
function compo(id) {
  const m = db.matches.find(x => x.id === id); if (!m) return go("compos");
  const L = slotsOf(m);
  const used = new Set(m.slots.filter(Boolean));
  const bench = db.users.filter(u => !used.has(u.id) && available(u, m));
  const absent = db.users.filter(u => !available(u, m));
  $("#app").innerHTML = `<div class="card"><div class="row" style="justify-content:space-between">
    <h1 style="margin:0">${fmtDate(m.date)}${m.opp ? " — " + esc(m.opp) : ""} <span class="mut">(${m.formation})</span></h1>
    <div class="row"><button onclick="autoCompo('${id}')">⚡ Équipes auto (rotation)</button>
    <button class="ghost" onclick="clearCompo('${id}')">Vider</button><button class="ghost" onclick="delMatch('${id}')">Supprimer</button></div></div>
    <p class="mut">Changer le format : <select style="width:auto;margin:0" onchange="setFormat('${id}',this.value)">${Object.keys(FORMATIONS).map(f => `<option ${f === m.formation ? "selected" : ""}>${f}</option>`).join("")}</select>
    · ${db.users.filter(u => available(u, m)).length} joueurs dispo</p>
    <p class="legend mut"><span>🟢 poste de prédilection / souhaité</span><span>🟡 poste secondaire</span><span>🔴 hors profil</span></p></div>
    <div class="grid2">${pitchHtml(m, L, "A")}${pitchHtml(m, L, "B")}</div>
    <div class="grid2"><div class="card" id="picker"><p class="mut">Clique sur un poste du terrain pour choisir un joueur.</p></div>
    <div class="card"><h3>Pas encore placés (${bench.length})</h3>${bench.map(u => `<span class="tag">${esc(u.name)} · ${u.main}${m.wishes?.[u.id]?.pos ? " → veut " + m.wishes[u.id].pos : ""}</span>`).join("") || '<span class="mut">—</span>'}
    <h3 style="margin-top:14px">Absents (${absent.length})</h3>${absent.map(u => `<span class="tag">${esc(u.name)}</span>`).join("") || '<span class="mut">—</span>'}</div></div>`;
}
async function setFormat(id, f) {
  const m = db.matches.find(x => x.id === id);
  const keep = m.slots.filter(Boolean);
  m.formation = f; m.slots = [];
  const L = slotsOf(m);
  fail((await sb.from("matches").update({formation: f, slots: L.map(() => null)}).eq("id", id)).error);
  compo(id);
}
function pick(id, i) {
  const m = db.matches.find(x => x.id === id), L = slotsOf(m), pos = L[i][0];
  const c = db.users.filter(u => available(u, m)).map(u => ({u, f: fit(u, pos, m), p: posCount(u.id, pos)}))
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
  const m = db.matches.find(x => x.id === id);
  const prev = m.slots.indexOf(userId);
  if (userId && prev >= 0) m.slots[prev] = m.slots[i]; // échange si déjà placé
  m.slots[i] = userId || null; compo(id); await saveSlots(m);
}
async function autoCompo(id) {
  const m = db.matches.find(x => x.id === id), L = slotsOf(m);
  const players = shuffle(db.users.filter(u => available(u, m)));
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
  m.slots = slots; compo(id); await saveSlots(m);
}
async function clearCompo(id) { const m = db.matches.find(x => x.id === id); m.slots.fill(null); compo(id); await saveSlots(m); }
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
      <p class="mut" style="margin:4px 0 0">Clique sur la photo pour la changer${u.avatar ? ` · <a href="#" onclick="setAvatarData(null);return false">retirer</a>` : ""}</p></div></div>
    ${profileHtml(u)}</div>
    <div class="card"><h2>🎽 Mon numéro</h2>
    <p class="mut">Les numéros entourés en jaune collent à tes postes. Ceux barrés sont déjà pris.</p>
    <div class="nums">${Array.from({length: 99}, (_, i) => i + 1).map(n => `<button class="${u.number === n ? "on" : rec.has(n) ? "rec" : ""}"
      ${taken.has(n) ? `disabled title="Pris par ${esc(taken.get(n))}"` : ""} onclick="setNumber(${n})">${n}</button>`).join("")}</div></div>
    <div class="card"><h2>🔁 Mes postes secondaires</h2><p class="mut">Utile pour faire tourner les équipes :</p>
    <div>${Object.keys(POS).filter(p => p !== u.main).map(p => `<label style="display:inline-flex;gap:6px;margin-right:14px;align-items:center">
      <input type="checkbox" style="width:auto;margin:0" ${u.secondary.includes(p) ? "checked" : ""} onchange="toggleSec('${p}',this.checked)">${POS[p]}</label>`).join("")}</div>
    <p style="margin-top:16px"><button class="ghost" onclick="retake()">Repasser le test</button></p></div>`;
}
async // Fiche d'un joueur (lecture seule)
function player(id) {
  const u = db.users.find(x => x.id === id); if (!u) return go("team");
  if (u.id === myId) return go("profile");
  const past = db.matches.filter(m => m.date < today());
  const counts = {};
  past.forEach(m => { const L = layout(m); m.slots.forEach((s, i) => { if (s === id && L[i]) counts[L[i][0]] = (counts[L[i][0]] || 0) + 1; }); });
  const nm = nextMatch(), w = nm?.wishes?.[id];
  $("#app").innerHTML = `<p><a href="#team">← Retour à l'équipe</a></p>
    <div class="card"><div class="prof-head">${avHtml(u, "big")}
      <div><h1 style="margin:0">${esc(u.name)} ${u.number ? `<span class="num" style="font-size:22px;height:36px;min-width:36px">${u.number}</span>` : ""}</h1>
      <p class="mut" style="margin:4px 0 0">${played(id)} match(s) joué(s)${nm ? ` · Prochain match : ${!w ? "pas encore répondu" : w.dispo ? "✅ dispo" + (w.pos ? ", veut jouer " + POS[w.pos] : "") : "❌ absent"}` : ""}</p></div></div>
    ${profileHtml(u)}</div>
    <div class="card"><h2>📊 Postes joués</h2>${Object.keys(counts).length
      ? Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([p, n]) => `<span class="tag">${POS[p]} : <b>${n}</b></span>`).join("")
      : '<p class="mut">Pas encore de match joué.</p>'}</div>`;
}
async function setNumber(n) {
  const u = me(); u.number = u.number === n ? null : n; await saveProfile(u); profile();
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

// Démarrage : reprend la session si déjà connecté
(async () => {
  if (SUPABASE_URL.includes("VOTRE-PROJET")) return $("#app").innerHTML = `<div class="card"><h1>Configuration requise</h1>
    <p class="mut">Renseigne l'URL et la clé de ton projet Supabase dans <b>config.js</b>.</p></div>`;
  const {data} = await sb.auth.getSession();
  if (data.session) await ensureProfile(data.session.user);
  render();
})();
