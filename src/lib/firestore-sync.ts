/**
 * Helper para sincronizar cambios a Firestore
 * Solo se usa cuando NEXT_PUBLIC_REALTIME_PROVIDER=firebase
 */

import { getFirestore, doc, setDoc, deleteDoc } from "firebase/firestore";
import { initializeApp, getApps } from "firebase/app";

let firestoreInstance: ReturnType<typeof getFirestore> | null = null;

function getFirestoreInstance() {
  if (firestoreInstance) return firestoreInstance;

  const config = {
    apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
    authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
    projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
    storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
    messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
    appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
  };

  if (!config.projectId || !config.apiKey) {
    throw new Error("Firebase config incompleta");
  }

  let app;
  if (getApps().length === 0) {
    app = initializeApp(config);
  } else {
    app = getApps()[0];
  }

  firestoreInstance = getFirestore(app);
  return firestoreInstance;
}

/**
 * Sincroniza un equipo a Firestore
 * Solo sincroniza: id, estado, laboratorioId, aulaId
 */
export async function syncEquipoToFirestore(equipo: {
  id: number;
  estado: string;
  laboratorioId: number | null;
  aulaId: number | null;
}): Promise<void> {
  // Solo sincronizar si el provider es firebase
  if (process.env.NEXT_PUBLIC_REALTIME_PROVIDER !== "firebase") {
    console.log("🔕 Firestore sync deshabilitado (usando broadcast)");
    return;
  }

  try {
    const db = getFirestoreInstance();
    const equipoRef = doc(db, "equipos", String(equipo.id));

    await setDoc(
      equipoRef,
      {
        id: equipo.id,
        estado: equipo.estado,
        laboratorioId: equipo.laboratorioId,
        aulaId: equipo.aulaId,
        updatedAt: Date.now(),
      },
      { merge: true }
    );

    console.log("🔥 Equipo sincronizado a Firestore:", equipo.id);
  } catch (error) {
    console.error("❌ Error al sincronizar a Firestore:", error);
    // No lanzamos error para que la operación principal no falle
  }
}

/**
 * Elimina un equipo de Firestore
 */
export async function deleteEquipoFromFirestore(equipoId: number): Promise<void> {
  if (process.env.NEXT_PUBLIC_REALTIME_PROVIDER !== "firebase") {
    return;
  }

  try {
    const db = getFirestoreInstance();
    const equipoRef = doc(db, "equipos", String(equipoId));
    await deleteDoc(equipoRef);
    console.log("🔥 Equipo eliminado de Firestore:", equipoId);
  } catch (error) {
    console.error("❌ Error al eliminar de Firestore:", error);
  }
}
