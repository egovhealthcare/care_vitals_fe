/**
 * Pure functions that turn CARE observations into the vitals shown in the panel.
 * Vitals are matched by LOINC / SNOMED code first, then by name, because forms
 * in the field do not always carry codes.
 */

export type VitalKey =
  | "bp"
  | "pulse"
  | "temp"
  | "spo2"
  | "rr"
  | "rbs"
  | "weight"
  | "height"
  | "bmi";

export interface UserRef {
  first_name?: string;
  last_name?: string;
}

export interface Coding {
  code?: string;
  display?: string;
}

export interface Observation {
  id: string;
  status?: string;
  main_code?: Coding;
  value?: { value?: string; unit?: Coding };
  component?: { code?: Coding; value?: { value?: string } }[];
  effective_datetime?: string;
  data_entered_by?: UserRef;
  created_by?: UserRef;
}

export interface QuestionnaireResponse {
  status?: string;
  created_date?: string;
  created_by?: UserRef;
  questionnaire?: { questions?: Question[] };
  responses?: { question_id?: string; values?: { value?: string }[] }[];
}

interface Question {
  id?: string;
  text?: string;
  questions?: Question[];
}

export interface Patient {
  name?: string;
  gender?: string;
  date_of_birth?: string;
  year_of_birth?: number;
}

export interface Allergy {
  code?: Coding;
  clinical_status?: string;
  verification_status?: string;
}

export interface ValueReading {
  kind: "value";
  value: number | null;
  unit: string;
  at?: string;
  by?: UserRef;
  calculated?: boolean;
}

export interface BpReading {
  kind: "bp";
  sys: number | null;
  dia: number | null;
  at?: string;
  by?: UserRef;
}

export type Reading = ValueReading | BpReading;

export interface CurrentVitals {
  bp?: BpReading;
  pulse?: ValueReading;
  temp?: ValueReading;
  spo2?: ValueReading;
  rr?: ValueReading;
  rbs?: ValueReading;
  weight?: ValueReading;
  height?: ValueReading;
  bmi?: ValueReading;
}

interface VitalDef {
  key: VitalKey;
  label: string;
  codes: string[];
  name: RegExp;
}

export const VITALS: VitalDef[] = [
  { key: "bp", label: "BP", codes: ["85354-9", "55284-4", "35094-2", "75367002", "46973005", "364090009"], name: /blood\s*pressure|^bp\b/i },
  { key: "pulse", label: "Pulse", codes: ["8867-4", "8889-8"], name: /pulse|heart\s*rate/i },
  { key: "temp", label: "Temp", codes: ["8310-5", "8331-1", "8333-7"], name: /temperature|^temp\b/i },
  { key: "spo2", label: "SpO₂", codes: ["59408-5", "2708-6", "20564-1"], name: /spo2|sp\s*o2|oxygen\s*sat/i },
  { key: "rr", label: "Resp. rate", codes: ["9279-1"], name: /resp/i },
  { key: "rbs", label: "RBS", codes: ["2339-0", "15074-8", "2345-7", "41653-7"], name: /glucose|sugar|\brbs\b|grbs/i },
  { key: "weight", label: "Weight", codes: ["29463-7", "3141-9"], name: /weight/i },
  { key: "height", label: "Height", codes: ["8302-2", "8306-3"], name: /height/i },
  { key: "bmi", label: "BMI", codes: ["39156-5"], name: /\bbmi\b|body\s*mass/i },
];

// Systolic / diastolic: LOINC (incl. sitting / standing / lying) and SNOMED codes, or the name.
const SYS = ["8480-6", "8459-0", "8460-8", "8461-6", "271649006", "72313002", "163030003"];
const DIA = ["8462-4", "8453-3", "8454-1", "8455-8", "271650006", "1091811000000102", "163031004"];
const SYS_NAME = /systolic|\bsbp\b|\bsys\b|upper (bp|reading)/i;
const DIA_NAME = /diastolic|\bdbp\b|\bdia\b|lower (bp|reading)/i;

/** Every vital code, for the `codes` filter of the observation list API. */
export const VITAL_CODES = [...new Set(VITALS.flatMap((v) => v.codes).concat(SYS, DIA))].join(",");

const SHORT_UNITS: [RegExp, string][] = [
  [/beats?\s*\/\s*min|\/min$|per\s*min/i, "/min"],
  [/breaths?\s*\/\s*min/i, "/min"],
  [/fahrenheit|\[degF\]|degF/i, "°F"],
  [/celsius|\bCel\b|\[degC\]/i, "°C"],
  [/^percent$|^%$/i, "%"],
  [/mm\s*\[?hg\]?|millimet.*mercury/i, "mmHg"],
  [/milligram.*decilit|mg\/dl/i, "mg/dL"],
  [/millimol.*lit|mmol\/l/i, "mmol/L"],
  [/^kilogram|^kg$/i, "kg"],
  [/^gram|^g$/i, "g"],
  [/centimet|^cm$/i, "cm"],
  [/kg\/m2|kg\/m\^2/i, "kg/m²"],
];

