// iA_k_venir — API réservations (Vercel Function, Node.js)
// Reçoit les demandes du formulaire du site, les valide et les enregistre
// dans un stockage Vercel Blob privé.
//
// POST   /api/reservations                 -> enregistre une demande (public)
// GET    /api/reservations?key=...         -> liste les demandes (admin)
// DELETE /api/reservations?key=...&id=...  -> supprime une demande (admin)

import { put, list, get, del } from '@vercel/blob';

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

function sameKey(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export default async function handler(req, res) {
  const url = new URL(req.url, 'https://iakvenir.vercel.app');
  const adminKey = process.env.RESERVATIONS_ADMIN_KEY || '';
  const provided = url.searchParams.get('key') || '';
  const isAdmin = adminKey.length > 0 && sameKey(provided, adminKey);

  try {
    if (req.method === 'POST') {
      const d = readBody(req);

      const prenom = text(d['res-prenom'], 80);
      const nom = text(d['res-nom'], 80);
      const email = text(d['res-email'], 200).toLowerCase();
      const phoneRaw = text(d['res-phone'], 40);
      const phone = phoneRaw.replace(/[\s.\-()]/g, '');
      const pickup = text(d['res-pickup'], 300);
      const drop = text(d['res-drop'], 300);

      if (prenom.length < 2) return send(res, 400, { success: false, message: 'Prénom requis' });
      if (nom.length < 2) return send(res, 400, { success: false, message: 'Nom requis' });
      if (!EMAIL_RE.test(email)) return send(res, 400, { success: false, message: 'Email invalide' });
      if (!PHONE_RE.test(phone)) return send(res, 400, { success: false, message: 'Téléphone invalide' });
      if (pickup.length < 5) return send(res, 400, { success: false, message: 'Adresse de départ trop courte ou incohérente' });
      if (drop.length < 5) return send(res, 400, { success: false, message: 'Destination trop courte ou incohérente' });

      // Photo Face ID (data URL) : optionnelle, stockée à part dans le Blob privé
      const photoRaw = typeof d['res-photo'] === 'string' ? d['res-photo'] : '';
      let photoBuffer = null;
      let photoContentType = 'image/jpeg';
      if (photoRaw) {
        const m = /^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/.exec(photoRaw);
        if (m) {
          photoContentType = m[1] === 'image/jpg' ? 'image/jpeg' : m[1];
          photoBuffer = Buffer.from(m[2].replace(/\s/g, ''), 'base64');
          if (photoBuffer.length < 100 || photoBuffer.length > 4 * 1024 * 1024) photoBuffer = null;
        }
      }

      const id = 'res_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8);

      let photoStored = false;
      let photoError = '';
      if (photoBuffer) {
        try {
          await put('reservations/photos/' + id + '.jpg', photoBuffer, {
            access: 'private',
            addRandomSuffix: false,
            contentType: photoContentType
          });
          photoStored = true;
        } catch (e) {
          photoError = String((e && e.message) || e).slice(0, 200);
          console.error('[reservations] photo non enregistree', photoError);
        }
      }
      const paxRaw = parseInt(d['res-pax'], 10);

      const record = {
        id: id,
        createdAt: new Date().toISOString(),
        status: 'nouvelle',
        source: 'site',
        prenom: prenom,
        nom: nom,
        email: email,
        phone: phoneRaw,
        pickup: pickup,
        drop: drop,
        pax: Math.min(Math.max(paxRaw || 1, 1), 8),
        duration: text(d['res-duration'], 60),
        price_est: text(d['res-price-est'], 60),
        pickup_datetime: text(d['res-pickup-datetime'], 100),
        arrival_datetime: text(d['res-arrival-datetime'], 100),
        option_type: text(d['res-opt'], 120),
        ambiance: text(d['res-ambiance'], 120),
        notes: text(d['res-notes'], 4000),
        photo: photoStored,
        photoReceived: Boolean(photoRaw),
        photoBytes: photoBuffer ? photoBuffer.length : 0,
        photoError: photoError
      };

      await put('reservations/' + id + '.json', JSON.stringify(record), {
        access: 'private',
        addRandomSuffix: false,
        contentType: 'application/json'
      });

      return send(res, 201, { success: true, message: 'Réservation enregistrée', id: id });
    }

    if (req.method === 'GET') {
      if (!isAdmin) return send(res, 401, { success: false, message: 'Non autorisé' });

      // Téléchargement du PDF généré par le bouton du site : GET ?key=...&pdf=res_...
      const pdfId = url.searchParams.get('pdf') || '';
      if (pdfId) {
        if (!/^res_[0-9]+_[a-z0-9]+$/.test(pdfId)) return send(res, 400, { success: false, message: 'Identifiant invalide' });
        const gotPdf = await get('reservations/pdfs/' + pdfId + '.pdf', { access: 'private' });
        if (!gotPdf || gotPdf.statusCode !== 200) return send(res, 404, { success: false, message: 'PDF introuvable' });
        const pdfBuf = Buffer.from(await new Response(gotPdf.stream).arrayBuffer());
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', 'inline; filename="' + pdfId + '.pdf"');
        res.setHeader('Cache-Control', 'no-store');
        res.end(pdfBuf);
        return;
      }

      // Téléchargement de la photo d'une réservation : GET ?key=...&photo=res_...
      const photoId = url.searchParams.get('photo') || '';
      if (photoId) {
        if (!/^res_[0-9]+_[a-z0-9]+$/.test(photoId)) return send(res, 400, { success: false, message: 'Identifiant invalide' });
        const gotPhoto = await get('reservations/photos/' + photoId + '.jpg', { access: 'private' });
        if (!gotPhoto || gotPhoto.statusCode !== 200) return send(res, 404, { success: false, message: 'Photo introuvable' });
        const buf = Buffer.from(await new Response(gotPhoto.stream).arrayBuffer());
        res.statusCode = 200;
        res.setHeader('Content-Type', (gotPhoto.blob && gotPhoto.blob.contentType) || 'image/jpeg');
        res.setHeader('Cache-Control', 'no-store');
        res.end(buf);
        return;
      }

      const blobs = [];
      let cursor;
      do {
        const page = await list({ prefix: 'reservations/', limit: 1000, cursor: cursor });
        for (const b of page.blobs) blobs.push(b);
        cursor = page.hasMore ? page.cursor : undefined;
      } while (cursor);

      const pdfById = {};
      for (const b of blobs) {
        if (b.pathname.startsWith('reservations/pdfs/') && b.pathname.endsWith('.pdf')) {
          pdfById[b.pathname.slice('reservations/pdfs/'.length, -4)] = b.uploadedAt || true;
        }
      }

      const reservations = [];
      for (const b of blobs) {
        if (!b.pathname.endsWith('.json')) continue;
        try {
          const got = await get(b.pathname, { access: 'private' });
          if (!got || got.statusCode !== 200) continue;
          const raw = await new Response(got.stream).text();
          const rec = JSON.parse(raw);
          rec.pdf = Object.prototype.hasOwnProperty.call(pdfById, rec.id);
          if (rec.pdf) rec.pdfUploadedAt = pdfById[rec.id];
          reservations.push(rec);
        } catch (e) {
          console.error('[reservations] lecture impossible', b.pathname, e && e.message);
        }
      }

      reservations.sort(function (a, b) {
        return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
      });

      return send(res, 200, { success: true, count: reservations.length, reservations: reservations });
    }

    if (req.method === 'DELETE') {
      if (!isAdmin) return send(res, 401, { success: false, message: 'Non autorisé' });
      const id = url.searchParams.get('id') || '';
      if (!/^res_[0-9]+_[a-z0-9]+$/.test(id)) return send(res, 400, { success: false, message: 'Identifiant invalide' });
      await del('reservations/' + id + '.json');
      try { await del('reservations/photos/' + id + '.jpg'); } catch (e) { /* photo absente */ }
      try { await del('reservations/pdfs/' + id + '.pdf'); } catch (e) { /* pdf absent */ }
      return send(res, 200, { success: true, deleted: id });
    }

    res.setHeader('Allow', 'POST, GET, DELETE');
    return send(res, 405, { success: false, message: 'Méthode non autorisée' });
  } catch (err) {
    console.error('[reservations]', err);
    return send(res, 500, { success: false, message: "Erreur lors de l'enregistrement de la réservation" });
  }
}
