/**
 * Vital-sign screening thresholds (age-aware).
 *
 * Sources: NP-NCD Operational Guidelines 2023; ICMR Standard Treatment Workflows
 * (Hypertension, Cardiology, Pulmonology, Neurology); ICMR Antimicrobial
 * Treatment Guidelines 2019 (fever red flags); MoHFW Respiratory STG and IMNCI
 * (child fast breathing, young-infant temperature). Child pulse and 5–17 year
 * breathing-rate flags are off: no Indian source for normal ranges was found.
 * These are screening flags only; the doctor decides.
 */
import type { Reading, VitalKey } from "@/lib/vitals";

export type Flag = "hi" | "lo" | "";

const ADULT_MONTHS = 216;

/** IMNCI fast breathing (breaths/min) by age in months; null = no sourced threshold. */
export function fastBreathing(ageMonths: number | null): number | null {
  if (ageMonths == null) return null;
  if (ageMonths < 2) return 60;
  if (ageMonths < 12) return 50;
  if (ageMonths < 60) return 40;
  return null;
}

/** Unknown age is treated as adult. */
export const isAdult = (ageMonths: number | null) =>
  ageMonths == null || ageMonths >= ADULT_MONTHS;

const toFahrenheit = (v: number) => (v < 45 ? (v * 9) / 5 + 32 : v);

export function flagFor(
  key: VitalKey,
  reading: Reading | undefined,
  ageMonths: number | null,
): Flag {
  if (!reading) return "";
  if (reading.kind === "bp") {
    if (!isAdult(ageMonths) || reading.sys == null || reading.dia == null) return "";
    if (reading.sys >= 140 || reading.dia >= 90) return "hi"; // NP-NCD / ICMR STW HTN
    if (reading.sys < 90) return "lo"; // ICMR red flag
    return "";
  }
  const v = reading.value;
  if (v == null) return "";
  switch (key) {
    case "pulse":
      return isAdult(ageMonths) ? (v > 100 ? "hi" : v < 60 ? "lo" : "") : "";
    case "temp": {
      const f = toFahrenheit(v);
      const low = ageMonths != null && ageMonths < 2 ? 95.9 : 95;
      return f >= 99.5 ? "hi" : f < low ? "lo" : "";
    }
    case "spo2":
      return v < 94 ? "lo" : "";
    case "rr": {
      if (isAdult(ageMonths)) return v > 24 ? "hi" : v < 12 ? "lo" : "";
      const fast = fastBreathing(ageMonths);
      return fast && v >= fast ? "hi" : "";
    }
    case "rbs":
      return v >= 140 ? "hi" : v < 70 ? "lo" : ""; // NP-NCD: >= 140 suspected diabetes
    default:
      return "";
  }
}
