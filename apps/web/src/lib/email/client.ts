import nodemailer from 'nodemailer';

if (!process.env.GMAIL_USER) {
  throw new Error('GMAIL_USER no está configurada en las variables de entorno');
}

if (!process.env.GMAIL_APP_PASSWORD) {
  throw new Error('GMAIL_APP_PASSWORD no está configurada en las variables de entorno');
}

export const transporter = nodemailer.createTransport({
  service: 'gmail',
  auth: {
    user: process.env.GMAIL_USER,
    pass: process.env.GMAIL_APP_PASSWORD,
  },
});

export const EMAIL_FROM = `"Control de Fallas - Inacap" <${process.env.GMAIL_USER}>`;
