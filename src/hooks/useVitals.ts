import { useCallback, useEffect, useRef, useState } from "react";

import { ApiError, get, getPage, post } from "@/lib/api";
import {
  ANALYSE_CODES,
  type Allergy,
  type CurrentVitals,
  type Observation,
  type Patient,
  activeAllergies,
  latestVitals,
  previousVisit,
} from "@/lib/vitals";

export interface VitalsData {
  patientId: string;
  patient: Patient | null;
  current: CurrentVitals;
  /** Ids of this encounter's observations, to tell the previous visit apart. */
  currentIds: Set<string>;
  updatedAt: Date;
}

export interface ExtrasData {
  allergies: Allergy[];
  previous: { date: string; vitals: CurrentVitals } | null;
}

export type VitalsError = "session" | "forbidden" | "failed";

interface AnalyseResponse {
  results: { code: { code: string }; results: Observation[] }[];
}

/** One call: the latest observation for each vital code, optionally within an encounter. */
async function analyse(patientId: string, encounterId: string | null, pageSize: number, signal: AbortSignal) {
  const query = encounterId ? `?encounter=${encodeURIComponent(encounterId)}` : "";
  const res = await post<AnalyseResponse>(
    `/api/v1/patient/${encodeURIComponent(patientId)}/observation/analyse/${query}`,
    // Systolic and diastolic come as separate codes; 2 per code lets them pair within 30 minutes.
    { codes: ANALYSE_CODES, page_size: pageSize },
    signal,
  );
  return res.results.flatMap((r) => r.results ?? []);
}

const errorOf = (e: unknown): VitalsError => {
  const status = e instanceof ApiError ? e.status : 0;
  return status === 401 ? "session" : status === 403 ? "forbidden" : "failed";
};

/**
 * Loads this encounter's vitals and refreshes them every `refreshMs`.
 * Vitals: one `observation/analyse` call per load. The patient record (name,
 * and age for the child thresholds) is read once per patient.
 * Changing the ids aborts the request in flight and clears the data, so a
 * response for another patient is never shown.
 */
export function useVitals(patientId: string | undefined, encounterId: string | undefined, refreshMs = 60_000) {
  const [data, setData] = useState<VitalsData | null>(null);
  const [error, setError] = useState<VitalsError | null>(null);
  const [loading, setLoading] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const patientCache = useRef<{ id: string; patient: Patient | null } | null>(null);

  const refresh = useCallback(async () => {
    if (!patientId || !encounterId) return;
    controller.current?.abort();
    const c = new AbortController();
    controller.current = c;
    setLoading(true);
    try {
      const cached = patientCache.current?.id === patientId ? patientCache.current.patient : undefined;
      const [observations, patient] = await Promise.all([
        analyse(patientId, encounterId, 2, c.signal),
        cached !== undefined
          ? cached
          : get<Patient>(`/api/v1/patient/${encodeURIComponent(patientId)}/`, c.signal).catch((e) => {
              if (c.signal.aborted) throw e;
              return null;
            }),
      ]);
      if (c.signal.aborted) return;
      if (patient) patientCache.current = { id: patientId, patient };
      setData({
        patientId,
        patient,
        current: latestVitals(observations),
        currentIds: new Set(observations.map((o) => o.id)),
        updatedAt: new Date(),
      });
      setError(null);
    } catch (e) {
      if (!c.signal.aborted) setError(errorOf(e));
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

/**
 * Allergies and previous-visit vitals: loaded only when the user opens that
 * section (two calls), and again when the patient changes.
 */
export function useExtras(patientId: string | undefined, currentIds: Set<string> | undefined, enabled: boolean) {
  const [extras, setExtras] = useState<ExtrasData | null>(null);
  const [error, setError] = useState<VitalsError | null>(null);

  useEffect(() => {
    setExtras(null);
    setError(null);
  }, [patientId]);

  useEffect(() => {
    if (!enabled || !patientId || !currentIds || extras) return;
    const c = new AbortController();
    const pid = encodeURIComponent(patientId);
    Promise.all([
      getPage<Allergy>(`/api/v1/patient/${pid}/allergy_intolerance/?limit=50`, c.signal),
      // Without the encounter filter; this encounter's readings are excluded by id.
      analyse(patientId, null, 6, c.signal),
    ])
      .then(([allergies, all]) => {
        if (!c.signal.aborted) setExtras({ allergies: activeAllergies(allergies), previous: previousVisit(all, currentIds) });
      })
      .catch((e) => {
        if (!c.signal.aborted) setError(errorOf(e));
      });
    return () => c.abort();
  }, [enabled, patientId, currentIds, extras]);

  return { extras, error };
}
