#!/usr/bin/env python3
"""
Process official IndPenSim 100-batch industrial-scale (100,000 L) fed-batch
penicillin fermentation open dataset (Goldrick et al., 2019, CC BY 4.0,
DOI: 10.17632/pdnjz7zz5x.1) into structured CPV, Golden Batch, and
Multivariate SPC (PCA Hotelling T2 & SPE) analytics for Batch Health.
"""

import csv
import glob
import json
import math
import os
from collections import defaultdict
from pathlib import Path

RAW_DIR = Path("/home/antigravity/data/raw")
OUT_DIR = Path("/home/antigravity/data/processed")
BATCHES_DIR = OUT_DIR / "batches"

# 2-hour progression grid from 0h to 240h (121 slices)
GRID_STEP = 2.0
GRID_MAX = 240.0
GRID_TIMES = [round(i * GRID_STEP, 1) for i in range(int(GRID_MAX / GRID_STEP) + 1)]

ONLINE_VARS = [
    ("penicillin", "Penicillin Titer (P)", "g/L", "CQA", 13, lambda x: x),
    ("do2", "Dissolved Oxygen (DO2)", "mg/L", "CPP", 12, lambda x: x),
    ("tempC", "Temperature (T)", "°C", "CPP", 17, lambda x: x - 273.15),
    ("ph", "Broth pH", "pH", "CPP", 16, lambda x: x),
    ("sugarFeed", "Sugar Feed Rate (Fs)", "L/h", "CPP", 3, lambda x: x),
    ("aeration", "Aeration Rate (Fg)", "L/h", "CPP", 1, lambda x: x),
    ("volume", "Vessel Volume (V)", "L", "CPP", 14, lambda x: x),
    ("co2", "Off-Gas CO2", "%", "PAT", 19, lambda x: x),
    ("our", "Oxygen Uptake Rate (OUR)", "g/min", "PAT", 24, lambda x: x),
    ("paaFlow", "PAA Precursor Flow (Fpaa)", "L/h", "CPP", 20, lambda x: x),
    ("substrate", "Substrate Conc. (S)", "g/L", "IPC", 11, lambda x: x),
    ("coolingWater", "Cooling Water Flow (Fc)", "L/h", "Utility", 6, lambda x: x),
    ("cer", "Carbon Evolution Rate (CER)", "g/h", "PAT", 28, lambda x: x),
    ("pressure", "Head Pressure", "bar", "CPP", 9, lambda x: x),
    ("baseFlow", "Base Flow (Fb)", "L/h", "Control", 5, lambda x: x),
    ("acidFlow", "Acid Flow (Fa)", "L/h", "Control", 4, lambda x: x),
]

# 10 online CPPs/PAT sensors used for Multivariate PCA (Hotelling's T2 & SPE)
PCA_VARS = [
    "aeration",
    "sugarFeed",
    "coolingWater",
    "do2",
    "volume",
    "ph",
    "tempC",
    "co2",
    "our",
    "paaFlow",
]
PCA_COMPONENTS = 4

VAR_META = {
    key: {"key": key, "label": label, "unit": unit, "category": cat}
    for key, label, unit, cat, _, _ in ONLINE_VARS
}


def safe_float(val):
    if val is None or val == "":
        return None
    try:
        v = float(val)
        return None if math.isnan(v) or math.isinf(v) else v
    except ValueError:
        return None


def mean(vals):
    return sum(vals) / len(vals) if vals else 0.0


def std(vals, m=None):
    if len(vals) < 2:
        return 0.0
    if m is None:
        m = mean(vals)
    var = sum((x - m) ** 2 for x in vals) / (len(vals) - 1)
    return math.sqrt(max(var, 0.0))


def percentile(sorted_vals, p):
    if not sorted_vals:
        return 0.0
    k = (len(sorted_vals) - 1) * p
    f = math.floor(k)
    c = math.ceil(k)
    if f == c:
        return sorted_vals[int(k)]
    return sorted_vals[f] * (c - k) + sorted_vals[c] * (k - f)


