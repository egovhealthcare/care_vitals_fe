import { useCallback, useEffect, useRef, useState } from "react";

import { ApiError, get, post } from "@/lib/api";
import {
  ANALYSE_CODES,
  type CurrentVitals,
  type Observation,
  type Patient,
  latestVitals,
} from "@/lib/vitals";

export interface VitalsData {
  patientId: string;
  patient: Patient | null;
  current: CurrentVitals;
  updatedAt: Date;
}

export type VitalsError = "session" | "forbidden" | "failed";

interface AnalyseResponse {
  results: { code: { code: string }; results: Observation[] }[];
}

/** One call: the latest observations for each vital code in this encounter. */
async function analyse(patientId: string, encounterId: string, pageSize: number, signal: AbortSignal) {
  const query = `?encounter=${encodeURIComponent(encounterId)}`;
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
