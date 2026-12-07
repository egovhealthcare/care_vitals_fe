export interface VitalsPanelConfig {
  apiBase: string;
  refreshSeconds?: number;
  showPreviousVisit?: boolean;
  showOn?: RegExp;
}
export function startVitalsPanel(config: VitalsPanelConfig): () => void;