export const toNumber = (v: unknown): number | null => {
  const n = parseFloat(String(v ?? "").replace(",", "."));
  return Number.isFinite(n) ? n : null;
};

export const isValidDate = (iso?: string): iso is string =>
  !!iso && !Number.isNaN(new Date(iso).getTime());

const timeOf = (iso?: string) => (isValidDate(iso) ? new Date(iso).getTime() : 0);

function shortUnit(unit?: Coding): string {
  const raw = (unit?.code || unit?.display || "").trim();
  const display = (unit?.display || "").trim();
  for (const [re, short] of SHORT_UNITS) if (re.test(raw) || re.test(display)) return short;
  return raw.length > 8 ? "" : raw;
}

type Kind = VitalKey | "sys" | "dia";

export function kindOf(obs: Observation): Kind | null {
  const code = obs.main_code?.code || "";
  const name = obs.main_code?.display || "";
  if (SYS.includes(code) || SYS_NAME.test(name)) return "sys";
  if (DIA.includes(code) || DIA_NAME.test(name)) return "dia";
  for (const v of VITALS) if (v.codes.includes(code)) return v.key;
  for (const v of VITALS) if (v.name.test(name)) return v.key;
  return null;
}

/**
 * BP typed into a form whose "Systolic BP" / "Diastolic BP" questions carry no
 * code is saved only in the form response, not as an observation.
 */
export function bpFromForms(responses: QuestionnaireResponse[]): BpReading[] {
  const out: BpReading[] = [];
  for (const r of responses) {
    if (r.status === "entered_in_error") continue;
    const text: Record<string, string> = {};
    const walk = (qs?: Question[]) => {
      for (const q of qs ?? []) {
        if (q.id) text[q.id] = q.text || "";
        walk(q.questions);
      }
    };
    walk(r.questionnaire?.questions);
    let sys: number | null = null;
    let dia: number | null = null;
    for (const a of r.responses ?? []) {
      const t = text[a.question_id ?? ""] || "";
      const v = toNumber(a.values?.[0]?.value);
      if (v == null) continue;
      if (sys == null && SYS_NAME.test(t)) sys = v;
      else if (dia == null && DIA_NAME.test(t)) dia = v;
    }
    if (sys != null && dia != null && sys >= 40 && sys <= 300 && dia >= 20 && dia <= 200)
      out.push({ kind: "bp", sys, dia, at: r.created_date, by: r.created_by });
  }
  return out;
}

/**
 * Latest value of each vital. BP can be stored as one observation with
 * components or "120/80" text, as separate systolic and diastolic observations,
 * or as two plain numbers coded as BP at the same time (higher = systolic).
 * The most recent reading wins.
 */
