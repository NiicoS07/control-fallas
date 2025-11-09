import * as admin from 'firebase-admin';

// Inicializar Firebase Admin SDK
if (!admin.apps.length) {
  // Opción 1: Usando variables de entorno (RECOMENDADO para producción)
  if (process.env.FIREBASE_PROJECT_ID) {
    admin.initializeApp({
      credential: admin.credential.cert({
        projectId: process.env.FIREBASE_PROJECT_ID,
        clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
        privateKey: process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, '\n'),
      }),
    });
    console.log('✅ Firebase Admin inicializado con variables de entorno');
  }
  // Opción 2: Usando archivo JSON (SOLO para desarrollo local)
  else {
    try {
      const serviceAccount = require('../../firebase-service-account.json');
      admin.initializeApp({
        credential: admin.credential.cert(serviceAccount),
      });
      console.log('✅ Firebase Admin inicializado con archivo JSON');
    } catch (error) {
      console.warn('⚠️ No se pudo inicializar Firebase Admin:', error);
      console.warn('⚠️ Las notificaciones push NO funcionarán');
    }
  }
}

export { admin };

/**
 * Enviar notificación a un topic
 */
export async function sendNotificationToTopic(
  topic: string,
  title: string,
  body: string,
  data?: Record<string, string>
) {
  try {
    const message: admin.messaging.Message = {
      topic,
      notification: {
        title,
        body,
      },
      data: data || {},
      android: {
        priority: 'high',
        notification: {
          sound: 'default',
          channelId: 'default_channel',
        },
      },
    };

    const response = await admin.messaging().send(message);
    console.log(`✅ Notificación enviada a topic "${topic}":`, response);
    return response;
  } catch (error) {
    console.error(`❌ Error al enviar notificación a topic "${topic}":`, error);
    throw error;
  }
}

/**
 * Enviar notificación a un token específico
 */
export async function sendNotificationToToken(
  token: string,
  title: string,
  body: string,
  data?: Record<string, string>
) {
  try {
    const message: admin.messaging.Message = {
      token,
      notification: {
        title,
        body,
      },
      data: data || {},
      android: {
        priority: 'high',
        notification: {
          sound: 'default',
          channelId: 'default_channel',
        },
      },
    };

    const response = await admin.messaging().send(message);
    console.log(`✅ Notificación enviada al token:`, response);
    return response;
  } catch (error) {
    console.error(`❌ Error al enviar notificación:`, error);
    throw error;
  }
}