def jacobi_eigen_symmetric(matrix, max_iter=100, tol=1e-10):
    """Pure-Python Jacobi eigenvalue decomposition for small symmetric matrices."""
    n = len(matrix)
    a = [row[:] for row in matrix]
    v = [[1.0 if i == j else 0.0 for j in range(n)] for i in range(n)]
    for _ in range(max_iter):
        # Find largest off-diagonal element
        max_val = 0.0
        p, q = 0, 1
        for i in range(n):
            for j in range(i + 1, n):
                if abs(a[i][j]) > max_val:
                    max_val = abs(a[i][j])
                    p, q = i, j
        if max_val < tol:
            break
        diff = a[q][q] - a[p][p]
        if abs(a[p][q]) < abs(diff) * 1e-36:
            t = a[p][q] / diff
        else:
            phi = diff / (2.0 * a[p][q])
            t = 1.0 / (abs(phi) + math.sqrt(phi * phi + 1.0))
            if phi < 0:
                t = -t
        c = 1.0 / math.sqrt(1.0 + t * t)
        s = t * c
        tau = s / (1.0 + c)
        h = t * a[p][q]
        a[p][p] -= h
        a[q][q] += h
        a[p][q] = 0.0
        a[q][p] = 0.0
        for r in range(n):
            if r != p and r != q:
                g = a[r][p]
                h_val = a[r][q]
                a[r][p] = a[p][r] = g - s * (h_val + g * tau)
                a[r][q] = a[q][r] = h_val + s * (g - h_val * tau)
        for r in range(n):
            g = v[r][p]
            h_val = v[r][q]
            v[r][p] = g - s * (h_val + g * tau)
            v[r][q] = h_val + s * (g - h_val * tau)
    eigenvalues = [a[i][i] for i in range(n)]
    order = sorted(range(n), key=lambda idx: eigenvalues[idx], reverse=True)
    evals = [max(eigenvalues[i], 1e-9) for i in order]
    evecs = [[v[row][i] for i in order] for row in range(n)]
    return evals, evecs


def control_strategy_for(batch_id):
    if 1 <= batch_id <= 30:
        return "Recipe-Driven"
    if 31 <= batch_id <= 60:
        return "Operator-Controlled"
    if 61 <= batch_id <= 90:
        return "Raman PAT / APC"
    return "Fault / Deviation"


def load_all_batches():
    files = sorted(glob.glob(str(RAW_DIR / "*.csv")))
    batches = defaultdict(list)
    global_row_num = 1
    for fpath in files:
        fname = os.path.basename(fpath)
        with open(fpath, newline="") as fh:
            reader = csv.reader(fh)
            _header = next(reader)
            file_row = 2
            for row in reader:
                bid = int(float(row[39]))
                batches[bid].append((file_row, fname, row))
                file_row += 1
                global_row_num += 1
    # Sort each batch chronologically by Time (h)
    for bid in batches:
        batches[bid].sort(key=lambda item: float(item[2][0]))
    return batches


