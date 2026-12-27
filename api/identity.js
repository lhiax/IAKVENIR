// iA_k_venir — API identité (Vercel Function, Node.js)
// Enregistre les coordonnées saisies dans le formulaire d'accueil
// (« DESTINATION FUTUR ») dans le stockage Vercel Blob privé.
//
// POST /api/identity -> { success, id }

import { put } from '@vercel/blob';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_RE = /^(?:\+33|0)[1-9]\d{8}$/;

function send(res, status, payload) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}

function text(value, max) {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') {
    try { return JSON.parse(req.body); } catch (e) { return {}; }
  }
  return {};
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return send(res, 405, { success: false, message: 'Méthode non autorisée' });
  }

  try {
    const d = readBody(req);
    const prenom = text(d.prenom, 80);
    const nom = text(d.nom, 80);
    const email = text(d.email, 200).toLowerCase();
    const phoneRaw = text(d.phone, 40);
    const phone = phoneRaw.replace(/[\s.\-()]/g, '');

    if (prenom.length < 2 || nom.length < 2) return send(res, 400, { success: false, message: 'Nom/Prénom invalide' });
    if (!EMAIL_RE.test(email)) return send(res, 400, { success: false, message: 'Email invalide' });
    if (!PHONE_RE.test(phone)) return send(res, 400, { success: false, message: 'Numéro de téléphone invalide' });

    const id = 'id_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8);
    const record = { id: id, createdAt: new Date().toISOString(), source: 'site', prenom: prenom, nom: nom, email: email, phone: phoneRaw };

    await put('identities/' + id + '.json', JSON.stringify(record), {
      access: 'private',
      addRandomSuffix: false,
      contentType: 'application/json'
    });

    return send(res, 201, { success: true, id: id });
  } catch (err) {
    console.error('[identity]', err);
    return send(res, 500, { success: false, message: "Erreur lors de la sauvegarde de l'identité" });
  }
}
