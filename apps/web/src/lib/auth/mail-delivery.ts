import { AuthMailTemplate, Prisma } from '@prisma/client';
import { encryptAuthToken } from './crypto';

export async function materializeAuthMail(
  tx: Prisma.TransactionClient,
  input: {
    commandId: string;
    template: AuthMailTemplate;
    recipient: string;
    token: string;
    expiresAt: Date;
  },
) {
  const encrypted = encryptAuthToken(input.token);
  return tx.authMailDelivery.create({
    data: {
      commandId: input.commandId,
      template: input.template,
      recipient: input.recipient,
      tokenCiphertext: encrypted.ciphertext,
      keyGeneration: encrypted.keyGeneration,
      expiresAt: input.expiresAt,
    },
  });
}

