'use strict';
// Generateur de fiche de mission iAkvenir (modele du site, avec photo Face ID optionnelle).
// Usage: node build_fiche_mission.js <reservation.json> <dossier_sortie>
// Le dossier courant doit contenir logo_iakvenir_new.png, carte_visite_1.png, carte_visite_2.png
// et, si la reservation a une photo, photo_client.jpg.
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const args = process.argv.slice(2);
const filenameOnly = args[0] === '--filename';
if (args.length < 1 || (filenameOnly && args.length < 2)) { console.error('usage: node build_fiche_mission.js <reservation.json> <dossier_sortie>  OU  node build_fiche_mission.js --filename <reservation.json>'); process.exit(1); }
const jsonPath = filenameOnly ? args[1] : args[0];
const r = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
const wd = process.cwd();
const outDir = filenameOnly ? wd : (args[1] || wd);

const AMBIANCE = {
  'silence': 'Silence (Protocole Furtif)',
  'relax': 'SomaFM Groove (Lounge)',
  'futuriste': 'Nightride FM (Synthwave)',
  'retro': 'SomaFM U80s (Synthpop)',
  'dab': 'FIP (National)',
  'dkl': 'France Bleu Alsace (Fiable)',
  'rdl': 'Radio Classique (Excellence)',
  'fg-main': 'FIP Electro (Mix)',
  'fg-chic': 'SomaFM Groove Salad (Chill)',
  'fg-deep': 'SomaFM Deep Space (Ambient)',
  'autoroute': 'Info Route Alsace (Local)',
  'puls-dance': 'Puls Dance (Club)',
  'puls-hits': 'Puls Hits (Top 40)',
  'puls-club': 'Puls Club (Night)',
  'puls-lounge': 'Puls Lounge (Relax)',
  'puls-trance': 'Puls Trance (Hyper)',
  'puls-2000': 'Puls 2000 (Millennium)',
  'puls-90': 'Puls 90 (Retro)',
  'puls-80': 'Puls 80 (Gold)'
};
const OPTIONS = {
  '': 'Aucune option',
  'reportage': 'Reportage Photo',
  'transport+reportage': 'Transport + Photo',
  'bons-plans': 'Expérience / Bons Plans'
};

function q(v) {
  return String(v == null ? '' : v).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r?\n/g, ' ');
}
function strip(s) {
  return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}
function pad2(n) { return String(n).padStart(2, '0'); }
function filePart(s) {
  return strip(s).replace(/['\u2019]/g, '').replace(/\([^)]*\)/g, '').replace(/[^A-Za-z0-9 -]/g, '').trim().replace(/\s+/g, '-');
}
function communeOf(addr) {
  const parts = String(addr || '').split(',').map(function (s) { return s.trim(); }).filter(Boolean);
  let idx = -1;
  for (let i = 0; i < parts.length; i++) { if (/\b\d{5}\b/.test(parts[i])) { idx = i; break; } }
  let c = '';
  if (idx > 0) { c = parts[idx - 1]; }
  else {
    const p = parts.slice();
    if (p.length && /^(France|FR|Deutschland|Germany|Belgique|Belgium|Luxembourg|Suisse|Switzerland|Schweiz)$/i.test(p[p.length - 1])) p.pop();
    if (p.length >= 2 && (/^\d/.test(p[0]) || /^(rue|avenue|av\.?|route|rte|chemin|impasse|boulevard|bd|place|quai|all[ée]e|faubourg|lotissement|lieu-dit|domaine|hameau)\b/i.test(p[0]))) { c = p[p.length - 1]; }
    else { c = p[0] || ''; }
  }
  c = c.replace(/\([^)]*\)/g, '').trim();
  return filePart(c) || 'Commune';
}
function parisParts(iso) {
  try {
    const d = new Date(iso);
    const parts = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d);
    const o = {};
    for (const p of parts) o[p.type] = p.value;
    return { date: o.day + '/' + o.month + '/' + o.year, time: o.hour + ':' + o.minute, ymd: o.year + '-' + o.month + '-' + o.day, hm: o.hour + 'h' + o.minute };
  } catch (e) {
    return { date: '', time: '', ymd: '', hm: '' };
  }
}
function dispAddress(s) {
  return String(s || 'Non spécifié').trim().replace(/,\s*France\s*$/i, ', FR');
}

