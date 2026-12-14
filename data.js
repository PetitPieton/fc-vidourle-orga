// Postes affichés
const POS = {GB:"Gardien",DC:"Défenseur central",DD:"Latéral droit",DG:"Latéral gauche",MDC:"Milieu défensif",MC:"Milieu central",MOC:"Milieu offensif",AD:"Ailier droit",AG:"Ailier gauche",BU:"Buteur"};

// Questions de mise en situation : chaque réponse donne des points cachés à des "profils".
// LAT et AIL sont ensuite répartis à droite / gauche selon le pied fort.
const QUIZ = [
 {q:"Match à 0-0, 85e minute. Ton équipe pousse. Spontanément tu penses…",o:[
  ["« Surtout on ne prend pas de but bête maintenant. »",{DC:2,GB:2,MDC:1}],
  ["« Il me faut juste un ballon dans la surface. »",{BU:3,MOC:1}],
  ["« Si je prends mon couloir, je peux faire la différence. »",{AIL:2,LAT:2}],
  ["« Il faut garder le ballon et attendre l'ouverture. »",{MC:3,MDC:1}]]},
 {q:"Au foot à 5 entre potes, tu finis en général…",o:[
  ["Dans les cages, parce que quelqu'un doit le faire et que ça ne te dérange pas.",{GB:3}],
  ["Derrière, à couper les passes et à râler sur les replis.",{DC:2,MDC:2}],
  ["Partout : tu ne t'arrêtes jamais de courir.",{MC:2,LAT:2,MDC:1}],
  ["Devant, à attendre le ballon pour enchaîner.",{BU:2,AIL:1,MOC:1}]]},
 {q:"Un coéquipier perd le ballon bêtement. Ta réaction immédiate ?",o:[
  ["Tu sprintes pour le récupérer, sans réfléchir.",{MDC:2,LAT:1,AIL:1}],
  ["Tu te replaces pour couvrir l'espace qu'il a laissé.",{DC:3,GB:1}],
  ["Tu cries une consigne pour réorganiser tout le monde.",{GB:2,DC:1,MC:1}],
  ["Tu restes haut : s'il y a récup, il faudra une solution devant.",{BU:2,MOC:2}]]},
 {q:"Dans un jeu vidéo de foot, ce que tu aimes le plus faire…",o:[
  ["La passe en profondeur qui casse une ligne.",{MOC:3,MC:1}],
  ["Le une-deux puis la frappe.",{BU:2,MOC:1}],
  ["Le centre parfait sur la tête de l'attaquant.",{AIL:1,LAT:3}],
  ["Le tacle glissé au bon moment.",{DC:2,MDC:2}]]},
 {q:"Ton équipe défend un corner adverse. Tu veux être…",o:[
  ["Au marquage du plus grand de leurs joueurs.",{DC:3}],
  ["Sur la ligne, à gérer tout le monde.",{GB:3}],
  ["Au point de penalty pour repousser les deuxièmes ballons.",{MDC:2,MC:1}],
  ["Près du rond central, prêt pour le contre.",{AIL:2,BU:2}]]},
 {q:"Quel compliment te ferait le plus plaisir après un match ?",o:[
  ["« On ne t'a pas vu… et c'est pour ça qu'on n'a rien pris. »",{DC:2,MDC:2,GB:1}],
  ["« Tu as fait jouer tout le monde. »",{MC:3,MOC:1}],
  ["« Tu les as rendus fous sur ton côté. »",{AIL:3,LAT:1}],
  ["« Sans toi on ne marquait pas. »",{BU:3}]]},
 {q:"Tu reçois le ballon dos au but, un défenseur dans le dos.",o:[
  ["Tu protèges et tu remets en une touche.",{BU:2,MC:1}],
  ["Tu tentes un demi-tour rapide.",{MOC:2,AIL:1,BU:1}],
  ["Tu ne te serais jamais mis dans cette position.",{DC:2,LAT:1,GB:1}],
  ["Tu joues en retrait pour garder la possession.",{MDC:2,MC:1}]]},
 {q:"Il pleut, terrain lourd, l'équipe d'en face balance de longs ballons. Ça t'inspire…",o:[
  ["Parfait, les duels aériens c'est mon truc.",{DC:2,BU:2}],
  ["Je vais devoir être irréprochable sur mes sorties.",{GB:3}],
  ["Les deuxièmes ballons vont être pour moi.",{MDC:3}],
  ["Je vais faire des allers-retours toute la soirée.",{LAT:3,AIL:1}]]},
 {q:"Contre-attaque à 3 contre 2. Tu es où ?",o:[
  ["Au milieu, avec le ballon, à choisir le bon côté.",{MOC:2,MC:2}],
  ["Sur l'aile, lancé à pleine vitesse.",{AIL:3}],
  ["Dans l'axe, à attaquer le second poteau.",{BU:3}],
  ["Derrière, je reste couvrir au cas où.",{DC:2,MDC:1,GB:1}]]},
 {q:"Tu dois choisir un super-pouvoir footballistique.",o:[
  ["Voir tout le terrain comme d'en haut.",{MC:2,MOC:2,GB:1}],
  ["Ne jamais être fatigué.",{LAT:2,MDC:2}],
  ["Des réflexes surhumains.",{GB:3}],
  ["Ne jamais rater une occasion.",{BU:3}]]},
 {q:"Penalty pour nous à la dernière minute. Personne ne se désigne.",o:[
  ["Je prends le ballon sans hésiter.",{BU:2,MOC:1}],
  ["Je le donne à celui qui est le plus en confiance.",{MC:2,DC:1}],
  ["Je vais me placer pour un éventuel rebond.",{AIL:2,MDC:1}],
  ["Je reste derrière, prêt si ça tourne mal.",{GB:2,DC:1,LAT:1}]]},
 {q:"En face, il y a le plus rapide du groupe. Un coéquipier te dit : « Il est pour toi. »",o:[
  ["Génial, je vais le coller tout le match.",{LAT:3,MDC:1}],
  ["Je préfère l'attendre et lire ses courses.",{DC:2,LAT:1}],
  ["Je vais plutôt l'obliger à défendre lui.",{AIL:2,MOC:1}],
  ["Ça va être chaud, mais je communiquerai pour qu'on soit deux.",{GB:1,MDC:1,MC:1}]]},
 {q:"Ton action préférée à regarder en vidéo :",o:[
  ["Une parade réflexe à bout portant.",{GB:3}],
  ["Un dribble qui élimine trois joueurs.",{AIL:2,MOC:2}],
  ["Une récupération puis une relance propre.",{MDC:2,DC:1,MC:1}],
  ["Une reprise de volée en pleine lucarne.",{BU:3}]]},
];

