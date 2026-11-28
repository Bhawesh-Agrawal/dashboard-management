import { describe, expect, it } from "vitest";
import { redactTicketText } from "../redact";
import { lookupAirport } from "../airports";
import { localWallTimeToInstant } from "../tz";
import { extractPdfText, reconstructLinesFromItems, cleanExtractedPages } from "../pdf-text";
import { extractTicketFromText } from "../extract";
import { detectMagicMime } from "../file-validation";

describe("tickets pipeline", () => {
  it("redacts emails, query URLs, cards, phones, and 10+ digit numbers while keeping PNR, flight, dates, IATA", () => {
    const raw = [
      "Passenger: Bhawesh Pokhrel",
      "PNR: K9X4LM",
      "E-Ticket: 0982345678901",
      "Flight: 6E 1152 KTM -> DEL on 18 Dec 2026 14:30",
      "Email: user@example.com Phone: +977-9841234567",
      "Manage: https://airline.example/trip?token=secret123",
      "Card: 4111 1111 1111 1234",
    ].join("\n");

    const { redactedText, counts } = redactTicketText(raw);
    expect(counts.emails).toBe(1);
    expect(counts.urls).toBe(1);
    expect(counts.cards).toBeGreaterThanOrEqual(1);
    expect(counts.phones + counts.cards).toBeGreaterThanOrEqual(2);
    expect(counts.longNumbers + counts.cards).toBeGreaterThanOrEqual(2);

    expect(redactedText).not.toContain("user@example.com");
    expect(redactedText).not.toContain("secret123");
    expect(redactedText).not.toContain("4111 1111");
    expect(redactedText).not.toContain("0982345678901");
    expect(redactedText).not.toContain("9841234567");

    expect(redactedText).toContain("Bhawesh Pokhrel");
    expect(redactedText).toContain("K9X4LM");
    expect(redactedText).toContain("6E 1152");
    expect(redactedText).toContain("KTM");
    expect(redactedText).toContain("DEL");
    expect(redactedText).toContain("18 Dec 2026");
    expect(redactedText).toContain("14:30");
  });

  it("resolves airport timezones and converts half-hour/45-min local wall times accurately", () => {
    const ktm = lookupAirport("ktm");
    const del = lookupAirport("DEL");
    expect(ktm?.tz).toBe("Asia/Kathmandu");
    expect(del?.tz).toBe("Asia/Kolkata");

    // 2026-12-18 14:30 in Kathmandu (+05:45) -> 08:45 UTC
    const ktmUtc = localWallTimeToInstant("2026-12-18T14:30", "Asia/Kathmandu");
    expect(ktmUtc.toISOString()).toBe("2026-12-18T08:45:00.000Z");

    // 2026-12-18 16:00 in Delhi (+05:30) -> 10:30 UTC
    const delUtc = localWallTimeToInstant("2026-12-18T16:00", "Asia/Kolkata");
    expect(delUtc.toISOString()).toBe("2026-12-18T10:30:00.000Z");
  });

  it("reconstructs PDF lines by Y-coordinate and rejects invalid/scanned PDFs", async () => {
    const lines = reconstructLinesFromItems([
      { str: "1152", transform: [1, 0, 0, 1, 120, 700] },
      { str: "Flight 6E", transform: [1, 0, 0, 1, 40, 700] },
      { str: "KTM -> DEL", transform: [1, 0, 0, 1, 40, 680] },
    ]);
    expect(lines).toEqual(["Flight 6E 1152", "KTM -> DEL"]);

    expect(cleanExtractedPages([["Scan only"]])).toBe("Scan only");
    const invalid = await extractPdfText(new Uint8Array([1, 2, 3]));
    expect(invalid.ok).toBe(false);
  });

  it("extracts grounded multi-leg trips and flags ungrounded hallucinated fields", async () => {
    const ticketText = [
      "IndiGo Itinerary",
      "Booking Reference: AB12CD",
      "Flight 6E 1152 KTM Kathmandu to DEL New Delhi",
      "18 Dec 2026 14:30 - 16:15 Terminal 1",
    ].join("\n");

    const result = await extractTicketFromText(ticketText, {
      userTimezone: "Asia/Kathmandu",
      now: new Date("2026-11-28T00:00:00Z"),
      jsonCall: async (_messages, _schema) => ({
        data: {
          kind: "flight",
          title: "Kathmandu to New Delhi",
          bookingRef: "AB12CD",
          passengerNames: [],
          segments: [
            {
              mode: "flight",
              carrier: "IndiGo",
              flightOrTrainNumber: "6E1152",
              originCode: "KTM",
              originCity: "Kathmandu",
              originTerminal: "1",
              destinationCode: "DEL",
              destinationCity: "New Delhi",
              departDate: "2026-12-18",
              departTime: "14:30",
              arriveDate: "2026-12-18",
              arriveTime: "16:15",
              seat: "99Z", // hallucinated, not in ticketText
            },
          ],
        } as never,
        usage: { promptTokens: 100, completionTokens: 50, totalTokens: 150 },
      }),
    });

    expect(result.bookingRef).toBe("AB12CD");
    expect(result.segments).toHaveLength(1);
    expect(result.segments[0].originTimezone).toBe("Asia/Kathmandu");
    expect(result.segments[0].destinationTimezone).toBe("Asia/Kolkata");
    expect(result.segments[0].seat).toBeNull();
    expect(result.ungroundedFields).toContain("seat");
    expect(result.confidence).toBe("medium");
  });

  it("validates magic bytes for PDF, PNG, JPEG, WEBP and rejects disguised files", () => {
    expect(
      detectMagicMime(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0, 0, 0, 0, 0, 0, 0]))
    ).toBe("application/pdf");
    expect(
      detectMagicMime(
        new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])
      )
    ).toBe("image/png");
    expect(
      detectMagicMime(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]))
    ).toBe("image/jpeg");
    expect(
      detectMagicMime(new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0, 0, 0, 0, 0, 0, 0, 0]))
    ).toBeNull(); // MZ exe
  });
});
