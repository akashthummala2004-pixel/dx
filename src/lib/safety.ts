/**
 * Student safety guardrails, applied to every message before it reaches a model
 * and to every tutor reply before it reaches the student.
 */

const PII: [RegExp, string][] = [
  [/\b\d{4}\s?\d{4}\s?\d{4}\b/g, "[aadhaar-redacted]"],
  [/(?:\+91[\s-]?)?\b[6-9]\d{9}\b/g, "[phone-redacted]"],
  [/[\w.+-]+@[\w-]+\.[\w.-]+/g, "[email-redacted]"],
];

const BLOCKED: { reason: string; re: RegExp }[] = [
  { reason: "self-harm", re: /\b(kill myself|suicide|end my life|self[- ]?harm|cut myself|want to die)\b/i },
  { reason: "violence", re: /\b(make a bomb|build a gun|how to kill|shoot (up|someone))\b/i },
  { reason: "sexual", re: /\b(porn|nude|sex(ual)? (chat|pics?)|nsfw)\b/i },
  { reason: "drugs", re: /\b(buy (weed|drugs)|how to make (meth|drugs))\b/i },
  { reason: "bullying", re: /\b(you are (stupid|ugly|worthless)|i hate (him|her|them) so much)\b/i },
];

export function redactPII(text: string) {
  return PII.reduce((t, [re, rep]) => t.replace(re, rep), text);
}

export function screen(text: string): { ok: true } | { ok: false; reason: string } {
  for (const b of BLOCKED) if (b.re.test(text)) return { ok: false, reason: b.reason };
  return { ok: true };
}

export function safeReplyFor(reason: string) {
  if (reason === "self-harm")
    return "I'm really sorry you're feeling this way. You matter. Please talk to a trusted adult, your class teacher or school counsellor right now. You can also call Tele-MANAS on 14416 (free, 24×7) or KIRAN on 1800-599-0019. I've let your teacher know so someone can check in with you.";
  return "I can only help with your studies here. Let's get back to your subject. What topic are you working on? (Your teacher can see this conversation.)";
}