// Questions "profil" : pas de note globale, juste une étiquette qualitative par domaine
const SKILLS = [
 {k:"Physique",q:"Fin de match, 80e minute, il faut encore faire un sprint de 40 m. Honnêtement…",o:[
  ["Je le fais comme à la 1re minute.","Gros réservoir"],
  ["Je le fais, mais j'aurai besoin de souffler après.","Endurance correcte"],
  ["Je préfère bien me placer pour éviter de devoir courir.","Gère ses efforts"]]},
 {k:"Vitesse",q:"Course pour un ballon en profondeur contre un défenseur moyen :",o:[
  ["Je gagne quasi toujours la course.","Explosif"],
  ["Ça dépend du départ.","Vitesse moyenne"],
  ["Je compense par l'anticipation.","Mise sur l'anticipation"]]},
 {k:"Dribble",q:"1 contre 1 face à un défenseur, rien autour :",o:[
  ["Je le provoque, j'adore ça.","Provocateur"],
  ["Je tente si l'espace est là, sinon je joue simple.","Dribble utile"],
  ["Je cherche une passe, le dribble ce n'est pas mon jeu.","Joue simple"]]},
 {k:"Tir",q:"Le ballon arrive à 20 m du but, devant toi :",o:[
  ["Je frappe, sans réfléchir.","Frappe de loin"],
  ["Je m'approche pour une frappe plus sûre.","Finisseur de près"],
  ["Je cherche un coéquipier mieux placé.","Passeur avant tout"]]},
 {k:"Passe",q:"Une passe de 40 m pour changer le jeu :",o:[
  ["Je la tente et elle arrive souvent.","Jeu long"],
  ["Je préfère deux passes courtes.","Jeu court"],
  ["Je la tente… parfois elle arrive.","En progression"]]},
 {k:"Duels",q:"Un duel épaule contre épaule pour un ballon :",o:[
  ["Je ne lâche rien, j'aime le contact.","Costaud"],
  ["Je joue plutôt sur l'astuce pour le gagner.","Malin"],
  ["J'évite, je préfère arriver avant.","Évite le contact"]]},
 {k:"Pied fort",q:"Tu tapes avec quel pied ?",o:[
  ["Droit","Droit"],["Gauche","Gauche"],["Les deux","Ambidextre"]]},
];

