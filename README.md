# care_vitals_fe

A [care_fe](https://github.com/ohcnetwork/care_fe) frontend plugin that shows the encounter's vitals
and the patient's allergies in a floating panel while a doctor fills an encounter form. It replaces
the CARE Vitals Widget Chrome extension (v1.2.0) piloted at Ramgarh District (hmis.jharkhand.gov.in)
and is written as React components, generated with [care_scaffold](https://github.com/ohcnetwork/care_scaffold).
No change to `care` or `care_fe`, and no backend plugin.

![Vitals panel on the questionnaire fill page](docs/vitals-panel.png)

## What the panel shows

- Patient name, age and sex
- This visit's vitals: BP, Pulse, Temp, SpO2, Resp. rate, RBS, Weight, BMI
- High / Low flags, age-aware (`src/lib/thresholds.js`)
- When and by whom the vitals were recorded
- Active allergies and BP / weight / RBS from the previous visit, on demand

Minimise, refresh, drag by the header (double-click to dock again). Refreshes every 60 seconds.
Read-only: it sends only `GET` requests, with the signed-in user's own token, to `window.CARE_API_URL`.

## How it plugs in

care_fe has one extension point on the questionnaire fill page today: `Scribe`
(`src/components/QuestionnaireV2/fill/FillPageBody.tsx`). The manifest registers `VitalsPanel` there.
The component ignores the slot's props and renders the panel through a React portal on
`document.body` (inside the plugin's scoped Tailwind container), so it stays fixed on screen. It
unmounts with the form page.

Every plugin that provides `Scribe` is rendered, so this coexists with `care_scribe`.

**Ask for core:** a generic side-panel extension point on the fill page (for example
`QuestionnaireFormSide` with `{ patientId, encounterId, facilityId }`) would let this and other
form-side widgets render in the layout instead of floating, without using the Scribe slot.

## API calls

| When | Call |
| --- | --- |
| Every load and every 60 s | `POST /api/v1/patient/{id}/observation/analyse/?encounter={eid}`: latest value per vital code (19 codes, `page_size: 2`) |
| Once per patient | `GET /api/v1/patient/{id}/` (name, and age for the child thresholds) |
| Only when "Allergies & previous visit" is opened | `GET /api/v1/patient/{id}/allergy_intolerance/?limit=50` and `analyse` without the encounter filter |

`analyse` is a read-only query endpoint that takes its codes in a POST body; the plugin never
creates or changes records. It matches by code and system only, so vitals must be recorded with
one of the codes in `ANALYSE_CODES` (`src/lib/vitals.ts`). The open/closed state of the extra
section is remembered per browser. In dev, React StrictMode runs effects twice; the first request
is aborted.

## Thresholds

Adults (18+ or unknown age): BP >= 140/90 high, systolic < 90 low; pulse > 100 / < 60;
temp >= 99.5 F / < 95 F; SpO2 < 94; resp. rate > 24 / < 12; RBS >= 140 high, < 70 low.
Children: BP and pulse not flagged; under 5 years, IMNCI fast-breathing cut-offs (60 / 50 / 40);
infants under 2 months: temperature low below 95.9 F.
Sources: NP-NCD Operational Guidelines 2023, ICMR Standard Treatment Workflows, ICMR Antimicrobial
Treatment Guidelines 2019, MoHFW IMNCI. Screening flags only; the doctor decides.

## Develop

```bash
npm install
npm run dev        # build, then preview on :5273 with a build watcher
```

Run care_fe with the plugin enabled:

```bash
REACT_ENABLED_APPS="ohcnetwork/care_vitals_fe@localhost:5273/assets/remoteEntry.js" \
  REACT_CARE_API_URL="http://127.0.0.1:9000" npm run dev
```

Open any encounter form (`/facility/…/patient/…/encounter/…/questionnaire/…`). There is no HMR across
the federation boundary: hard-reload care_fe after a plugin rebuild.

## Deploy

Build (`npm run build`), host `dist/` (for example on GitHub Pages), and add the plugin to the
deployment's `REACT_ENABLED_APPS` or plug config, e.g. `<org>/care_vitals_fe` for GitHub Pages
or `<org>/care_vitals_fe@<host>/assets/remoteEntry.js`.

## Tested

care_fe `develop` at ef60eab8 (3 Dec 2026) with care `develop`, locally.
Not yet tested on the Jharkhand 3.0 build.

## Files

| Path | Purpose |
| --- | --- |
| `src/manifest.tsx` | Plugin manifest: registers `VitalsPanel` on `Scribe` |
| `src/components/VitalsPanel.tsx` | Panel UI: header, vital rows, allergies, previous visit |
| `src/hooks/useVitals.ts` | Loads and refreshes the data; aborts stale requests on patient change |
| `src/hooks/useEncounterRoute.ts` | Patient and encounter ids from the URL |
| `src/hooks/useFloatingPanel.ts` | Minimise, drag and dock, remembered per browser |
| `src/lib/vitals.ts` | Pure parsing: code/name matching, BP pairing, BMI, previous visit, age |
| `src/lib/thresholds.ts` | High / Low limits |
| `src/lib/api.ts` | Read-only GET with the user's token |
| `src/style/index.css` | Tailwind build scoped to `.care-vitals-container`, injected while shown |
| `public/locale/en.json` | Strings, prefixed `vitals__` |

## License

MIT
