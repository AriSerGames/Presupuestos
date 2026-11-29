/* Conexión con Firebase (login + base de datos Firestore).
 * La usa app.js solo cuando la página indica data-nube="nube.json".
 *
 * Estructura en Firestore:
 *   negocios/{id} = {
 *     datos:     { nombre, logo, colores, contacto, ... }   (como negocio.json)
 *     versiones: { base: { nombre, orden, catalogo }, kit-x: {...} }
 *     siguienteNumero: 1,
 *     miembros:  [uid del dueño, ...],
 *     duenoEmail, creado, actualizado
 *   }
 */
const VERSION = '10.12.2';
const CDN = `https://www.gstatic.com/firebasejs/${VERSION}/`;

const [{ initializeApp, deleteApp }, A, F] = await Promise.all([
  import(CDN + 'firebase-app.js'),
  import(CDN + 'firebase-auth.js'),
  import(CDN + 'firebase-firestore.js')
]);

const MENSAJES = {
  'auth/invalid-credential': 'Correo o contraseña incorrectos.',
  'auth/invalid-login-credentials': 'Correo o contraseña incorrectos.',
  'auth/wrong-password': 'Correo o contraseña incorrectos.',
  'auth/user-not-found': 'Correo o contraseña incorrectos.',
  'auth/invalid-email': 'El correo no es válido.',
  'auth/missing-password': 'Escribe la contraseña.',
  'auth/weak-password': 'La contraseña debe tener al menos 6 caracteres.',
  'auth/email-already-in-use': 'Ese correo ya tiene una cuenta. Usa otro correo para este negocio.',
  'auth/too-many-requests': 'Demasiados intentos. Espera unos minutos e intenta de nuevo.',
  'auth/network-request-failed': 'Sin conexión a internet.',
  'auth/user-disabled': 'Esta cuenta está desactivada.',
  'permission-denied': 'No tienes permiso para ver o cambiar esto.',
  'unavailable': 'Sin conexión. Los cambios se guardarán cuando vuelva internet.'
};

export function mensajeError(e) {
  return (e && MENSAJES[e.code]) || (e && e.message) || 'Ocurrió un error.';
}

function slug(texto) {
  return String(texto).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30) || 'negocio';
}

export function conectar(cfg) {
  const app = initializeApp(cfg.firebase);
  const auth = A.getAuth(app);
  auth.languageCode = 'es';
  let db;
  try {
    // Caché local: la app funciona sin internet y sincroniza al volver la conexión.
    db = F.initializeFirestore(app, {
      localCache: F.persistentLocalCache({ tabManager: F.persistentMultipleTabManager() })
    });
  } catch (_) {
    db = F.getFirestore(app);
  }
  if (cfg.emulador) {
    A.connectAuthEmulator(auth, 'http://' + cfg.emulador.auth, { disableWarnings: true });
    const [host, port] = cfg.emulador.firestore.split(':');
    F.connectFirestoreEmulator(db, host, Number(port));
  }

  const refNegocio = (id) => F.doc(db, 'negocios', id);
  const ahora = () => F.serverTimestamp();

  return {
    alCambiarSesion: (cb) => A.onAuthStateChanged(auth, cb),
    entrar: (email, clave) => A.signInWithEmailAndPassword(auth, email, clave),
    salir: () => A.signOut(auth),
    recuperarClave: (email) => A.sendPasswordResetEmail(auth, email),

    async listarNegocios(uid, esAdmin) {
      const col = F.collection(db, 'negocios');
      const q = esAdmin ? col : F.query(col, F.where('miembros', 'array-contains', uid));
      const snap = await F.getDocs(q);
      return snap.docs
        .map((d) => ({
          id: d.id,
          nombre: (d.data().datos || {}).nombre || d.id,
          duenoEmail: d.data().duenoEmail || '',
          pausado: d.data().pausado === true
        }))
        .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
    },

    /** Escucha el negocio en tiempo real (también los cambios hechos sin conexión). */
    escucharNegocio(id, alCambiar, alFallar) {
      return F.onSnapshot(refNegocio(id), (snap) => {
        if (!snap.exists()) { alFallar(new Error('Este negocio ya no existe.')); return; }
        alCambiar(snap.data(), { pendiente: snap.metadata.hasPendingWrites });
      }, alFallar);
    },

    // Las escrituras se aplican al instante en la app y se suben cuando hay conexión.
    guardarDatos: (id, datos) =>
      F.updateDoc(refNegocio(id), 'datos', datos, 'actualizado', ahora()),
    guardarVersion: (id, versionId, valor) =>
      F.updateDoc(refNegocio(id), new F.FieldPath('versiones', versionId), valor, 'actualizado', ahora()),
    guardarSiguienteNumero: (id, n) =>
      F.updateDoc(refNegocio(id), 'siguienteNumero', n),

    /** Solo administradores: pausar/reactivar y eliminar. */
    pausarNegocio: (id, pausar) =>
      F.updateDoc(refNegocio(id), 'pausado', !!pausar, 'actualizado', ahora()),
    eliminarNegocio: (id) => F.deleteDoc(refNegocio(id)),

    /** Solo administradores: crea la cuenta del dueño y su negocio. */
    async crearNegocio({ nombre, email, clave, datos, catalogo }) {
      // Se usa una segunda instancia para crear la cuenta sin cerrar la sesión del administrador.
      const sec = initializeApp(cfg.firebase, 'alta-' + Date.now());
      let uid;
      try {
        const secAuth = A.initializeAuth(sec, { persistence: A.inMemoryPersistence });
        if (cfg.emulador) A.connectAuthEmulator(secAuth, 'http://' + cfg.emulador.auth, { disableWarnings: true });
        const cred = await A.createUserWithEmailAndPassword(secAuth, email, clave);
        uid = cred.user.uid;
        await A.signOut(secAuth);
      } finally {
        await deleteApp(sec);
      }
      const id = slug(nombre) + '-' + Math.random().toString(36).slice(2, 6);
      await F.setDoc(refNegocio(id), {
        datos: { ...datos, nombre },
        versiones: { base: { nombre: 'Catálogo base', orden: 0, catalogo } },
        siguienteNumero: 1,
        miembros: [uid],
        duenoEmail: email,
        creado: ahora(),
        actualizado: ahora()
      });
      return id;
    }
  };
}
