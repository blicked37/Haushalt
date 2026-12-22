// Speicher-Schicht: Firebase (anonyme Anmeldung + Cloud Firestore, offline zuerst)
import { initializeApp } from './vendor/firebase/firebase-app.js';
import { getAuth, signInAnonymously, onAuthStateChanged } from './vendor/firebase/firebase-auth.js';
import {
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager,
  doc, setDoc, updateDoc, deleteDoc, arrayUnion, serverTimestamp, collection, onSnapshot, writeBatch
} from './vendor/firebase/firebase-firestore.js';

const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(Object.assign(new Error('timeout'), { code: 'timeout' })), ms))]);

export async function create(config) {
  const app = initializeApp(config);
  const auth = getAuth(app);
  const db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });

  // Auf gespeicherte Anmeldung warten; nur wenn keine da ist, neu (anonym) anmelden
  const uid = await new Promise((resolve, reject) => {
    const off = onAuthStateChanged(auth, async user => {
      if (user) { off(); resolve(user.uid); return; }
      try { const c = await withTimeout(signInAnonymously(auth), 20000); off(); resolve(c.user.uid); }
      catch (e) { off(); reject(Object.assign(new Error('auth'), { code: navigator.onLine ? 'auth' : 'offline' })); }
    });
  });

  const hRef = code => doc(db, 'haushalte', code);

  return {
    kind: 'firebase',
    uid,
    async create(code) {
      await withTimeout(setDoc(hRef(code), { mitglieder: [uid], angelegt: serverTimestamp() }), 20000);
    },
    async join(code) {
      try { await withTimeout(updateDoc(hRef(code), { mitglieder: arrayUnion(uid) }), 20000); }
      catch (e) {
        if (e.code === 'not-found' || e.code === 'permission-denied') throw Object.assign(new Error('not-found'), { code: 'not-found' });
        throw e;
      }
    },
    listen(code, onData, onStatus, onError) {
      const st = { einkauf: null, vorrat: null, artikel: null, meta: {} };
      const offs = ['einkauf', 'vorrat', 'artikel'].map(col => onSnapshot(collection(db, 'haushalte', code, col), { includeMetadataChanges: true }, snap => {
        const m = new Map(); snap.forEach(d => m.set(d.id, d.data({ serverTimestamps: 'estimate' })));
        st[col] = m; st.meta[col] = snap.metadata;
        if (st.einkauf && st.vorrat && st.artikel) onData({ einkauf: st.einkauf, vorrat: st.vorrat, artikel: st.artikel });
        const metas = Object.values(st.meta);
        onStatus({ pending: metas.some(x => x.hasPendingWrites), cache: metas.some(x => x.fromCache) });
      }, err => onError(err)));
      return () => offs.forEach(f => f());
    },
    // ops: [{t:'set', col, id, data, merge}] | [{t:'del', col, id}] – Promise wird erst bei Netz fertig, nicht abwarten
    commit(code, ops) {
      const jobs = [];
      for (let i = 0; i < ops.length; i += 450) {
        const b = writeBatch(db);
        for (const o of ops.slice(i, i + 450)) {
          const r = doc(db, 'haushalte', code, o.col, o.id);
          if (o.t === 'del') b.delete(r);
          else b.set(r, { ...o.data, geaendert: serverTimestamp() }, { merge: !!o.merge });
        }
        jobs.push(b.commit());
      }
      return Promise.all(jobs);
    }
  };
}