def extract_batch_series(bid, raw_rows):
    """Build 2-hour resampled online telemetry + exact offline lab samples."""
    # Map raw rows to nearest 2-hour grid bucket (keeping exact min/max excursion info)
    buckets = defaultdict(list)
    offline_samples = []
    fault_times = []

    for file_row, fname, row in raw_rows:
        t = float(row[0])
        fault_ref = int(float(row[31]))
        if fault_ref != 0:
            fault_times.append(t)

        # Offline lab assays (recorded sporadically every ~12h)
        p_off = safe_float(row[26])
        x_off = safe_float(row[27])
        paa_off = safe_float(row[21])
        nh3_off = safe_float(row[23])
        visc_off = safe_float(row[30])
        if any(v is not None for v in (p_off, x_off, paa_off, nh3_off, visc_off)):
            offline_samples.append({
                "timeH": round(t, 2),
                "sourceRow": file_row,
                "sourceFile": fname,
                "penicillinOffline": round(p_off, 3) if p_off is not None else None,
                "biomassOffline": round(x_off, 3) if x_off is not None else None,
                "paaOffline": round(paa_off, 2) if paa_off is not None else None,
                "nh3Offline": round(nh3_off, 2) if nh3_off is not None else None,
                "viscosityOffline": round(visc_off, 2) if visc_off is not None else None,
            })

        # Assign to nearest 2-hour grid index
        g = round(round(t / GRID_STEP) * GRID_STEP, 1)
        if g <= GRID_MAX:
            buckets[g].append((file_row, t, row, fault_ref))

    series = []
    for g in GRID_TIMES:
        items = buckets.get(g)
        if not items:
            continue
        # Pick the point closest to g for snapshot fidelity, and track row range
        closest = min(items, key=lambda it: abs(it[1] - g))
        row_start = min(it[0] for it in items)
        row_end = max(it[0] for it in items)
        any_fault = 1 if any(it[3] != 0 for it in items) else 0
        pt = {
            "timeH": g,
            "actualTimeH": round(closest[1], 2),
            "sourceRow": closest[0],
            "sourceRowRange": [row_start, row_end],
            "faultRef": any_fault,
        }
        for key, _label, _unit, _cat, col_idx, transform in ONLINE_VARS:
            val = safe_float(closest[2][col_idx])
            pt[key] = round(transform(val), 4) if val is not None else None
        series.append(pt)

    # Raw extreme values for accurate KPI summary
    last_row = raw_rows[-1][2]
    duration_h = round(float(last_row[0]), 1)
    final_p = round(float(last_row[13]), 3)
    peak_p = round(max(float(r[2][13]) for r in raw_rows), 3)
    final_vol = round(float(last_row[14]), 1)
    total_pen_kg = round(final_p * final_vol / 1000.0, 2)
    temps = [float(r[2][17]) - 273.15 for r in raw_rows]
    phs = [float(r[2][16]) for r in raw_rows]
    dos = [float(r[2][12]) for r in raw_rows]
    airs = [float(r[2][1]) for r in raw_rows]
    sugars = [float(r[2][3]) for r in raw_rows]
    biomass_vals = [s["biomassOffline"] for s in offline_samples if s["biomassOffline"] is not None]
    visc_vals = [s["viscosityOffline"] for s in offline_samples if s["viscosityOffline"] is not None]

    meta = {
        "batchId": bid,
        "batchCode": f"B{bid:03d}",
        "controlStrategy": control_strategy_for(bid),
        "dataSplit": raw_rows[0][2][40],
        "sourceFile": raw_rows[0][1],
        "rawSampleCount": len(raw_rows),
        "durationH": duration_h,
        "finalTiterGL": final_p,
        "peakTiterGL": peak_p,
        "finalVolumeL": final_vol,
        "totalPenicillinKg": total_pen_kg,
        "productivityGLH": round(final_p / duration_h, 4) if duration_h > 0 else 0.0,
        "peakBiomassGL": round(max(biomass_vals), 2) if biomass_vals else None,
        "maxViscosityCP": round(max(visc_vals), 2) if visc_vals else None,
        "meanTempC": round(mean(temps), 2),
        "minTempC": round(min(temps), 2),
        "maxTempC": round(max(temps), 2),
        "meanPh": round(mean(phs), 3),
        "minPh": round(min(phs), 3),
        "maxPh": round(max(phs), 3),
        "minDoMgL": round(min(dos), 2),
        "meanDoMgL": round(mean(dos), 2),
        "meanAeration": round(mean(airs), 2),
        "minAeration": round(min(airs), 2),
        "meanSugarFeed": round(mean(sugars), 2),
        "faultActive": len(fault_times) > 0,
        "faultWindow": [round(min(fault_times), 1), round(max(fault_times), 1)] if fault_times else None,
    }
    return meta, series, offline_samples