const nom = String(r.nom || '').trim();
const prenom = String(r.prenom || '').trim();
const client = strip(nom).toUpperCase() + ' ' + prenom;
const phone = String(r.phone || '');
const email = String(r.email || '');
const pickupDisp = dispAddress(r.pickup);
const dropDisp = dispAddress(r.drop);
const when = String(r.pickup_datetime || '--');
const pax = parseInt(r.pax, 10) || 1;
const paxLabel = pax === 1 ? '1 personne' : String(pax) + ' personnes';
const optLabel = OPTIONS[String(r.option_type || '')] || String(r.option_type || 'Aucune option');
const ambianceLabel = AMBIANCE[String(r.ambiance || '')] || String(r.ambiance || 'Aucune');
const price = String(r.price_est || 'Sur devis');

const photoFile = path.join(wd, 'photo_client.jpg');
const hasPhoto = fs.existsSync(photoFile);
if (r.photo && !hasPhoto) console.error('ATTENTION: reservation avec photo mais photo_client.jpg absent dans ' + wd);

const created = parisParts(r.createdAt || r.created_at || new Date().toISOString());
let datePart = '', timePart = '';
const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2})/.exec(when.trim());
if (m) { datePart = m[3] + '-' + pad2(m[2]) + '-' + pad2(m[1]); timePart = pad2(m[4]) + 'h' + m[5]; }
else { datePart = created.ymd; timePart = created.hm; }

const fname = (filePart(nom).toUpperCase() || 'CLIENT') + '_' + (filePart(prenom) || 'Passager') + '_' + datePart + '_' + timePart + '_' + communeOf(r.pickup) + '_' + communeOf(r.drop) + '.pdf';
if (filenameOnly) { console.log(fname); process.exit(0); }

