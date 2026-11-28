export interface RedactionResult {
  redactedText: string;
  counts: {
    emails: number;
    urls: number;
    cards: number;
    phones: number;
    longNumbers: number;
  };
}

/**
 * Redact sensitive PII before sending ticket text to an external AI model:
 * - Emails -> [EMAILn]
 * - URLs with query/token params -> [URLn]
 * - Payment card patterns (13-19 digits with spaces/dashes) -> [CARDn]
 * - Phone numbers -> [PHONEn]
 * - Digit runs of 10+ characters (e.g. e-ticket numbers) -> [NUMn]
 *
 * Preserves 6-char booking refs (PNRs), flight numbers, dates (incl. 8-digit DDMMYYYY),
 * times, IATA airport codes, and passenger names.
 */
export function redactTicketText(input: string): RedactionResult {
  let out = input;
  let emailIdx = 0;
  let urlIdx = 0;
  let cardIdx = 0;
  let phoneIdx = 0;
  let numIdx = 0;

  // 1. URLs with query strings or long token paths
  out = out.replace(/https?:\/\/[^\s<>"']+/gi, (match) => {
    if (match.includes("?") || match.includes("token") || match.length > 40) {
      urlIdx++;
      return `[URL${urlIdx}]`;
    }
    return match;
  });

  // 2. Emails
  out = out.replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, () => {
    emailIdx++;
    return `[EMAIL${emailIdx}]`;
  });

  // 3. Payment card numbers (13-19 digits, optionally grouped with spaces or dashes)
  out = out.replace(/\b(?:\d[ -]*?){13,19}\b/g, (match) => {
    const digitsOnly = match.replace(/\D/g, "");
    if (digitsOnly.length >= 13 && digitsOnly.length <= 19) {
      cardIdx++;
      return `[CARD${cardIdx}]`;
    }
    return match;
  });

  // 4. Phone numbers (+CC ..., or 10-12 digit phone patterns preceded by phone/mob/tel or +)
  out = out.replace(
    /(?:(?:\+\d{1,3}[\s.-]?)?\(?\d{3,5}\)?[\s.-]\d{3,4}[\s.-]\d{3,4}|\+\d{1,3}[\s.-]?\d{8,12})/g,
    (match) => {
      const digits = match.replace(/\D/g, "");
      if (digits.length >= 10 && digits.length <= 15) {
        phoneIdx++;
        return `[PHONE${phoneIdx}]`;
      }
      return match;
    }
  );

  // 5. Any remaining digit run of 10 or more characters (e.g. 13-digit e-ticket numbers)
  out = out.replace(/\b\d{10,}\b/g, () => {
    numIdx++;
    return `[NUM${numIdx}]`;
  });

  return {
    redactedText: out,
    counts: {
      emails: emailIdx,
      urls: urlIdx,
      cards: cardIdx,
      phones: phoneIdx,
      longNumbers: numIdx,
    },
  };
}
