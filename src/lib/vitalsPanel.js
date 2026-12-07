// @ts-nocheck
// Vitals panel, ported from the CARE Vitals Widget extension v1.2.0 (content.js).
// Read-only: it only sends GET requests to the CARE API with the signed-in user's token.
// CARE Vitals Widget (PRODUCTION, vitals only) — read-only. Shows the current encounter's vitals and the
// patient's active allergies beside the consultation form. It never writes to CARE.
import { flag as thresholdFlag } from "./thresholds.js";

export function startVitalsPanel(CFG) {
  const TOKEN_KEY = "care_access_token";
  const ROUTE = /\/facility\/([^/]+)\/patient\/([^/]+)\/encounter\/([^/]+)/;

  // Vital signs: matched by LOINC code first, then by name.
  const VITALS = [
    { key: "bp", label: "BP", codes: ["85354-9", "55284-4", "35094-2", "75367002", "46973005", "364090009"], re: /blood\s*pressure|^bp\b/i },
    { key: "pulse", label: "Pulse", codes: ["8867-4", "8889-8"], re: /pulse|heart\s*rate/i },
    { key: "temp", label: "Temp", codes: ["8310-5", "8331-1", "8333-7"], re: /temperature|^temp\b/i },
    { key: "spo2", label: "SpO₂", codes: ["59408-5", "2708-6", "20564-1"], re: /spo2|sp\s*o2|oxygen\s*sat/i },
    { key: "rr", label: "Resp. rate", codes: ["9279-1"], re: /resp/i },
    { key: "rbs", label: "RBS", codes: ["2339-0", "15074-8", "2345-7", "41653-7"], re: /glucose|sugar|\brbs\b|grbs/i },
    { key: "weight", label: "Weight", codes: ["29463-7", "3141-9"], re: /weight/i },
    { key: "height", label: "Height", codes: ["8302-2", "8306-3"], re: /height/i },
    { key: "bmi", label: "BMI", codes: ["39156-5"], re: /\bbmi\b|body\s*mass/i },
  ];
  // Systolic / diastolic: LOINC (incl. sitting / standing / lying) and SNOMED codes, or the name.
  const SYS = ["8480-6", "8459-0", "8460-8", "8461-6", "271649006", "72313002", "163030003"];
  const DIA = ["8462-4", "8453-3", "8454-1", "8455-8", "271650006", "1091811000000102", "163031004"];
  const SYS_RE = /systolic|\bsbp\b|\bsys\b|upper (bp|reading)/i, DIA_RE = /diastolic|\bdbp\b|\bdia\b|lower (bp|reading)/i;
  // IPD encounters can have hundreds of chart entries (intake/output, nursing notes) after the last
  // BP. So vitals are also asked for by their LOINC codes, and the two lists are merged.
  const VCODES = [...new Set(VITALS.flatMap((v) => v.codes).concat(SYS, DIA))].join(",");
  const merge = (...lists) => { const seen = new Set(), out = []; for (const l of lists) for (const o of (l && l.results) || []) if (o && !seen.has(o.id)) { seen.add(o.id); out.push(o); } return { results: out }; };

  let state = { path: "", timer: null, seq: 0 };

  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const num = (v) => { const n = parseFloat(String(v ?? "").replace(",", ".")); return Number.isFinite(n) ? n : null; };
  // Short units: CARE often stores long names ("Beats / minute", "degree Fahrenheit").
  const SHORT = [
    [/beats?\s*\/\s*min|\/min$|per\s*min/i, "/min"], [/breaths?\s*\/\s*min/i, "/min"],
    [/fahrenheit|\[degF\]|degF/i, "\u00b0F"], [/celsius|\bCel\b|\[degC\]/i, "\u00b0C"],
    [/^percent$|^%$/i, "%"], [/mm\s*\[?hg\]?|millimet.*mercury/i, "mmHg"],
    [/milligram.*decilit|mg\/dl/i, "mg/dL"], [/millimol.*lit|mmol\/l/i, "mmol/L"],
    [/^kilogram|^kg$/i, "kg"], [/^gram|^g$/i, "g"], [/centimet|^cm$/i, "cm"], [/kg\/m2|kg\/m\^2/i, "kg/m\u00b2"],
  ];
  const unitOf = (val) => {
    const raw = ((val && val.unit && (val.unit.code || val.unit.display)) || "").trim();
    const disp = ((val && val.unit && val.unit.display) || "").trim();
    for (const [re, short] of SHORT) if (re.test(raw) || re.test(disp)) return short;
    return raw.length > 8 ? "" : raw;
  };
  const codeOf = (c) => (c && c.code) || "";
  const nameOf = (c) => (c && c.display) || "";
  const valid = (iso) => iso && !Number.isNaN(new Date(iso).getTime());
  const time = (iso) => valid(iso) ? new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";
  const date = (iso) => valid(iso) ? new Date(iso).toLocaleDateString("en-IN", { day: "2-digit", month: "short" }) : "";

  // API address: ONLY the fixed address from config.js for this website, and only over HTTPS.
  // (Security: the login token is sent to this address, so it is never guessed from network
  // traffic, typed in, or read from storage.)
  // Inside CARE the host supplies the API address (window.CARE_API_URL).
  function apiBase() {
    return String(CFG.apiBase || "").replace(/\/+$/, "");
  }

  async function get(base, path) {
    const token = localStorage.getItem(TOKEN_KEY);
    if (!token) throw Object.assign(new Error("nologin"), { code: 401 });
    const r = await fetch(base + path, {
      headers: { Authorization: "Bearer " + token, Accept: "application/json" },
      credentials: "omit", cache: "no-store", redirect: "error", referrerPolicy: "no-referrer",
    });
    if (!r.ok) throw Object.assign(new Error("http " + r.status), { code: r.status });
    return r.json();
  }

  function whichVital(obs) {
    const c = codeOf(obs.main_code), n = nameOf(obs.main_code);
    if (SYS.includes(c) || SYS_RE.test(n)) return "sys";
    if (DIA.includes(c) || DIA_RE.test(n)) return "dia";
    for (const v of VITALS) if (v.codes.includes(c)) return v.key;
    for (const v of VITALS) if (v.re.test(n)) return v.key;
    return null;
  }

  // BP typed into a form whose "Systolic BP" / "Diastolic BP" questions have no code is saved only in
  // the form response, not as an observation (e.g. the nurses' IP vitals chart). Read it from there.
  function bpFromForms(res) {
    const out = [];
    for (const r of (res && res.results) || []) {
      if (!r || r.status === "entered_in_error") continue;
      const text = {};
      const walk = (qs) => { for (const q of qs || []) { if (q && q.id) text[q.id] = q.text || ""; if (q && q.questions) walk(q.questions); } };
      walk(r.questionnaire && r.questionnaire.questions);
      let sys = null, dia = null;
      for (const a of r.responses || []) {
        const t = text[a.question_id] || "", v = num(a.values && a.values[0] && a.values[0].value);
        if (v == null) continue;
        if (sys == null && SYS_RE.test(t)) sys = v; else if (dia == null && DIA_RE.test(t)) dia = v;
      }
      if (sys != null && dia != null && sys >= 40 && sys <= 300 && dia >= 20 && dia <= 200) out.push({ sys, dia, at: r.created_date, by: r.created_by });
    }
    return out;
  }

  // Latest value of each vital from a list of observations (newest first).
  // BP can be stored in several ways; all are collected and the most recent reading wins:
  //  - one BP observation with systolic / diastolic components, or a "120/80" text value
  //  - separate systolic and diastolic observations (e.g. a "BP (mm of Hg)" group with
  //    "Systolic BP" and "Diastolic BP" questions, as in the Jharkhand IP vitals chart)
  //  - two plain numbers both coded as "blood pressure" at the same time: higher = systolic
  function pick(list, extraBp) {
    const out = {};
    const t = (iso) => (valid(iso) ? new Date(iso).getTime() : 0);
    const bpC = [], sysL = [], diaL = [], bpNums = [];
    for (const o of list) {
      if (o.status === "entered_in_error") continue;
      const k = whichVital(o);
      if (!k) continue;
      const by = o.data_entered_by || o.created_by, at = o.effective_datetime;
      if (k === "bp") {
        const comps = o.component || [];
        const s = comps.find((x) => SYS.includes(codeOf(x.code)) || SYS_RE.test(nameOf(x.code)));
        const d = comps.find((x) => DIA.includes(codeOf(x.code)) || DIA_RE.test(nameOf(x.code)));
        const raw = o.value && o.value.value;
        if (s && d) bpC.push({ sys: num(s.value && s.value.value), dia: num(d.value && d.value.value), at, by });
        else if (raw && /^\s*\d{2,3}\s*\/\s*\d{2,3}\s*$/.test(raw)) { const [x, y] = raw.split("/").map(num); bpC.push({ sys: x, dia: y, at, by }); }
        else if (num(raw) != null) bpNums.push({ v: num(raw), at, by });
        continue;
      }
      if (k === "sys") { sysL.push({ v: num(o.value && o.value.value), at, by }); continue; }
      if (k === "dia") { diaL.push({ v: num(o.value && o.value.value), at, by }); continue; }
      if (!out[k]) out[k] = { v: num(o.value && o.value.value), raw: o.value && o.value.value, u: unitOf(o.value), at, by };
    }
    // separate systolic + diastolic: pair each systolic with the diastolic closest in time (within 30 min)
    for (const s of sysL) {
      const d = diaL.slice().sort((a, b) => Math.abs(t(a.at) - t(s.at)) - Math.abs(t(b.at) - t(s.at)))[0];
      if (d && Math.abs(t(d.at) - t(s.at)) <= 1800000) bpC.push({ sys: s.v, dia: d.v, at: t(s.at) >= t(d.at) ? s.at : d.at, by: s.by || d.by });
    }
    // two plain numbers coded as BP at the same time
    const seen = new Set();
    for (const a of bpNums) {
      if (seen.has(a)) continue;
      const pair = bpNums.filter((b) => b !== a && !seen.has(b) && Math.abs(t(b.at) - t(a.at)) <= 60000);
      if (pair.length === 1) { const b = pair[0]; seen.add(a); seen.add(b); bpC.push({ sys: Math.max(a.v, b.v), dia: Math.min(a.v, b.v), at: a.at, by: a.by || b.by }); }
    }
    for (const x of extraBp || []) bpC.push(x);
    if (bpC.length) out.bp = bpC.sort((a, b) => t(b.at) - t(a.at))[0];
    if (!out.bmi && out.weight && out.height && out.weight.v && out.height.v) {
      const m = out.height.u.includes("cm") || out.height.v > 3 ? out.height.v / 100 : out.height.v;
      const bmi = m > 0.3 ? Math.round((out.weight.v / (m * m)) * 10) / 10 : 0;
      // Only when weight and height look like the same adult/child (e.g. not a newborn's weight with the mother's height)
      if (bmi >= 10 && bmi <= 70) out.bmi = { v: bmi, u: "", calc: true };
    }
    return out;
  }

  // Thresholds live in thresholds.js (shared with suggest.js) and depend on the patient's age.
  let curAgeM = null;
  const flag = (k, x) => thresholdFlag(k, x, curAgeM);
  // Age in completed months from CARE's patient record (date_of_birth, else year_of_birth).
  function ageMonths(pt) {
    const now = new Date();
    if (pt && pt.date_of_birth) { const d = new Date(pt.date_of_birth); if (!Number.isNaN(d.getTime())) return Math.max(0, (now.getFullYear() - d.getFullYear()) * 12 + now.getMonth() - d.getMonth() - (now.getDate() < d.getDate() ? 1 : 0)); }
    if (pt && Number.isInteger(pt.year_of_birth)) return Math.max(0, (now.getFullYear() - pt.year_of_birth) * 12);
    return null;
  }
  const ageLabel = (m) => (m == null ? "" : m < 24 ? `${m} mo` : `${Math.floor(m / 12)} y`);

  // In IPD, vitals are taken at different times: a value older than the newest one by more than
  // an hour shows its own time under the label.
  let newestAt = 0;
  const whenTxt = (iso) => (new Date(iso).toDateString() === new Date().toDateString() ? "today " : date(iso) + " ") + time(iso);
  function row(label, value, unit, f, at) {
    const tag = f === "hi" ? " ▲ High" : f === "lo" ? " ▼ Low" : "";
    const old = at && valid(at) && newestAt && newestAt - new Date(at).getTime() > 3600000 ? `<span class="cvw-at">${esc(whenTxt(at))}</span>` : "";
    return `<div class="cvw-r ${f}"><span class="l">${esc(label)}${tag}${old}</span><span class="v">${esc(value)}<span class="u">${esc(unit)}</span></span></div>`;
  }

  function ensureRoot() {
    let root = document.getElementById("cvw-root");
    if (root) return root;
    root = document.createElement("div");
    root.id = "cvw-root";
    root.innerHTML = `<div class="cvw-h" title="Drag to move · click to minimise · double-click to put back on the right"><b>VITALS</b><span class="cvw-btns"><button data-a="r" title="Refresh">↻</button><button data-a="m" title="Minimise">—</button></span></div><div class="cvw-body"><div class="cvw-msg">Loading…</div></div>`;
    document.body.appendChild(root);
    let min = false;
    try { min = localStorage.getItem("cvw-min") === "1"; } catch { /* ignore */ }
    setMin(root, min);
    let dragged = false;
    root.querySelector(".cvw-h").addEventListener("click", (e) => {
      if (dragged) { dragged = false; return; } // end of a drag, not a click
      const a = e.target && e.target.closest && e.target.closest("[data-a]") && e.target.closest("[data-a]").getAttribute("data-a");
      if (a === "r") { e.stopPropagation(); load(); return; }
      setMin(root, !root.classList.contains("cvw-min"));
    });
    // Drag the panel by its header so CARE pop-ups (templates, dropdowns) are never hidden behind it.
    const hd = root.querySelector(".cvw-h");
    hd.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || (e.target.closest && e.target.closest("[data-a]"))) return;
      const r0 = root.getBoundingClientRect(), sx = e.clientX, sy = e.clientY; let moving = false;
      const move = (ev) => {
        const dx = ev.clientX - sx, dy = ev.clientY - sy;
        if (!moving && Math.abs(dx) + Math.abs(dy) < 6) return;
        moving = true; dragged = true;
        placeAt(root, r0.left + dx, r0.top + dy);
      };
      const up = () => {
        document.removeEventListener("pointermove", move, true); document.removeEventListener("pointerup", up, true);
        if (moving) { savePos(root); setTimeout(() => { dragged = false; }, 0); }
      };
      document.addEventListener("pointermove", move, true); document.addEventListener("pointerup", up, true);
    });
    hd.addEventListener("dblclick", (e) => { if (e.target.closest && e.target.closest("[data-a]")) return; dock(root); });
    let pos = null;
    try { pos = JSON.parse(localStorage.getItem("cvw-pos") || "null"); } catch { /* ignore */ }
    if (pos && Number.isFinite(pos.x) && Number.isFinite(pos.y)) placeAt(root, pos.x, pos.y);
    return root;
  }
  function placeAt(root, x, y) {
    const w = root.offsetWidth || 270, maxX = window.innerWidth - Math.min(w, 120), maxY = window.innerHeight - 40;
    root.style.left = Math.round(Math.max(0, Math.min(x, maxX))) + "px"; root.style.top = Math.round(Math.max(0, Math.min(y, maxY))) + "px";
    root.style.right = "auto"; root.classList.add("cvw-moved");
    root.style.maxHeight = Math.max(200, window.innerHeight - parseInt(root.style.top, 10) - 10) + "px";
    document.body.classList.remove("cvw-pad"); // the page no longer needs room on the right
  }
  function savePos(root) {
    try { localStorage.setItem("cvw-pos", JSON.stringify({ x: parseInt(root.style.left, 10), y: parseInt(root.style.top, 10) })); } catch { /* ignore */ }
  }
  function dock(root) {
    root.style.left = ""; root.style.top = ""; root.style.right = ""; root.style.maxHeight = ""; root.classList.remove("cvw-moved");
    try { localStorage.removeItem("cvw-pos"); } catch { /* ignore */ }
    document.body.classList.toggle("cvw-pad", !root.classList.contains("cvw-min"));
  }
  function setMin(root, m) {
    root.classList.toggle("cvw-min", m);
    const mb = root.querySelector("[data-a=m]");
    if (mb) { mb.textContent = m ? "\u25A2" : "\u2014"; mb.title = m ? "Open" : "Minimise"; }
    document.body.classList.toggle("cvw-pad", !m && !root.classList.contains("cvw-moved"));
    try { localStorage.setItem("cvw-min", m ? "1" : "0"); } catch { /* ignore */ }
  }
  function unmount() {
    const r = document.getElementById("cvw-root"); if (r) r.remove();
    document.body.classList.remove("cvw-pad");
    clearInterval(state.timer); state.timer = null;
  }

  async function load() {
    const m = location.pathname.match(ROUTE);
    if (!m) return;
    const [, , patientId, encounterId] = m;
    const root = ensureRoot(); const body = root.querySelector(".cvw-body");
    const base = apiBase();
    if (!base) { body.innerHTML = `<div class="cvw-msg">Waiting for CARE… If this stays, refresh the page.</div>`; return; }
    const my = ++state.seq; // only the newest request may update the panel
    try {
      const pid = encodeURIComponent(patientId), eid = encodeURIComponent(encounterId);
      let [pt, curObs, allObs, al, forms] = await Promise.all([
        get(base, `/api/v1/patient/${pid}/`).catch(() => null),
        Promise.all([
          get(base, `/api/v1/patient/${pid}/observation/?encounter=${eid}&limit=200`),
          get(base, `/api/v1/patient/${pid}/observation/?encounter=${eid}&codes=${VCODES}&limit=200`).catch(() => null),
        ]).then(([a, b]) => merge(b, a)),
        CFG.showPreviousVisit !== false ? Promise.all([
          get(base, `/api/v1/patient/${pid}/observation/?limit=200`).catch(() => null),
          get(base, `/api/v1/patient/${pid}/observation/?codes=${VCODES}&limit=200`).catch(() => null),
        ]).then(([a, b]) => merge(b, a)) : Promise.resolve({ results: [] }),
        get(base, `/api/v1/patient/${encodeURIComponent(patientId)}/allergy_intolerance/?limit=50`).catch(() => ({ results: [] })),
        get(base, `/api/v1/patient/${pid}/questionnaire_response/?encounter=${eid}&limit=30`).catch(() => null),
      ]);
      // Never show data for a patient or encounter other than the one on screen.
      const now = location.pathname.match(ROUTE);
      if (my !== state.seq || !now || now[2] !== patientId || now[3] !== encounterId) return;
      const newest = (r) => (r.results || []).slice().sort((a, b) => String(b.effective_datetime).localeCompare(String(a.effective_datetime)));
      let curList = newest(curObs);
      const formBp = bpFromForms(forms);
      let cur = pick(curList, formBp);
      // IPD: BP from the nurses' IP chart may use codes the widget cannot ask for directly, and can be
      // older than the newest 200 entries. If BP is missing or much older than the other vitals,
      // read further back (up to 1,200 entries) until a recent BP is found.
      const tt = (iso) => (valid(iso) ? new Date(iso).getTime() : 0);
      const otherNewest = () => Math.max(0, ...Object.entries(cur).filter(([k, x]) => k !== "bp" && x && x.at).map(([, x]) => tt(x.at)));
      for (let off = 200; off < 1200 && (curObs.results || []).length >= 200 && (!cur.bp || tt(cur.bp.at) < otherNewest() - 3600000); off += 200) {
        const more = await get(base, `/api/v1/patient/${pid}/observation/?encounter=${eid}&limit=200&offset=${off}`).catch(() => null);
        const still = location.pathname.match(ROUTE);
        if (my !== state.seq || !still || still[2] !== patientId || still[3] !== encounterId) return;
        if (!more || !(more.results || []).length) break;
        curObs = merge(curObs, more); curList = newest(curObs); cur = pick(curList, formBp);
      }
      const curIds = new Set(curList.map((o) => o.id));
      // Header time = the most recent vital (not simply the first one found)
      const firstAt = Object.values(cur).filter((x) => x && valid(x.at)).sort((a, b) => new Date(b.at) - new Date(a.at))[0];
      newestAt = firstAt ? new Date(firstAt.at).getTime() : 0;
      let html = "";
      curAgeM = ageMonths(pt);
      const sex = pt && (pt.gender === "male" ? "M" : pt.gender === "female" ? "F" : "");
      html += pt && pt.name
        ? `<div class="cvw-pt">${esc(pt.name)}<span class="cvw-age">${esc([ageLabel(curAgeM), sex].filter(Boolean).join(" \u00b7 "))}</span></div>`
        : `<div class="cvw-msg err">Could not confirm the patient name. Check before relying on these values.</div>`;
      if (curAgeM != null && curAgeM < 216) html += `<div class="cvw-note">Child: adult pulse / BP flags are off${curAgeM < 60 ? "; breathing uses IMNCI fast-breathing cut-offs" : ""}.</div>`;
      if (!firstAt) {
        html += `<div class="cvw-msg">No vitals recorded in CARE for this visit yet. Please check with the nursing station.</div>`;
      } else {
        const by = firstAt.by ? [firstAt.by.first_name, firstAt.by.last_name].filter(Boolean).join(" ") : "";
        const when = valid(firstAt.at)
          ? (new Date(firstAt.at).toDateString() === new Date().toDateString() ? "Today " : date(firstAt.at) + " ") + time(firstAt.at)
          : "";
        const meta = [when, by].filter(Boolean).join(" · ");
        html += `${meta ? `<div class="cvw-meta">${esc(meta)}</div>` : ""}<div class="cvw-rows">`;
        for (const v of VITALS) {
          const x = cur[v.key];
          if (v.key === "bp") {
            const okBp = x && x.sys != null && x.dia != null;
            html += row("BP", x ? (okBp ? `${x.sys}/${x.dia}` : "invalid entry") : "—", okBp ? "mmHg" : "", okBp ? flag("bp", x) : "", x && x.at);
            continue;
          }
          if (v.key === "height") continue;
          // Show only real numbers; anything unreadable is marked, never shown as a vital value.
          html += x && x.v == null ? row(v.label, "invalid entry", "", "", x.at)
            : row(v.label, x ? x.v : "—", x ? x.u : "", flag(v.key, x), x && x.at);
        }
        html += `</div>`;
      }
      const act = (al.results || []).filter((a) => !["inactive", "resolved"].includes(a.clinical_status) && a.verification_status !== "entered_in_error" && a.verification_status !== "refuted");
      html += act.length
        ? `<div class="cvw-al">⚠ Allergy: ${act.map((a) => esc(nameOf(a.code) || "Unknown")).join(", ")}</div>`
        : `<div class="cvw-al none">Allergy: none recorded</div>`;
      if (CFG.showPreviousVisit !== false) {
        // The list API does not return the encounter, so a previous visit = vitals not in this
        // encounter, taken from the most recent day they were recorded.
        const older = newest(allObs).filter((o) => !curIds.has(o.id) && whichVital(o));
        const prevEnc = older[0];
        if (prevEnc) {
          const day = String(prevEnc.effective_datetime).slice(0, 10);
          const p = pick(older.filter((o) => String(o.effective_datetime).slice(0, 10) === day));
          const bits = [];
          if (p.bp && p.bp.sys != null && p.bp.dia != null) bits.push(`BP ${p.bp.sys}/${p.bp.dia}`);
          if (p.weight && p.weight.v != null) bits.push(`Wt ${p.weight.v}${p.weight.u ? " " + p.weight.u : ""}`);
          if (p.rbs && p.rbs.v != null) bits.push(`RBS ${p.rbs.v}${p.rbs.u ? " " + p.rbs.u : ""}`);
          if (bits.length) html += `<div class="cvw-prev"><div class="t">PREVIOUS VISIT${date(prevEnc.effective_datetime) ? " · " + esc(date(prevEnc.effective_datetime)) : ""}</div>${esc(bits.join(" · "))}</div>`;
        }
      }
      html += `<div class="cvw-f">Updated ${esc(time(new Date().toISOString()))} · view only</div>`;
      body.innerHTML = html;
    } catch (e) {
      const msg = e.code === 401 ? "Your session has expired. Refresh the page and log in again."
        : e.code === 403 ? "You don't have permission to view this patient's vitals."
        : "Could not load vitals. Press ↻ to try again.";
      if (my === state.seq) body.innerHTML = `<div class="cvw-msg err">${esc(msg)}</div>`;
    }
  }

  function tick() {
    const p = location.pathname;
    if (p === state.path) return;
    state.path = p;
    const show = (CFG.showOn || ROUTE).test(p) && ROUTE.test(p);
    if (!show) { unmount(); return; }
    const b = ensureRoot().querySelector(".cvw-body");
    if (b) b.innerHTML = `<div class="cvw-msg">Loading…</div>`; // never leave the previous patient's vitals on screen
    load();
    clearInterval(state.timer);
    state.timer = setInterval(load, (CFG.refreshSeconds || 60) * 1000);
  }
  const routeTimer = setInterval(tick, 1000);
  tick();
  return () => {
    clearInterval(routeTimer);
    state.seq++; // ignore any request still in flight
    unmount();
  };
}