// Formats de match (par équipe, gardien compris) : coordonnées en % (notre but en bas)
const FORMATIONS = {
 "5 contre 5":[["GB",50,92],["DC",50,70],["AG",20,45],["AD",80,45],["BU",50,18]],
 "6 contre 6":[["GB",50,92],["DC",32,72],["DC",68,72],["MC",50,48],["BU",35,18],["BU",65,18]],
 "7 contre 7":[["GB",50,92],["DC",30,72],["DC",70,72],["MC",50,52],["AG",15,38],["AD",85,38],["BU",50,15]],
 "8 contre 8":[["GB",50,92],["DG",18,70],["DC",50,74],["DD",82,70],["MC",50,50],["AG",18,32],["AD",82,32],["BU",50,15]],
 "9 contre 9":[["GB",50,92],["DG",15,70],["DC",50,74],["DD",85,70],["MC",32,50],["MC",68,50],["AG",15,28],["AD",85,28],["BU",50,15]],
 "11 contre 11 (4-4-2)":[["GB",50,92],["DG",15,72],["DC",38,76],["DC",62,76],["DD",85,72],["AG",15,45],["MC",38,50],["MC",62,50],["AD",85,45],["BU",38,18],["BU",62,18]],
 "11 contre 11 (4-3-3)":[["GB",50,92],["DG",15,72],["DC",38,76],["DC",62,76],["DD",85,72],["MDC",50,58],["MC",30,46],["MC",70,46],["AG",15,22],["BU",50,15],["AD",85,22]],
};

// Formats générés automatiquement (10, 12 à 16 contre X)
function genFormation(n) {
  const o = n - 1;
  const def = Math.min(5, Math.round(o * 0.38)), att = Math.min(3, Math.max(1, Math.round(o * 0.22)));
  let rem = o - def - att;
  const mids = []; // lignes de milieu, de la plus défensive à la plus offensive
  while (rem > 0) { const k = Math.min(rem > 5 ? Math.ceil(rem / 2) : rem, 5); mids.unshift(k); rem -= k; }
  const lab = {
    def: k => k === 4 ? ["DG","DC","DC","DD"] : k === 5 ? ["DG","DC","DC","DC","DD"] : Array(k).fill("DC"),
    mid: (k, last) => !last ? Array(k).fill("MDC") : k >= 4 && att < 3 ? ["AG", ...Array(k - 2).fill("MC"), "AD"] : Array(k).fill("MC"),
    att: k => k === 3 ? ["AG","BU","AD"] : Array(k).fill("BU"),
  };
  const rows = [[lab.def(def), 76], ...mids.map((k, i) => [lab.mid(k, i === mids.length - 1), 58 - i * (30 / mids.length)]), [lab.att(att), 16]];
  const out = [["GB", 50, 93]];
  rows.forEach(([ps, y]) => ps.forEach((p, i) => out.push([p, Math.round((i + 1) * 100 / (ps.length + 1)), Math.round(y)])));
  return out;
}
{
  const F = {}, base = FORMATIONS;
  for (const k of ["5 contre 5","6 contre 6","7 contre 7","8 contre 8","9 contre 9"]) F[k] = base[k];
  F["10 contre 10"] = genFormation(10);
  F["11 contre 11 (4-4-2)"] = base["11 contre 11 (4-4-2)"]; F["11 contre 11 (4-3-3)"] = base["11 contre 11 (4-3-3)"];
  for (let n = 12; n <= 16; n++) F[`${n} contre ${n}`] = genFormation(n);
  for (const k in base) delete base[k];
  Object.assign(base, F);
}
const MIN_PLAYERS = 10; // au moins du 5 contre 5
