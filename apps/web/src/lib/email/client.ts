import nodemailer from 'nodemailer';

// En tests (NODE_ENV=test) nunca se toca la red real ni se requieren
// credenciales de Gmail: jsonTransport solo serializa el mensaje a JSON.
const isTest = process.env.NODE_ENV === 'test';

if (!isTest) {
  if (!process.env.GMAIL_USER) {
    throw new Error('GMAIL_USER no está configurada en las variables de entorno');
  }
  if (!process.env.GMAIL_APP_PASSWORD) {
    throw new Error('GMAIL_APP_PASSWORD no está configurada en las variables de entorno');
  }
}

export const transporter = isTest
  ? nodemailer.createTransport({ jsonTransport: true })
  : nodemailer.createTransport({
    service: 'gmail',
    auth: {
      user: process.env.GMAIL_USER,
      pass: process.env.GMAIL_APP_PASSWORD,
    },
  });

export const EMAIL_FROM = isTest
  ? '"Control de Fallas" <test@control-fallas.test>'
  : `"Control de Fallas" <${process.env.GMAIL_USER}>`;