export function latestVitals(observations: Observation[], extraBp: BpReading[] = []): CurrentVitals {
  const list = [...observations].sort((a, b) => timeOf(b.effective_datetime) - timeOf(a.effective_datetime));
  const out: CurrentVitals = {};
  const bps: BpReading[] = [...extraBp];
  const sysList: ValueReading[] = [];
  const diaList: ValueReading[] = [];
  const bpNumbers: ValueReading[] = [];

  for (const o of list) {
    if (o.status === "entered_in_error") continue;
    const kind = kindOf(o);
    if (!kind) continue;
    const by = o.data_entered_by || o.created_by;
    const at = o.effective_datetime;
    const raw = o.value?.value;
    if (kind === "bp") {
      const comps = o.component ?? [];
      const s = comps.find((c) => SYS.includes(c.code?.code || "") || SYS_NAME.test(c.code?.display || ""));
      const d = comps.find((c) => DIA.includes(c.code?.code || "") || DIA_NAME.test(c.code?.display || ""));
      if (s && d) {
        bps.push({ kind: "bp", sys: toNumber(s.value?.value), dia: toNumber(d.value?.value), at, by });
      } else if (raw && /^\s*\d{2,3}\s*\/\s*\d{2,3}\s*$/.test(raw)) {
        const [x, y] = raw.split("/").map(toNumber);
        bps.push({ kind: "bp", sys: x, dia: y, at, by });
      } else if (toNumber(raw) != null) {
        bpNumbers.push({ kind: "value", value: toNumber(raw), unit: "", at, by });
      }
      continue;
    }
    const reading: ValueReading = { kind: "value", value: toNumber(raw), unit: shortUnit(o.value?.unit), at, by };
    if (kind === "sys") sysList.push(reading);
    else if (kind === "dia") diaList.push(reading);
    else if (!out[kind]) (out as Record<string, ValueReading>)[kind] = reading;
  }

  // Separate systolic + diastolic: pair each systolic with the closest diastolic within 30 minutes.
  for (const s of sysList) {
    const d = [...diaList].sort(
      (a, b) => Math.abs(timeOf(a.at) - timeOf(s.at)) - Math.abs(timeOf(b.at) - timeOf(s.at)),
    )[0];
    if (d && Math.abs(timeOf(d.at) - timeOf(s.at)) <= 30 * 60 * 1000)
      bps.push({ kind: "bp", sys: s.value, dia: d.value, at: timeOf(s.at) >= timeOf(d.at) ? s.at : d.at, by: s.by || d.by });
  }

  // Two plain numbers coded as BP within a minute of each other.
  const used = new Set<ValueReading>();
  for (const a of bpNumbers) {
    if (used.has(a)) continue;
    const pair = bpNumbers.filter((b) => b !== a && !used.has(b) && Math.abs(timeOf(b.at) - timeOf(a.at)) <= 60 * 1000);
    if (pair.length === 1 && a.value != null && pair[0].value != null) {
      const b = pair[0];
      used.add(a).add(b);
      bps.push({ kind: "bp", sys: Math.max(a.value!, b.value!), dia: Math.min(a.value!, b.value!), at: a.at, by: a.by || b.by });
    }
  }

  if (bps.length) out.bp = bps.sort((a, b) => timeOf(b.at) - timeOf(a.at))[0];

  if (!out.bmi && out.weight?.value && out.height?.value) {
    const h = out.height.value;
    const metres = out.height.unit.includes("cm") || h > 3 ? h / 100 : h;
    const bmi = metres > 0.3 ? Math.round((out.weight.value / (metres * metres)) * 10) / 10 : 0;
    // Only when weight and height look like the same person (not a newborn's weight with the mother's height).
    if (bmi >= 10 && bmi <= 70) out.bmi = { kind: "value", value: bmi, unit: "", calculated: true };
  }
  return out;
}

/** The newest time among the readings, used for the panel's "recorded at" line. */
export function newestReading(cur: CurrentVitals): Reading | undefined {
  return Object.values(cur)
    .filter((r): r is Reading => !!r && isValidDate(r.at))
    .sort((a, b) => timeOf(b.at) - timeOf(a.at))[0];
}

/**
 * Vitals from the most recent earlier day that are not part of this encounter.
 * The observation list API does not return the encounter, so "previous visit"
 * means the latest day with vitals outside the current encounter's observations.
 */
export function previousVisit(all: Observation[], currentIds: Set<string>): { date: string; vitals: CurrentVitals } | null {
  const older = [...all]
    .filter((o) => !currentIds.has(o.id) && kindOf(o))
    .sort((a, b) => timeOf(b.effective_datetime) - timeOf(a.effective_datetime));
  const first = older[0];
  if (!first?.effective_datetime) return null;
  const day = first.effective_datetime.slice(0, 10);
  return { date: first.effective_datetime, vitals: latestVitals(older.filter((o) => o.effective_datetime?.slice(0, 10) === day)) };
}

/** Age in completed months from date_of_birth, else year_of_birth. */
export function ageInMonths(p?: Patient | null): number | null {
  const now = new Date();
  if (p?.date_of_birth) {
    const d = new Date(p.date_of_birth);
    if (!Number.isNaN(d.getTime()))
      return Math.max(0, (now.getFullYear() - d.getFullYear()) * 12 + now.getMonth() - d.getMonth() - (now.getDate() < d.getDate() ? 1 : 0));
  }
  if (p && Number.isInteger(p.year_of_birth)) return Math.max(0, (now.getFullYear() - p.year_of_birth!) * 12);
  return null;
}

export const ageLabel = (months: number | null) =>
  months == null ? "" : months < 24 ? `${months} mo` : `${Math.floor(months / 12)} y`;

export function activeAllergies(list: Allergy[]): Allergy[] {
  return list.filter(
    (a) =>
      !["inactive", "resolved"].includes(a.clinical_status || "") &&
      !["entered_in_error", "refuted"].includes(a.verification_status || ""),
  );
}

export function mergeById(...lists: (Observation[] | undefined)[]): Observation[] {
  const seen = new Set<string>();
  const out: Observation[] = [];
  for (const list of lists) for (const o of list ?? []) if (o && !seen.has(o.id)) {
    seen.add(o.id);
    out.push(o);
  }
  return out;
}
