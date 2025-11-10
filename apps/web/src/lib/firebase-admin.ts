import * as admin from 'firebase-admin';

// Inicializar Firebase Admin SDK
if (!admin.apps.length) {
  // Opción 1: Usando FIREBASE_SERVICE_ACCOUNT_KEY (JSON completo - RECOMENDADO para Vercel)
  if (process.env.FIREBASE_SERVICE_ACCOUNT_KEY) {
    try {
      const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_KEY);
      admin.initializeApp({
        credential: admin.credential.cert(serviceAccount),
      });
      console.log('✅ Firebase Admin inicializado con FIREBASE_SERVICE_ACCOUNT_KEY');
      console.log('📧 Service Account Email:', serviceAccount.client_email);
    } catch (error) {
      console.error('❌ Error al parsear FIREBASE_SERVICE_ACCOUNT_KEY:', error);
      console.warn('⚠️ Las notificaciones push NO funcionarán');
    }
  }
  // Opción 2: Usando variables individuales (fallback)
  else if (process.env.FIREBASE_PROJECT_ID) {
    admin.initializeApp({
      credential: admin.credential.cert({
        projectId: process.env.FIREBASE_PROJECT_ID,
        clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
        privateKey: process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, '\n'),
      }),
    });
    console.log('✅ Firebase Admin inicializado con variables de entorno individuales');
  }
  // Opción 3: Usando archivo JSON (SOLO para desarrollo local)
  else {
    try {
      const serviceAccount = require('../../firebase-service-account.json');
      admin.initializeApp({
        credential: admin.credential.cert(serviceAccount),
      });
      console.log('✅ Firebase Admin inicializado con archivo JSON local');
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
