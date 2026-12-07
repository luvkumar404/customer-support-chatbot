import nodemailer from "nodemailer";
import type SMTPTransport from "nodemailer/lib/smtp-transport";
import { getAuthEnv } from "@/lib/env";

export async function deliverInvitation(email: string, acceptUrl: string) {
  const env = getAuthEnv();
  if (!env.SMTP_URL) return "link" as const;
  const options: SMTPTransport.Options = {
    url: env.SMTP_URL,
    connectionTimeout: 5000,
    socketTimeout: 10000,
  };
  const transport = nodemailer.createTransport(options);
  await transport.sendMail({
    from: env.EMAIL_FROM!,
    to: email,
    subject: "You're invited to join a Relay support team",
    text: `You have been invited to join a customer support team on Relay.\n\nAccept your invitation: ${acceptUrl}\n\nThis invitation expires in seven days and can only be used by this email address. If you did not expect it, you can ignore this message.`,
  });
  return "email" as const;
}
