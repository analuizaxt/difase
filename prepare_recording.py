#!/usr/bin/env python3
"""Package one CHB-MIT seizure excerpt for the static DIFASE EEG Data Explorer.

Everything the website shows is computed here, offline, so the browser only draws:

* the 18 bipolar channels used by the research pipeline (selected by name);
* zero-phase Butterworth band-pass 0.5-100 Hz (order 4) on the WHOLE EDF file. The
  research pipeline stops at 45 Hz; the website keeps up to 100 Hz so the fast ictal
  activity stays visible;
* a zero-phase 1 Hz-wide notch at the 60 Hz mains line and narrow (0.15 Hz) notches at
  the lines of the non-physiological 4 Hz instrumentation comb that are prominent in the
  chosen file (chb01_03: 16, 32, 44, 48, 64, 76, 80, 96, 112 Hz; median prominence
  7-21 dB above the neighbouring spectrum);
* one pre-filtered copy per frequency band (delta ... high gamma), each filtered on the
  whole file before the excerpt is cut (no edge transients inside the excerpt);
  low bands are stored at a reduced sample rate that still oversamples them;
* Welch PSD, relative band power and spectral centroid per channel and per period
  (before onset / seizure / after seizure / whole excerpt).

Signals are kept in microvolts (no z-score) and stored as little-endian int16 with one
scale factor per band. A base64 JS copy of every file is also written so that
index.html still works when opened directly from disk (file://).

Usage (numpy + scipy required):
    python prepare_recording.py --edf /path/chb01/chb01_03.edf \
        --onset 2996 --offset 3036 --before 300 --after 260 --out data/chbmit
"""
from __future__ import annotations

import argparse
import base64
import json
from pathlib import Path

import numpy as np
from scipy.signal import butter, filtfilt, iirnotch, sosfiltfilt, welch

CHANNELS = ["FP1-F7", "F7-T7", "T7-P7", "P7-O1", "FP1-F3", "F3-C3", "C3-P3", "P3-O1",
            "FP2-F4", "F4-C4", "C4-P4", "P4-O2", "FP2-F8", "F8-T8", "T8-P8", "P8-O2",
            "FZ-CZ", "CZ-PZ"]
ALIASES = {"T3": "T7", "T4": "T8", "T5": "P7", "T6": "P8"}
BROADBAND = (0.5, 100.0)
MAINS_HZ = 60.0
# Comb lines with median prominence > 7 dB in chb01_03 (Welch, 0.0625 Hz); see --comb.
COMB_HZ = (16.0, 32.0, 44.0, 48.0, 64.0, 76.0, 80.0, 96.0, 112.0)
# name: (low Hz, high Hz, stored sample rate Hz). Stored rate >= 2.5x the upper edge.
BANDS = {
    "broad": (0.5, 100.0, 256),
    "delta": (0.5, 4.0, 64),
    "theta": (4.0, 8.0, 64),
    "alpha": (8.0, 13.0, 64),
    "beta": (13.0, 30.0, 128),
    "low_gamma": (30.0, 45.0, 128),
    "high_gamma": (45.0, 100.0, 256),
}
SPECTRAL_BANDS = {k: v[:2] for k, v in BANDS.items() if k != "broad"}


def normalize(label: str) -> str:
    parts = label.strip().upper().split("-")
    return "-".join(ALIASES.get(p, p) for p in parts)


def read_edf(path: Path, wanted: list[str]) -> tuple[np.ndarray, float]:
    """Minimal EDF reader: ``(signal[C, N] in uV, fs)`` with channels picked by name."""
    raw = path.read_bytes()
    n_header = int(raw[184:192])
    n_records = int(raw[236:244])
    n_signals = int(raw[252:256])
    record_s = float(raw[244:252])

    def field(offset: int, width: int) -> list[str]:
        start = 256 + offset * n_signals
        return [raw[start + i * width:start + (i + 1) * width].decode("ascii").strip()
                for i in range(n_signals)]

    labels = field(0, 16)
    pmin = np.array(field(104, 8), float)
    pmax = np.array(field(112, 8), float)
    dmin = np.array(field(120, 8), float)
    dmax = np.array(field(128, 8), float)
    spr = np.array(field(216, 8), int)
    names = [normalize(x) for x in labels]
    index = []
    for ch in wanted:  # first occurrence of a duplicated label, as in the research pipeline
        if ch not in names:
            raise ValueError(f"{path.name}: channel {ch} missing ({labels})")
        index.append(names.index(ch))
    per_record = {spr[i] for i in index}
    if len(per_record) != 1:
        raise ValueError("selected channels have different sampling rates")
    per_record = per_record.pop()
    data = np.frombuffer(raw, "<i2", offset=n_header).reshape(n_records, spr.sum())
    starts = np.concatenate(([0], np.cumsum(spr)))
    out = np.empty((len(index), n_records * per_record), np.float64)
    for row, i in enumerate(index):
        gain = (pmax[i] - pmin[i]) / (dmax[i] - dmin[i])
        out[row] = (data[:, starts[i]:starts[i] + per_record] * gain
                    + pmin[i] - dmin[i] * gain).reshape(-1)
    return out, per_record / record_s


