# Batch Vision

**Bioprocess Continued Process Verification (CPV) & Golden Batch Workbench**

An interactive web application supporting day-to-day Manufacturing Science & Technology (MSAT), Quality Assurance (QA), and Process Engineering workflows in a cGMP biopharmaceutical plant. Powered by the authentic **100-batch IndPenSim V3.1** open-source industrial-scale (`100,000 L`) fed-batch *Penicillium chrysogenum* fermentation dataset (**113,935 raw sensor rows**).

---

## Core Capabilities

1. **24/7 Live Plant Floor (Real-World Cadence Control Room)**
   - Simulates a continuous **4 × 100,000 L staggered bioreactor suite (`R-201A` – `R-201D`)** running at **1× real-world industrial cadence** (~9.5-day fed-batch cycles + 12-hour CIP/SIP turnarounds) using a deterministic wall-clock catch-up historian persisted in **Cloud Firestore**.
   - Publicly viewable from desktop or mobile anywhere, with real-time alarms, completed batch shift historian, 1-click **Live P&ID Twin** deep-links, and Google-authenticated operator controls (**Acknowledge Alarm**, **Inject Live Fault Scenarios**, **Restore Golden / CIP-SIP**, and a private **Operator Shift Logbook**).

2. **Campaign Overview (Morning Huddle Triage)**
   - Executive KPIs (Right-First-Time %, Golden Harvest Titer, QA Deviations, API Yield at Risk in `kg`) and a prioritized Deviation Triage Queue with 1-click fault-onset investigation links.

3. **Interactive Process Digital Twin (P&ID Schematic)**
   - Live engineering schematic of the `100,000 L` fed-batch bioreactor suite (`T-101` Sugar, `T-102` PAA, `T-103` Acid/Base, `HX-101` Chiller Jacket, `C-101` Sterile Air Compressor & `0.2µm` Filter, `R-201` Vessel with dynamic broth level and bubbles, `E-301` Condenser, `AT-301` Off-Gas Mass Spec, Offline QC Lab, and `T-401` Harvest).
   - Displays all 14 monitored ISA-5.1 sensor tags with live readings, real-time `±2σ / ±3σ` fault glow, layer filters, 5-step process flow guide, and click-to-inspect sensor loop cards.

4. **Golden Batch Monitor & Live Replay Simulator**
   - Replay any of the 100 bioreactor batches (`1×`, `3×`, `8×` speed, manual scrubber, or 1-click **Jump to Onset**) against **±2σ Warning** and **±3σ Action** Golden Batch envelopes (`Raman PAT` n=30 or `All Normal` n=90), with CQA `20.0 g/L` LSL line, phase dividers, and side-by-side **Batch Diff**.

5. **Multivariate SPC (PCA Hotelling's T² & SPE) & Fault Diagnostics**
   - 4-component batch-unfolded PCA model calibrated on Raman PAT Golden Runs (`B061`–`B090`), explaining **79.0%** of normal operating variance across 10 online CPPs/PAT sensors.
   - Synchronized **Hotelling's T²** and **SPE (Q-Statistic)** control charts, clickable **Root-Cause Variable Contributions** cross-linked to Golden Batch trajectories, offline QC assay verification, and a 1-click **Fault Campaign Matrix (`B091`–`B100`)**.

6. **FDA Stage 3 CPV & APQR Process Capability**
   - Compares control strategies across the full campaign (**Recipe-Driven**, **Operator-Controlled**, **Raman PAT / APC**, and **Fault / Deviation**) with a side-by-side multi-regime capability table (`Cp / Cpk / Pp / Ppk`) and interactive 100-batch **Campaign I-Chart** with Western Electric / Nelson run-rule highlighting.

7. **Batch Registry & Audit-Ready Exports**
   - Searchable, sortable 100-batch registry with QA disposition filtering (`In-Control`, `Alert`, `Deviation`), slide-over Audit Dossier drawer, and 1-click **CSV Audit Export** + **Printable PDF Deviation Brief**.
   - Full cGMP data lineage: every chart point and offline lab assay retains its exact source CSV row number.

---

## Open Dataset & Provenance

- **Dataset:** IndPenSim V3.1 — Industrial-Scale Fed-Batch Penicillin Fermentation (`100,000 L`)
- **DOI:** `10.17632/pdnjz7zz5x.1` (Creative Commons CC BY 4.0)
- **Citation:** Goldrick, S., Duran-Villalobos, C. A., Jankauskas, K., Lovett, D., Farid, S. S., & Lennox, B. (2019). *Modern day monitoring and control challenges outlined on an industrial-scale benchmark fermentation process.* Computers & Chemical Engineering, 130, 106471.

| Operating Regime | Batches | Mean Final Titer | SD | Cpk | Ppk | In-Spec (≥20 g/L) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| Recipe-Driven | `B001`–`B030` | `24.32 g/L` | `8.70` | `0.16` | `0.17` | `63.3%` |
| Operator-Controlled | `B031`–`B060` | `21.51 g/L` | `8.03` | `0.06` | `0.06` | `50.0%` |
| **Raman PAT / APC (Golden)** | **`B061`–`B090`** | **`29.41 g/L`** | **`2.73`** | **`0.95`** | **`1.05`** | **`100.0%`** |
| Fault / Deviation | `B091`–`B100` | `14.42 g/L` | `10.97` | `-0.16` | `-0.17` | `30.0%` |

---

## Architecture & Local Development

- **Analytics Pipeline:** Python 3 (`scripts/process_indpensim.py`) — pure standard-library PCA (Jacobi eigendecomposition), Golden Batch envelope generation, and Stage 3 CPV capability calculations into `data/processed/`.
- **Backend:** Node.js + Express (`server.js`) serving `/api/health`, `/api/overview`, `/api/envelope`, `/api/batches/:code`, and the built SPA from `dist/`.
- **Frontend:** React 18, TypeScript, Vite, Tailwind CSS, Recharts, and Lucide icons.

```bash
# Install dependencies
npm install

# Build production frontend
npm run build

# Start production server (http://localhost:8080)
npm start
```

> **Note:** Pre-processed IndPenSim telemetry JSON files are bundled in `data/processed/` so the app deploys and starts immediately with zero external database setup.
