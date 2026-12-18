import "server-only";

/** Transactional email via Resend. Returns false when email isn't configured or the send fails. */
export async function sendEmail(to: string, subject: string, text: string): Promise<boolean> {
  if (!to) return false;
  if (!process.env.RESEND_API_KEY) {
    // Development convenience: show the mail (e.g. reset links) in the server log instead of dropping it.
    if (process.env.NODE_ENV !== "production") console.info(`[mail → ${to}] ${subject}\n${text}`);
    return false;
  }
  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${process.env.RESEND_API_KEY}`, "content-type": "application/json" },
      body: JSON.stringify({ from: process.env.RESEND_FROM ?? "Mind Masters <noreply@mindmastersai.services>", to: [to], subject, text }),
    });
    return r.ok;
  } catch {
    return false;
  }
}

export const emailConfigured = () => !!process.env.RESEND_API_KEY;