def build_golden_envelope(all_series, ref_ids):
    """Compute time-aligned Golden Batch mean, SD, ±2σ, ±3σ, and quantiles."""
    by_time = {t: {key: [] for key, *_ in ONLINE_VARS} for t in GRID_TIMES}
    for bid in ref_ids:
        for pt in all_series[bid]:
            t = pt["timeH"]
            for key, *_ in ONLINE_VARS:
                v = pt.get(key)
                if v is not None:
                    by_time[t][key].append(v)

    envelope = []
    for t in GRID_TIMES:
        # Only include timestamps supported by at least 5 reference batches
        n_ref = len(by_time[t]["penicillin"])
        if n_ref < 5:
            continue
        entry = {"timeH": t, "nRef": n_ref}
        for key, *_ in ONLINE_VARS:
            vals = sorted(by_time[t][key])
            m = mean(vals)
            s = std(vals, m)
            entry[key] = {
                "mean": round(m, 4),
                "std": round(s, 4),
                "p10": round(percentile(vals, 0.10), 4),
                "p50": round(percentile(vals, 0.50), 4),
                "p90": round(percentile(vals, 0.90), 4),
                "lcl2": round(m - 2.0 * s, 4),
                "ucl2": round(m + 2.0 * s, 4),
                "lcl3": round(m - 3.0 * s, 4),
                "ucl3": round(m + 3.0 * s, 4),
            }
        envelope.append(entry)
    return envelope