const P = [];
P.push('#set page(width: 210mm, height: 297mm, margin: 0pt, fill: white)');
P.push('#set text(font: "Liberation Sans", size: 11pt, fill: rgb("#141414"), lang: "fr")');
P.push('#let spot(x, y, body) = place(top + left, dx: x * 1mm, dy: y * 1mm, body)');
P.push('#let rouge = rgb("#ff3333")');
P.push('#place(top + left, rect(width: 210mm, height: 30mm, fill: rgb("#000000"), stroke: none))');
P.push('#place(top + left, dx: 8mm, dy: 3mm, box(width: 24mm, height: 24mm, image("logo_iakvenir_new.png", width: 24mm, height: 24mm)))');
P.push('#place(top + left, dy: 10.5mm, box(width: 210mm, align(center, text(size: 18pt, weight: "bold", fill: white, "IAKVENIR - MISSION"))))');
P.push('#spot(20, 45, text(size: 14pt, weight: "bold", "CLIENT / PASSAGER"))');
P.push('#spot(20, 54, text(size: 11pt, "' + q(client) + '"))');
P.push('#spot(20, 60, text(size: 11pt, "' + q(phone) + '"))');
P.push('#spot(20, 66, text(size: 10.5pt, "' + q(email) + '"))');
if (hasPhoto) {
  P.push('#place(top + left, dx: 150mm, dy: 45mm, image("photo_client.jpg", width: 30mm, height: 40mm))');
  P.push('#place(top + left, dx: 150mm, dy: 45mm, rect(width: 30mm, height: 40mm, stroke: 0.5pt + rouge, fill: none))');
  P.push('#spot(150, 89, box(width: 30mm, align(center, text(size: 7pt, fill: rouge, "SCAN FACIAL OK"))))');
}
P.push('#spot(20, 96, line(length: 170mm, stroke: 1.5pt + rouge))');
P.push('#spot(20, 105, text(size: 14pt, weight: "bold", "ITINÉRAIRE"))');
P.push('#spot(20, 115, text(size: 10pt, fill: rgb("#646464"), "DÉPART"))');
P.push('#spot(60, 115, text(size: ' + (pickupDisp.length > 58 ? 8 : (pickupDisp.length > 46 ? 9 : 11)) + 'pt, "' + q(pickupDisp) + '"))');
P.push('#spot(20, 124, text(size: 10pt, fill: rgb("#646464"), "DESTINATION"))');
P.push('#spot(60, 124, text(size: ' + (dropDisp.length > 58 ? 8 : (dropDisp.length > 46 ? 9 : 11)) + 'pt, "' + q(dropDisp) + '"))');
P.push('#spot(20, 133, text(size: 10pt, fill: rgb("#646464"), "DATE / HEURE"))');
P.push('#spot(60, 133, text(size: 11pt, "' + q(when) + '"))');
P.push('#spot(20, 142, text(size: 9pt, fill: rgb("#646464"), "PASSAGERS / OPTIONS"))');
P.push('#spot(60, 142, text(size: 9pt, "' + q(paxLabel + '  |  ' + optLabel) + '"))');
P.push('#spot(20, 158, line(length: 170mm, stroke: 1.5pt + rouge))');
P.push('#spot(20, 169, text(size: 14pt, weight: "bold", "ATMOSPHÈRE & VÉHICULE"))');
P.push('#spot(20, 178, text(size: 10pt, "Habitacle climatisé: 20°C"))');
P.push('#spot(20, 185, text(size: 10pt, style: "italic", fill: rgb("#505050"), "Trajet effectué en Tesla Model 3 blanche intérieur blanc avec Laurent votre chauffeur."))');
P.push('#spot(20, 199, text(size: 11pt, weight: "bold", "NOTES DE MISSION:"))');
P.push('#spot(20, 205.5, text(size: 10pt, "Ambiance sonore: ' + q(ambianceLabel) + '"))');
const noteLines = String(r.notes || '').split(/\r?\n/).map(function (s) { return s.trim(); }).filter(function (s) { return s && !/^Estimation Mission:?$/i.test(s); });
if (noteLines.length === 0) noteLines.push('Aucune note particulière.');
for (let i = 0; i < noteLines.length; i++) {
  let line = noteLines[i];
  if (!/^[-•]/.test(line)) line = '- ' + line;
  P.push('#spot(20, ' + (214.9 + i * 4.7).toFixed(1) + ', text(size: 10pt, "' + q(line) + '"))');
}
P.push('#place(top + left, dx: 115mm, dy: 220mm, rect(width: 75mm, height: 20mm, fill: rgb("#000000"), stroke: none))');
P.push('#spot(115, 225.5, box(width: 75mm, align(center, text(size: 8pt, fill: rgb("#969696"), "MONTANT ESTIMÉ"))))');
P.push('#spot(115, 231.5, box(width: 75mm, align(center, text(size: 18pt, weight: "bold", fill: white, "' + q(price) + '"))))');
P.push('#spot(20, 245, image("carte_visite_1.png", width: 75mm))');
P.push('#spot(115, 245, image("carte_visite_2.png", width: 75mm))');
P.push('#spot(20, 239.5, text(size: 7.5pt, fill: rgb("#888888"), "Réf. ' + q(r.id) + ' · reçue le ' + q(created.date + ' à ' + created.time) + '"))');

for (const asset of ['logo_iakvenir_new.png', 'carte_visite_1.png', 'carte_visite_2.png']) {
  if (!fs.existsSync(path.join(wd, asset))) { console.error('ERREUR: image manquante ' + asset + ' dans ' + wd); process.exit(2); }
}
const typPath = path.join(wd, 'fiche_mission.typ');
fs.writeFileSync(typPath, P.join('\n') + '\n', 'utf8');
fs.mkdirSync(outDir, { recursive: true });
const outPath = path.join(outDir, fname);
cp.execFileSync('typst', ['compile', typPath, outPath], { cwd: wd, stdio: 'inherit' });
console.log('PDF_PATH=' + outPath);
console.log('PDF_FILENAME=' + fname);