def bandpass(x: np.ndarray, fs: float, lo: float, hi: float) -> np.ndarray:
    sos = butter(4, [lo, hi], btype="bandpass", fs=fs, output="sos")
    return sosfiltfilt(sos, x, axis=-1)


def remove_lines(x: np.ndarray, fs: float, lines: tuple[float, ...], mains: float | None) -> np.ndarray:
    notches = [(f0, 0.15) for f0 in lines if f0 < fs / 2] + ([(mains, 1.0)] if mains else [])
    for f0, width in notches:  # -3 dB width in Hz
        b, a = iirnotch(f0, Q=f0 / width, fs=fs)
        x = filtfilt(b, a, x, axis=-1)
    return x


def spectral_summary(x: np.ndarray, fs: float) -> tuple[np.ndarray, dict]:
    nper = int(min(x.shape[1], 4 * fs))
    f, pxx = welch(x, fs=fs, nperseg=nper, noverlap=nper // 2, axis=-1)
    keep = f <= BROADBAND[1]
    in_band = (f >= BROADBAND[0]) & keep
    total = np.trapezoid(pxx[:, in_band], f[in_band], axis=-1)
    summary = {"centroid_hz": np.trapezoid(pxx[:, in_band] * f[in_band], f[in_band], axis=-1) / total,
               "rms_uv": np.sqrt(np.mean(x ** 2, axis=-1))}
    for name, (lo, hi) in SPECTRAL_BANDS.items():
        m = (f >= lo) & (f <= hi)
        summary[name] = 100 * np.trapezoid(pxx[:, m], f[m], axis=-1) / total
    return f[keep], {"log10_psd": np.log10(pxx[:, keep] + 1e-12), **summary}


def js_payload(var: str, key: str, blob: bytes) -> str:
    return (f"window.{var}=window.{var}||{{}};"
            f"window.{var}[{json.dumps(key)}]={json.dumps(base64.b64encode(blob).decode())};\n")


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--edf", type=Path, required=True)
    p.add_argument("--onset", type=float, required=True, help="Seizure onset, s from file start")
    p.add_argument("--offset", type=float, required=True, help="Seizure end, s from file start")
    p.add_argument("--before", type=float, default=300, help="Seconds kept before onset")
    p.add_argument("--after", type=float, default=260, help="Seconds kept after seizure end")
    p.add_argument("--out", type=Path, default=Path("data/chbmit"))
    p.add_argument("--comb", type=float, nargs="*", default=list(COMB_HZ),
                   help="Instrumentation lines to notch, Hz (pass nothing to disable)")
    p.add_argument("--mains", type=float, default=MAINS_HZ, help="Mains frequency to notch, Hz (0 disables)")
    a = p.parse_args()

    raw, fs = read_edf(a.edf, CHANNELS)
    clean = remove_lines(bandpass(raw, fs, *BROADBAND), fs, tuple(a.comb), a.mains or None)
    i0 = int(round((a.onset - a.before) * fs))
    i1 = int(round((a.offset + a.after) * fs))
    if i0 < 10 * fs or i1 > raw.shape[1] - 10 * fs:
        raise ValueError("excerpt must stay at least 10 s away from the file edges")
    duration = (i1 - i0) / fs
    onset, offset = a.before, a.before + (a.offset - a.onset)
    a.out.mkdir(parents=True, exist_ok=True)

    bands = {}
    inline = ""
    before = slice(0, int(onset * fs))
    for name, (lo, hi, rate) in BANDS.items():
        x = clean if name == "broad" else bandpass(clean, fs, lo, hi)
        x = x[:, i0:i1]
        step = int(fs // rate)
        x = x[:, ::step]  # band-limited well below rate/2, so decimation does not alias
        lsb = float(np.abs(x).max() / 32000)
        q = np.round(x / lsb).astype("<i2")
        blob = np.ascontiguousarray(q.T).tobytes()  # interleaved: samples x channels
        (a.out / f"{name}.i16").write_bytes(blob)
        inline_name = f"{name}.js"
        (a.out / inline_name).write_text(js_payload("DIFASE_EEG_BANDS", name, blob), encoding="ascii")
        ref = np.abs(x)
        bands[name] = {
            "range_hz": [lo, hi], "sample_rate_hz": rate, "n_samples": int(x.shape[1]),
            "file": f"{name}.i16", "inline": inline_name, "lsb_uv": lsb,
            # Half-row display amplitude: 99th percentile of |x| over the whole excerpt
            # (median channel), so the seizure fits and the pre-onset period stays visible.
            "display_uv": float(np.median(np.percentile(ref, 99, axis=1))),
        }

    excerpt = clean[:, i0:i1]
    periods = {"before": [0.0, onset], "seizure": [onset, offset], "after": [offset, duration],
               "whole": [0.0, duration]}
    spectra, features = {}, {}
    freqs = None
    for key, (t0, t1) in periods.items():
        f, s = spectral_summary(excerpt[:, int(t0 * fs):int(t1 * fs)], fs)
        freqs = f
        spectra[key] = {ch: np.round(s["log10_psd"][j], 4).tolist() for j, ch in enumerate(CHANNELS)}
        features[key] = {ch: {k: round(float(v[j]), 3) for k, v in s.items() if k != "log10_psd"}
                         for j, ch in enumerate(CHANNELS)}

    manifest = {
        "schema_version": 2,
        "title": "CHB-MIT reference seizure",
        "source_dataset": "CHB-MIT Scalp EEG Database v1.0.0 (PhysioNet)",
        "source_url": "https://physionet.org/content/chbmit/1.0.0/",
        "license": "Open Data Commons Attribution License v1.0",
        "subject": a.edf.stem.split("_")[0],
        "record": a.edf.name,
        "excerpt_in_file_s": [round(i0 / fs, 3), round(i1 / fs, 3)],
        "duration_s": duration,
        "sample_rate_hz": fs,
        "n_channels": len(CHANNELS),
        "channels": CHANNELS,
        "montage": "Bipolar longitudinal (international 10-20 system)",
        "unit": "µV",
        "storage": "int16_le_interleaved_samples_x_channels; value_uv = int16 * lsb_uv",
        "preprocessing": [
            "18 bipolar channels selected by name",
            "Zero-phase Butterworth band-pass 0.5–100 Hz (order 4) on the whole 1-h file",
            (f"Zero-phase notch at {a.mains:g} Hz mains" if a.mains else "No mains notch"),
            ("Narrow zero-phase notches at instrumentation lines ("
             + ", ".join(f"{f:g}" for f in a.comb) + " Hz)") if a.comb else "No comb notches",
            "Each frequency band pre-filtered offline (zero-phase, order 4) on the whole file",
            "Amplitudes kept in microvolts; no normalization",
        ],
        "events": [{"type": "ictal", "start_s": onset, "end_s": offset,
                    "source": f"CHB-MIT expert annotation: {a.onset:g}–{a.offset:g} s in {a.edf.name}"}],
        "periods": periods,
        "bands": bands,
        "spectra": {"freqs_hz": np.round(freqs, 3).tolist(), "log10_psd_uv2_per_hz": spectra},
        "features": features,
    }
    text = json.dumps(manifest, ensure_ascii=False, separators=(",", ":"))
    (a.out / "manifest.json").write_text(text, encoding="utf-8")
    (a.out / "manifest.js").write_text(f"window.DIFASE_EEG_MANIFEST={text};\n", encoding="utf-8")
    print(f"{a.edf.name}: excerpt {i0 / fs:g}-{i1 / fs:g} s ({duration:g} s), seizure {onset:g}-{offset:g} s")
    for name, b in bands.items():
        print(f"  {name:9s} {b['sample_rate_hz']:3d} Hz  lsb {b['lsb_uv']:.4f} uV  display {b['display_uv']:.1f} uV")


if __name__ == "__main__":
    main()
