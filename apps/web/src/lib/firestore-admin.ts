/**
 * Helper para sincronizar cambios a Firestore desde el SERVIDOR
 * Usa Firebase Admin SDK (sin restricciones de seguridad)
 * Solo funciona en API routes (server-side)
 */

import { initializeApp, getApps, cert, type App } from "firebase-admin/app";
import { getFirestore, type Firestore } from "firebase-admin/firestore";

let adminApp: App | null = null;
let firestoreAdmin: Firestore | null = null;

/**
 * Inicializa Firebase Admin SDK
 * Requiere FIREBASE_SERVICE_ACCOUNT_KEY en Vercel
 */
function getFirestoreAdmin(): Firestore | null {
  // Solo sincronizar si el provider es firebase
  if (process.env.NEXT_PUBLIC_REALTIME_PROVIDER !== "firebase") {
    return null;
  }

  if (firestoreAdmin) {
    return firestoreAdmin;
  }

  try {
    const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
    const serviceAccountKey = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;

    if (!projectId) {
      console.error("❌ NEXT_PUBLIC_FIREBASE_PROJECT_ID no configurado");
      return null;
    }

    // Inicializar admin app si no existe
    if (getApps().length === 0) {
      // Si tenemos service account key, usarla
      if (serviceAccountKey) {
        try {
          const serviceAccount = JSON.parse(serviceAccountKey);

          // Vercel puede eliminar los saltos de línea (\n) de la private_key
          // Necesitamos restaurarlos para que funcione correctamente
          if (serviceAccount.private_key) {
            serviceAccount.private_key = serviceAccount.private_key.replace(/\\n/g, '\n');
          }

          adminApp = initializeApp({
            credential: cert(serviceAccount),
          });
          console.log("✅ Firebase Admin SDK inicializado con Service Account");
          console.log("📧 Service Account Email:", serviceAccount.client_email);
          console.log("🆔 Project ID:", serviceAccount.project_id);
        } catch (parseError) {
          console.error("❌ Error al parsear FIREBASE_SERVICE_ACCOUNT_KEY:", parseError);
          return null;
        }
      } else {
        // Sin service account, intentar con solo projectId (solo funciona en local con gcloud)
        adminApp = initializeApp({
          projectId,
        });
        console.log("✅ Firebase Admin SDK inicializado sin credenciales (solo local)");
      }
    } else {
      adminApp = getApps()[0];
    }

    firestoreAdmin = getFirestore(adminApp);
    return firestoreAdmin;
  } catch (error) {
    console.error("❌ Error al inicializar Firebase Admin:", error);
    return null;
  }
}

/**
 * Sincroniza un equipo a Firestore desde el servidor
 * Solo sincroniza: id, estadoOperativo, estadoTecnico, laboratorioId, aulaId
 */
export async function syncEquipoToFirestore(equipo: {
  id: number;
  estadoOperativo: string;
  estadoTecnico: string;
  laboratorioId: number | null;
  aulaId: number | null;
}): Promise<void> {
  const db = getFirestoreAdmin();
  if (!db) {
    // Si no está habilitado o falló la inicialización, no hacer nada
    return;
  }

  try {
    const equipoRef = db.collection("equipos").doc(String(equipo.id));

    await equipoRef.set(
      {
        id: equipo.id,
        estadoOperativo: equipo.estadoOperativo,
        estadoTecnico: equipo.estadoTecnico,
        laboratorioId: equipo.laboratorioId,
        aulaId: equipo.aulaId,
        updatedAt: Date.now(),
      },
      { merge: true }
    );

    console.log("🔥 Equipo sincronizado a Firestore:", equipo.id);
  } catch (error) {
    console.error("❌ Error al sincronizar a Firestore:", error);
    // No lanzar error para que la operación principal no falle
  }
}

/**
 * Elimina un equipo de Firestore
 */
export async function deleteEquipoFromFirestore(equipoId: number): Promise<void> {
  const db = getFirestoreAdmin();
  if (!db) {
    return;
  }

  try {
    const equipoRef = db.collection("equipos").doc(String(equipoId));
    await equipoRef.delete();
    console.log("🔥 Equipo eliminado de Firestore:", equipoId);
  } catch (error) {
    console.error("❌ Error al eliminar de Firestore:", error);
  }
}
