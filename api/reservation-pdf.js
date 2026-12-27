// iA_k_venir — réception du PDF généré par le bouton du site
// POST /api/reservation-pdf  { id: "res_...", pdf: "data:application/pdf;base64,..." }
// Stocke le PDF dans Vercel Blob privé sous reservations/pdfs/<id>.pdf
import { put, get } from '@vercel/blob';

function send(res, status, payload) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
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
    const id = typeof d.id === 'string' ? d.id.trim() : '';
    if (!/^res_[0-9]+_[a-z0-9]+$/.test(id)) return send(res, 400, { success: false, message: 'Identifiant invalide' });

    const pdfRaw = typeof d.pdf === 'string' ? d.pdf : '';
    let b64 = '';
    if (pdfRaw.startsWith('data:application/pdf;base64,')) b64 = pdfRaw.slice('data:application/pdf;base64,'.length);
    else if (/^[A-Za-z0-9+/=\s]+$/.test(pdfRaw)) b64 = pdfRaw;
    else return send(res, 400, { success: false, message: 'PDF manquant ou invalide' });

    const buf = Buffer.from(b64.replace(/\s/g, ''), 'base64');
    if (buf.length < 500 || buf.length > 15 * 1024 * 1024) return send(res, 400, { success: false, message: 'Taille du PDF invalide' });
    if (buf.slice(0, 5).toString('ascii') !== '%PDF-') return send(res, 400, { success: false, message: 'Fichier PDF invalide' });

    const existing = await get('reservations/' + id + '.json', { access: 'private' });
    if (!existing || existing.statusCode !== 200) return send(res, 404, { success: false, message: 'Réservation introuvable' });

    await put('reservations/pdfs/' + id + '.pdf', buf, {
      access: 'private',
      addRandomSuffix: false,
      contentType: 'application/pdf',
      allowOverwrite: true
    });

    return send(res, 200, { success: true, id: id, size: buf.length });
  } catch (err) {
    console.error('[reservation-pdf]', err && err.message);
    return send(res, 500, { success: false, message: "Erreur lors de l'enregistrement du PDF" });
  }
}