def fit_and_score_mspc(all_series, ref_ids):
    """
    Fit batch-wise time-indexed Multivariate PCA (Hotelling's T2 & SPE/Q-stat)
    on reference normal batches, and score all 100 batches at every time slice.
    """
    p = len(PCA_VARS)
    k = PCA_COMPONENTS

    # Collect reference observations per time slice
    ref_by_t = defaultdict(list)
    for bid in ref_ids:
        for pt in all_series[bid]:
            vec = [pt.get(v) for v in PCA_VARS]
            if all(x is not None for x in vec):
                ref_by_t[pt["timeH"]].append(vec)

    # Physical sensor noise / deadband floors so fixed-setpoint CPPs (e.g., Fg, Fs)
    # highlight true excursions without numerically zeroing out cascading variables
    SENSOR_FLOORS = {
        "aeration": 1.5,      # L/h
        "sugarFeed": 2.5,     # L/h
        "coolingWater": 5.0,  # L/h
        "do2": 0.35,          # mg/L
        "volume": 600.0,      # L
        "ph": 0.04,           # pH units
        "tempC": 0.15,        # °C
        "co2": 0.08,          # %
        "our": 0.12,          # g/min
        "paaFlow": 0.35,      # L/h
    }

    # Fit per-slice standardization + pooled correlation PCA (stable across time)
    slice_stats = {}
    pooled_z = []
    for t, rows in ref_by_t.items():
        if len(rows) < 8:
            continue
        means = [mean([r[j] for r in rows]) for j in range(p)]
        stds = [
            max(std([r[j] for r in rows], means[j]), SENSOR_FLOORS.get(PCA_VARS[j], 0.05))
            for j in range(p)
        ]
        slice_stats[t] = (means, stds)
        for r in rows:
            z = [(r[j] - means[j]) / stds[j] for j in range(p)]
            # Clamp extreme reference outliers during PCA covariance estimation
            z = [max(-5.0, min(5.0, x)) for x in z]
            pooled_z.append(z)

    # Covariance matrix of standardized variables
    n_obs = len(pooled_z)
    cov = [[0.0] * p for _ in range(p)]
    for z in pooled_z:
        for i in range(p):
            zi = z[i]
            for j in range(i, p):
                cov[i][j] += zi * z[j]
    for i in range(p):
        for j in range(i, p):
            cov[i][j] /= max(n_obs - 1, 1)
            cov[j][i] = cov[i][j]

    evals, evecs = jacobi_eigen_symmetric(cov)
    total_var = sum(evals)
    explained_ratio = [round(ev / total_var, 4) for ev in evals[:k]]
    loadings = [[evecs[row][comp] for comp in range(k)] for row in range(p)]
    top_evals = evals[:k]

    def score_z(z):
        # Project onto top k PCs
        scores = [sum(z[i] * loadings[i][c] for i in range(p)) for c in range(k)]
        t2 = sum((scores[c] ** 2) / top_evals[c] for c in range(k))
        # Reconstruct and compute SPE (Q-statistic) & per-variable residuals
        recon = [sum(scores[c] * loadings[i][c] for c in range(k)) for i in range(p)]
        res_sq = [(z[i] - recon[i]) ** 2 for i in range(p)]
        spe = sum(res_sq)
        # Combined variable fault contribution (standardized squared deviation + SPE residual)
        contrib = [0.5 * (z[i] ** 2) + 0.5 * res_sq[i] for i in range(p)]
        return t2, spe, contrib

    # Calibrate empirical 95% (warning) and 99% (action) limits on reference batches
    ref_t2 = []
    ref_spe = []
    for z in pooled_z:
        t2, spe, _ = score_z(z)
        ref_t2.append(t2)
        ref_spe.append(spe)
    ref_t2.sort()
    ref_spe.sort()

    limits = {
        "t2Warning95": round(percentile(ref_t2, 0.95), 2),
        "t2Action99": round(percentile(ref_t2, 0.99), 2),
        "speWarning95": round(percentile(ref_spe, 0.95), 2),
        "speAction99": round(percentile(ref_spe, 0.99), 2),
        "explainedVariance": explained_ratio,
        "cumulativeVariance": round(sum(explained_ratio), 4),
        "pcaVariables": PCA_VARS,
    }

    # Score every batch at every time point
    batch_mspc_summary = {}
    valid_times = sorted(slice_stats.keys())

    for bid, series in all_series.items():
        t2_list = []
        spe_list = []
        t2_alarms = 0
        spe_alarms = 0
        env_breaches = 0
        peak_anomaly_score = -1.0
        peak_anomaly_time = None
        peak_contribs = None
        agg_contribs = [0.0] * p
        alarm_points = 0

        for pt in series:
            t = pt["timeH"]
            ref_t = t if t in slice_stats else min(valid_times, key=lambda vt: abs(vt - t))
            means, stds = slice_stats[ref_t]
            vec = [pt.get(v) for v in PCA_VARS]
            if any(x is None for x in vec):
                pt["t2"] = 0.0
                pt["spe"] = 0.0
                pt["maxZ"] = 0.0
                continue
            z = [(vec[j] - means[j]) / stds[j] for j in range(p)]
            t2, spe, contrib = score_z(z)
            # Cap display spikes gently only if numerical blowup, keeping true magnitude visible
            t2_r = round(min(t2, 999.0), 2)
            spe_r = round(min(spe, 999.0), 2)
            max_z = round(max(abs(x) for x in z), 2)

            pt["t2"] = t2_r
            pt["spe"] = spe_r
            pt["maxZ"] = max_z

            t2_list.append(t2_r)
            spe_list.append(spe_r)

            is_t2_alarm = t2_r > limits["t2Action99"]
            is_spe_alarm = spe_r > limits["speAction99"]
            if is_t2_alarm:
                t2_alarms += 1
            if is_spe_alarm:
                spe_alarms += 1
            if max_z > 3.0:
                env_breaches += 1

            combined = (t2_r / max(limits["t2Action99"], 1.0)) + (spe_r / max(limits["speAction99"], 1.0))
            if is_t2_alarm or is_spe_alarm or max_z > 3.0:
                alarm_points += 1
                for j in range(p):
                    agg_contribs[j] += contrib[j]
            if combined > peak_anomaly_score:
                peak_anomaly_score = combined
                peak_anomaly_time = t
                peak_contribs = (contrib, z)

        # Normalize contributor percentages
        source_contrib = agg_contribs if sum(agg_contribs) > 0 else (peak_contribs[0] if peak_contribs else [1.0] * p)
        tot_c = sum(source_contrib) or 1.0
        peak_z_vec = peak_contribs[1] if peak_contribs else [0.0] * p
        contributors = sorted(
            [
                {
                    "variable": PCA_VARS[j],
                    "label": VAR_META[PCA_VARS[j]]["label"],
                    "unit": VAR_META[PCA_VARS[j]]["unit"],
                    "sharePct": round(100.0 * source_contrib[j] / tot_c, 1),
                    "peakZ": round(peak_z_vec[j], 2),
                }
                for j in range(p)
            ],
            key=lambda item: item["sharePct"],
            reverse=True,
        )

        # Classify overall cGMP batch status
        n_pts = max(len(series), 1)
        out_pct = round(100.0 * env_breaches / n_pts, 1)
        max_t2 = round(max(t2_list), 2) if t2_list else 0.0
        max_spe = round(max(spe_list), 2) if spe_list else 0.0

        batch_mspc_summary[bid] = {
            "maxT2": max_t2,
            "meanT2": round(mean(t2_list), 2),
            "maxSpe": max_spe,
            "meanSpe": round(mean(spe_list), 2),
            "t2AlarmCount": t2_alarms,
            "speAlarmCount": spe_alarms,
            "outOfEnvelopePct": out_pct,
            "peakAnomalyTimeH": peak_anomaly_time,
            "contributors": contributors,
        }

    return limits, batch_mspc_summary


