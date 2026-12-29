import { getFirestore } from 'firebase-admin/firestore';
import { getAdminApp } from './_lib/firebaseAdmin.js';
import { requireUser } from './_lib/requireUser.js';

/**
 * POST /api/delete-account  (Authorization: Bearer <own ID token>)
 *
 * Erases the CALLER's Firestore data with the Admin SDK (rules forbid the client to delete
 * listening_history). The uid comes only from the verified token. The Firebase Auth user itself is
 * deleted by the client afterwards, only if this succeeded. Safe to call again after a failure.
 *
 *   listening_history where userId == uid        (batches of 500)
 *   parties/{any}/members/{uid}                  (room presence + shared taste summary)
 *   admins/{uid}
 *   users/{uid} and EVERY subcollection          (imports, collections, activityLog, listeningEvents...)
 *
 * Deliberately kept: comments, chat messages, reports and the admin audit log.
 */
const RECENT_LOGIN_SECONDS = 5 * 60; // the client re-authenticates right before calling

async function deleteHistory(db, uid) {
  const query = db.collection('listening_history').where('userId', '==', uid).limit(500);
  for (;;) {
    const snap = await query.get();
    if (snap.empty) return;
    const batch = db.batch();
    snap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
  }
}

/** Member docs are keyed by uid (no uid field), so every room is checked. */
async function deleteRoomPresence(db, uid) {
  const rooms = await db.collection('parties').listDocuments();
  for (let i = 0; i < rooms.length; i += 400) {
    const refs = rooms.slice(i, i + 400).map((room) => room.collection('members').doc(uid));
    const found = (await db.getAll(...refs)).filter((snap) => snap.exists);
    if (found.length === 0) continue;
    const batch = db.batch();
    found.forEach((snap) => batch.delete(snap.ref));
    await batch.commit();
  }
}

export default async function handler(request, response) {
  if (request.method !== 'POST') {
    response.status(405).json({ error: 'Method not allowed' });
    return;
  }

  let user;
  try {
    user = await requireUser(request);
  } catch {
    response.status(401).json({ error: 'Please sign in again.' });
    return;
  }
  if (!user.auth_time || Date.now() / 1000 - user.auth_time > RECENT_LOGIN_SECONDS) {
    response.status(403).json({ error: 'Please confirm your password (or Google account) again.' });
    return;
  }

  try {
    const db = getFirestore(getAdminApp());
    const uid = user.sub;
    await deleteHistory(db, uid);
    await deleteRoomPresence(db, uid);
    await db.collection('admins').doc(uid).delete();
    // Last: the profile and all its subcollections.
    await db.recursiveDelete(db.collection('users').doc(uid));
    response.status(200).json({ ok: true });
  } catch (error) {
    console.error('[api/delete-account]', error);
    response.status(500).json({ error: 'The server could not erase your data.' });
  }
}
