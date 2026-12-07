import { useEffect, useState } from "react";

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
  loadedAt: Date;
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
 * Loads this encounter's vitals once: one `observation/analyse` call and the
 * patient record (name, and age for the child thresholds), in parallel.
 * Changing the ids aborts the request in flight and clears the data, so a
 * response for another patient is never shown.
 */
export function useVitals(patientId: string | undefined, encounterId: string | undefined) {
  const [data, setData] = useState<VitalsData | null>(null);
  const [error, setError] = useState<VitalsError | null>(null);

  useEffect(() => {
    setData(null);
    setError(null);
    if (!patientId || !encounterId) return;
    const c = new AbortController();
    Promise.all([
      analyse(patientId, encounterId, 2, c.signal),
      get<Patient>(`/api/v1/patient/${encodeURIComponent(patientId)}/`, c.signal).catch((e) => {
        if (c.signal.aborted) throw e;
        return null;
      }),
    ])
      .then(([observations, patient]) => {
        if (!c.signal.aborted) setData({ patientId, patient, current: latestVitals(observations), loadedAt: new Date() });
      })
      .catch((e) => {
        if (!c.signal.aborted) setError(errorOf(e));
      });
    return () => c.abort();
  }, [patientId, encounterId]);

  return { data, error };
}