def compute_capability(values, lsl=None, usl=None):
    """Compute Cp, Cpk, Pp, Ppk, mean, SD, and % in-spec for Stage 3 CPV."""
    n = len(values)
    if n < 2:
        return {}
    m = mean(values)
    s_overall = std(values, m)
    # Within-subgroup (moving range) sigma estimate: MR_bar / d2 (d2 = 1.128 for n=2)
    mrs = [abs(values[i] - values[i - 1]) for i in range(1, n)]
    mr_bar = mean(mrs) if mrs else s_overall * 1.128
    s_within = max(mr_bar / 1.128, 1e-6)
    s_overall = max(s_overall, 1e-6)

    def idx(s):
        cp = (usl - lsl) / (6.0 * s) if (lsl is not None and usl is not None) else None
        cpu = (usl - m) / (3.0 * s) if usl is not None else None
        cpl = (m - lsl) / (3.0 * s) if lsl is not None else None
        if cpu is not None and cpl is not None:
            cpk = min(cpu, cpl)
        else:
            cpk = cpu if cpu is not None else cpl
        return (
            round(cp, 2) if cp is not None else None,
            round(cpk, 2) if cpk is not None else None,
        )

    cp, cpk = idx(s_within)
    pp, ppk = idx(s_overall)
    in_spec = sum(
        1 for v in values
        if (lsl is None or v >= lsl) and (usl is None or v <= usl)
    )
    return {
        "n": n,
        "mean": round(m, 3),
        "std": round(s_overall, 3),
        "sigmaWithin": round(s_within, 3),
        "min": round(min(values), 3),
        "max": round(max(values), 3),
        "lsl": lsl,
        "usl": usl,
        "ucl3": round(m + 3.0 * s_within, 3),
        "lcl3": round(m - 3.0 * s_within, 3),
        "cp": cp,
        "cpk": cpk,
        "pp": pp,
        "ppk": ppk,
        "inSpecPct": round(100.0 * in_spec / n, 1),
    }


def detect_nelson_rules(values, center, sigma):
    """Flag Western Electric / Nelson SPC run-rule violations on I-chart."""
    flags = []
    if sigma <= 1e-9:
        return flags
    for i, v in enumerate(values):
        z = (v - center) / sigma
        reasons = []
        if abs(z) > 3.0:
            reasons.append("Rule 1: Beyond ±3σ control limit")
        if i >= 2:
            window = [(values[j] - center) / sigma for j in range(i - 2, i + 1)]
            if sum(1 for w in window if w > 2.0) >= 2 or sum(1 for w in window if w < -2.0) >= 2:
                reasons.append("Rule 2: 2 of 3 points beyond ±2σ (same side)")
        if i >= 6:
            win7 = [values[j] - center for j in range(i - 6, i + 1)]
            if all(w > 0 for w in win7) or all(w < 0 for w in win7):
                reasons.append("Rule 4: 7 consecutive points on one side of mean")
        if reasons:
            flags.append({"index": i, "z": round(z, 2), "reasons": reasons})
    return flags


