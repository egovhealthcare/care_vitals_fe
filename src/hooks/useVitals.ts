import { useCallback, useEffect, useRef, useState } from "react";

import { ApiError, get, getPage } from "@/lib/api";
import {
  type Allergy,
  type CurrentVitals,
  type Observation,
  type Patient,
  type QuestionnaireResponse,
  VITAL_CODES,
  activeAllergies,
  bpFromForms,
  isValidDate,
  latestVitals,
  mergeById,
  previousVisit,
} from "@/lib/vitals";

export interface VitalsData {
  patient: Patient | null;
  current: CurrentVitals;
  allergies: Allergy[];
  previous: { date: string; vitals: CurrentVitals } | null;
  updatedAt: Date;
}

export type VitalsError = "session" | "forbidden" | "failed";

const PAGE = 200;
const MAX_DEPTH = 1200;
const HOUR = 60 * 60 * 1000;

const ms = (iso?: string) => (isValidDate(iso) ? new Date(iso).getTime() : 0);

async function loadVitals(patientId: string, encounterId: string, signal: AbortSignal): Promise<VitalsData> {
  const pid = encodeURIComponent(patientId);
  const eid = encodeURIComponent(encounterId);
  const obs = (query: string) => getPage<Observation>(`/api/v1/patient/${pid}/observation/?${query}`, signal);

  const [patient, encAll, encVitals, patAll, patVitals, allergies, forms] = await Promise.all([
    get<Patient>(`/api/v1/patient/${pid}/`, signal).catch((e) => {
      if (signal.aborted) throw e;
      return null;
    }),
    // Required: if this fails, the panel shows an error instead of "no vitals".
    get<{ results: Observation[] }>(`/api/v1/patient/${pid}/observation/?encounter=${eid}&limit=${PAGE}`, signal).then((r) => r.results ?? []),
    // IPD encounters can have hundreds of chart entries after the last BP, so ask for vitals by code too.
    obs(`encounter=${eid}&codes=${VITAL_CODES}&limit=${PAGE}`),
    obs(`limit=${PAGE}`),
    obs(`codes=${VITAL_CODES}&limit=${PAGE}`),
    getPage<Allergy>(`/api/v1/patient/${pid}/allergy_intolerance/?limit=50`, signal),
    getPage<QuestionnaireResponse>(`/api/v1/patient/${pid}/questionnaire_response/?encounter=${eid}&limit=30`, signal),
  ]);

  let encounterObs = mergeById(encVitals, encAll);
  const formBp = bpFromForms(forms);
  let current = latestVitals(encounterObs, formBp);

  // If BP is missing or much older than the other vitals, read further back.
  const othersNewest = () =>
    Math.max(0, ...Object.entries(current).filter(([k, r]) => k !== "bp" && r?.at).map(([, r]) => ms(r!.at)));
  for (
    let offset = PAGE;
    offset < MAX_DEPTH && encAll.length >= PAGE && (!current.bp || ms(current.bp.at) < othersNewest() - HOUR);
    offset += PAGE
  ) {
    const more = await obs(`encounter=${eid}&limit=${PAGE}&offset=${offset}`);
    if (!more.length) break;
    encounterObs = mergeById(encounterObs, more);
    current = latestVitals(encounterObs, formBp);
  }

  const currentIds = new Set(encounterObs.map((o) => o.id));
  return {
    patient,
    current,
    allergies: activeAllergies(allergies),
    previous: previousVisit(mergeById(patVitals, patAll), currentIds),
    updatedAt: new Date(),
  };
}

/**
 * Loads the panel's data for one encounter and refreshes it every `refreshMs`.
 * A response for a different patient or encounter is never shown: changing
 * the ids aborts the request in flight and clears the data.
 */
export function useVitals(patientId: string | undefined, encounterId: string | undefined, refreshMs = 60_000) {
  const [data, setData] = useState<VitalsData | null>(null);
  const [error, setError] = useState<VitalsError | null>(null);
  const [loading, setLoading] = useState(false);
  const controller = useRef<AbortController | null>(null);

  const refresh = useCallback(async () => {
    if (!patientId || !encounterId) return;
    controller.current?.abort();
    const c = new AbortController();
    controller.current = c;
    setLoading(true);
    try {
      const result = await loadVitals(patientId, encounterId, c.signal);
      if (!c.signal.aborted) {
        setData(result);
        setError(null);
      }
    } catch (e) {
      if (c.signal.aborted) return;
      const status = e instanceof ApiError ? e.status : 0;
      setError(status === 401 ? "session" : status === 403 ? "forbidden" : "failed");
    } finally {
      if (!c.signal.aborted) setLoading(false);
    }
  }, [patientId, encounterId]);

  useEffect(() => {
    setData(null);
    setError(null);
    refresh();
    const timer = setInterval(refresh, refreshMs);
    return () => {
      clearInterval(timer);
      controller.current?.abort();
    };
  }, [refresh, refreshMs]);

  return { data, error, loading, refresh };
}