def classify_fault_signature(meta, mspc):
    """Derive a concise engineering diagnostic label from observed sensor excursions."""
    if not meta["faultActive"] and mspc["t2AlarmCount"] < 5 and mspc["speAlarmCount"] < 5 and meta["finalTiterGL"] >= 20.0:
        return "In-Control Nominal Operation"
    if not meta["faultActive"] and meta["finalTiterGL"] < 20.0:
        return "Sub-Spec Yield / Recipe-Operator Variability"

    findings = []
    if meta["minAeration"] <= 22.0 or meta["minDoMgL"] < 8.0:
        findings.append("Aeration Drop & Dissolved Oxygen Depletion")
    if meta["minPh"] < 6.15:
        findings.append("Acidic pH Excursion (Acid/Base Loop Fault)")
    if meta["maxTempC"] > 27.0:
        findings.append("Thermal Excursion (Cooling Water Jacket Fault)")
    if not findings:
        top = mspc["contributors"][0]["label"] if mspc["contributors"] else "Process Sensor"
        findings.append(f"Process / Feed Disturbance ({top})")
    return " + ".join(findings)


def main():
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    BATCHES_DIR.mkdir(parents=True, exist_ok=True)

    print("1. Loading raw IndPenSim 100-batch dataset...")
    raw_batches = load_all_batches()
    print(f"   Loaded {len(raw_batches)} batches.")

    all_meta = {}
    all_series = {}
    all_offline = {}

    for bid in sorted(raw_batches.keys()):
        meta, series, offline = extract_batch_series(bid, raw_batches[bid])
        all_meta[bid] = meta
        all_series[bid] = series
        all_offline[bid] = offline

    print("2. Computing Golden Batch Envelopes (Raman PAT B061-B090 & All-Normal B001-B090)...")
    golden_raman = build_golden_envelope(all_series, list(range(61, 91)))
    golden_all = build_golden_envelope(all_series, list(range(1, 91)))

    print("3. Fitting Multivariate PCA MSPC (Hotelling's T2 & SPE) on Raman PAT Golden Reference...")
    mspc_limits, mspc_by_batch = fit_and_score_mspc(all_series, list(range(61, 91)))

    print("4. Merging summaries, fault diagnostics, and Stage 3 CPV capability metrics...")
    batches_summary = []
    for bid in sorted(all_meta.keys()):
        meta = all_meta[bid]
        mspc = mspc_by_batch[bid]
        merged = {**meta, **mspc}
        merged["diagnosticLabel"] = classify_fault_signature(meta, mspc)

        # Quality Disposition badge (cGMP QA / MSAT terminology)
        if meta["faultActive"] or meta["finalTiterGL"] < 15.0:
            merged["status"] = "Deviation"
        elif meta["finalTiterGL"] < 20.0 or mspc["t2AlarmCount"] >= 8 or mspc["speAlarmCount"] >= 8:
            merged["status"] = "Alert"
        else:
            merged["status"] = "In-Control"

        batches_summary.append(merged)

        # Write individual batch file
        batch_payload = {
            "meta": merged,
            "series": all_series[bid],
            "offline": all_offline[bid],
        }
        with open(BATCHES_DIR / f"B{bid:03d}.json", "w") as bf:
            json.dump(batch_payload, bf, separators=(",", ":"))

    # Stage 3 CPV breakdown by control strategy
    regimes = {
        "All Normal (B001-B090)": [b for b in batches_summary if b["batchId"] <= 90],
        "Recipe-Driven (B001-B030)": [b for b in batches_summary if 1 <= b["batchId"] <= 30],
        "Operator-Controlled (B031-B060)": [b for b in batches_summary if 31 <= b["batchId"] <= 60],
        "Raman PAT / APC (B061-B090)": [b for b in batches_summary if 61 <= b["batchId"] <= 90],
        "Fault / Deviation (B091-B100)": [b for b in batches_summary if 91 <= b["batchId"] <= 100],
    }

    cpv_by_regime = {}
    for name, grp in regimes.items():
        titers = [b["finalTiterGL"] for b in grp]
        yields_kg = [b["totalPenicillinKg"] for b in grp]
        durs = [b["durationH"] for b in grp]
        mean_temps = [b["meanTempC"] for b in grp]
        mean_phs = [b["meanPh"] for b in grp]
        titer_cap = compute_capability(titers, lsl=20.0, usl=38.0)
        cpv_by_regime[name] = {
            "count": len(grp),
            "titer": titer_cap,
            "yieldKg": compute_capability(yields_kg, lsl=1800.0, usl=3600.0),
            "durationH": compute_capability(durs, lsl=200.0, usl=250.0),
            "temperatureC": compute_capability(mean_temps, lsl=24.0, usl=26.0),
            "ph": compute_capability(mean_phs, lsl=6.30, usl=6.70),
            "deviationCount": sum(1 for b in grp if b["status"] == "Deviation"),
            "alertCount": sum(1 for b in grp if b["status"] == "Alert"),
            "inControlCount": sum(1 for b in grp if b["status"] == "In-Control"),
        }

    # Campaign-level I-chart Nelson rules across all 100 batches calibrated to Raman PAT center/sigma
    raman_cap = cpv_by_regime["Raman PAT / APC (B061-B090)"]["titer"]
    all_titers = [b["finalTiterGL"] for b in batches_summary]
    nelson_flags = detect_nelson_rules(all_titers, raman_cap["mean"], raman_cap["sigmaWithin"])
    nelson_by_batch = {batches_summary[f["index"]]["batchCode"]: f for f in nelson_flags}

    dataset_info = {
        "name": "IndPenSim V3.1 — Industrial-Scale Fed-Batch Penicillin Fermentation",
        "doi": "10.17632/pdnjz7zz5x.1",
        "citation": "Goldrick, S., Duran-Villalobos, C. A., Jankauskas, K., Lovett, D., Farid, S. S., & Lennox, B. (2019). Modern day monitoring and control challenges outlined on an industrial-scale benchmark fermentation process. Computers & Chemical Engineering, 130, 106471.",
        "license": "CC BY 4.0",
        "bioreactorScaleL": 100000,
        "organism": "Penicillium chrysogenum",
        "totalBatches": len(batches_summary),
        "totalRawSamples": sum(b["rawSampleCount"] for b in batches_summary),
        "samplingResolutionH": 0.2,
        "gridResolutionH": GRID_STEP,
        "variables": list(VAR_META.values()),
    }

    with open(OUT_DIR / "golden_envelope.json", "w") as gf:
        json.dump(
            {
                "ramanPat": golden_raman,
                "allNormal": golden_all,
                "mspcLimits": mspc_limits,
            },
            gf,
            separators=(",", ":"),
        )

    with open(OUT_DIR / "cpv_overview.json", "w") as cf:
        json.dump(
            {
                "dataset": dataset_info,
                "mspcLimits": mspc_limits,
                "cpvByRegime": cpv_by_regime,
                "nelsonFlags": nelson_by_batch,
                "batches": batches_summary,
            },
            cf,
            separators=(",", ":"),
        )

    print("5. Done! Summary verification:")
    for k_name, vals in cpv_by_regime.items():
        t = vals["titer"]
        print(f"   {k_name:32s} | Mean={t['mean']:5.2f} g/L | SD={t['std']:4.2f} | Cpk={str(t['cpk']):>5s} | Ppk={str(t['ppk']):>5s} | InSpec={t['inSpecPct']:5.1f}%")
    print(f"   MSPC PCA cumulative variance (4 PCs): {mspc_limits['cumulativeVariance']*100:.1f}%")
    print(f"   Limits: T2_95={mspc_limits['t2Warning95']}, T2_99={mspc_limits['t2Action99']}, SPE_95={mspc_limits['speWarning95']}, SPE_99={mspc_limits['speAction99']}")


if __name__ == "__main__":
    main()
