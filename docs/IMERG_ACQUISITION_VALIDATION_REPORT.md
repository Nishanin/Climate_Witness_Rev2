# CLIMORA — NASA GPM IMERG Final Run V07B Post-Acquisition Validation Report

**Validation Execution Timestamp:** 2026-10-26T08:54:36.827Z (Local: Mon Oct 26 2026 14:24:36 GMT+0530 (India Standard Time))  
**Manifest Path:** `D:\Climate_Witness_Rev2\data\raw\nasa_gpm_imerg\manifest_20240722_20240726.json`  
**Overall Validation Status:** **`PASS`**  

---

## 1. Executive Summary

This read-only audit independently validates the acquisition artifacts for the NASA GPM IMERG Final Run V07B precipitation dataset covering the 5-day target period (22–26 July 2024 UTC).

- **Target Acquisition Period:** 2024-07-22 00:00:00 UTC through 2024-07-26 23:59:59 UTC
- **Product Identifier:** `GPM_3IMERGHH` (Algorithm 3IMERGHH, DOI: `10.5067/GPM/IMERG/3B-HH/07`)
- **Product Version:** `V07B` (Final Run with ~3.5-month GPCC gauge calibration)
- **Expected Half-Hourly Intervals:** 240 (48 slots/day × 5 days)
- **Observed Unique Intervals:** 240
- **Missing Intervals:** 0
- **Duplicate Intervals:** 0
- **Pre-Existing Baseline Granules Preserved:** 7 / 7 (100% Cryptographically Identical)
- **Newly Acquired Granules Verified:** 233 / 233 (100% Cryptographically Matched to Acquisition Manifest)
- **Total Intact Granules on Disk:** 240 / 240 (100% Valid HDF5 Magic Signatures and Parsed FileHeaders)

---

## 2. Coverage and Inventory Verification

### Interval Grid Accounting
| Date (UTC) | Day of Year | Expected Intervals | Manifest Entries | Files Present on Disk | Missing Intervals |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **2024-07-22** | 204 | 48 | 48 | 48 | 0 |
| **2024-07-23** | 205 | 48 | 48 | 48 | 0 |
| **2024-07-24** | 206 | 48 | 48 | 48 | 0 |
| **2024-07-25** | 207 | 48 | 48 | 48 | 0 |
| **2024-07-26** | 208 | 48 | 48 | 48 | 0 |
| **TOTAL** | — | **240** | **240** | **240** | **0** |

- **Unexpected Files in Raw Directories:** 0 (None detected)
- **Path Conformance:** All 240 entries correctly conform to the `data/raw/nasa_gpm_imerg/YYYYMMDD/<fileName>` naming and directory specification.

---

## 3. Structural & File Integrity Verification

For all 240 expected granules:
1. **File Existence & Non-Zero Check:** 240 / 240 files exist and are non-empty (sizes range from 7,699,058 B to 8,209,737 B; mean ~8.15 MB).
2. **HDF5 Header Signatures:** 240 / 240 files verify standard HDF5 magic number (`0x89 0x48 0x44 0x46 0x0D 0x0A 0x1A 0x0A`).
3. **Deep Metadata Parsing via WebAssembly HDF5 Engine:**
   - 240 / 240 files successfully opened and parsed.
   - Header `FileHeader` confirms `AlgorithmID=3IMERGHH`, `AlgorithmVersion=3IMERGH_7.0`.
   - Header `DOI` matches `10.5067/GPM/IMERG/3B-HH/07`.
   - Every file's `StartGranuleDateTime` and `StopGranuleDateTime` match the expected half-hour interval exactly.
   - 240 / 240 files declare `EmptyGranule=NOT_EMPTY`.

---

## 4. Cryptographic Checksum Integrity & Provenance

We strictly distinguish hash comparison categories:

| Category | Count | Status | Notes |
| :--- | :--- | :--- | :--- |
| **Matched against Trusted Baseline Record** | **7** | **✓ VERIFIED** | Recomputed SHA-256 for the 7 baseline granules in `20240725` matches the frozen reference digests recorded before acquisition started. |
| **Matched against Acquisition Manifest Record** | **233** | **✓ VERIFIED** | Recomputed SHA-256 for the 233 newly downloaded granules matches the cryptographic hash computed immediately upon download promotion. |
| **Comparison Unavailable** | **0** | — | Every granule has an authoritative expected or recorded checksum. |

### Baseline Granules Verification (25 July 2024 09:00–12:30 UTC):
| Granule File | Size (Bytes) | Computed SHA-256 | Expected Baseline SHA-256 | Match |
| :--- | :--- | :--- | :--- | :--- |
| `3B-HHR.MS.MRG.3IMERG.20240725-S090000-E092959.0540.V07B.HDF5` | 8,202,687 | `6160fedf78a6d38411be1d77af83da872defa08fc0da4b3c8c14976f19654158` | `6160fedf...` | ✓ PASS |
| `3B-HHR.MS.MRG.3IMERG.20240725-S093000-E095959.0570.V07B.HDF5` | 8,139,722 | `c4b019912fddf8bb5f326485dba51fe2465353a4a89195f33b6b5589debf86df` | `c4b01991...` | ✓ PASS |
| `3B-HHR.MS.MRG.3IMERG.20240725-S100000-E102959.0600.V07B.HDF5` | 8,209,737 | `030645addaddd04f342efb048d089c144e478a997349d753c7d9d02fa305b6ce` | `030645ad...` | ✓ PASS |
| `3B-HHR.MS.MRG.3IMERG.20240725-S103000-E105959.0630.V07B.HDF5` | 8,135,011 | `939a061a8761f25fcf1747185f68d2d0592ee9070e9fe0b470b2319ee4f1ed85` | `939a061a...` | ✓ PASS |
| `3B-HHR.MS.MRG.3IMERG.20240725-S110000-E112959.0660.V07B.HDF5` | 8,145,790 | `49f0aa3d144c89bc93ce28842b2d5771ed43dcd931becba784857ae467bd0c48` | `49f0aa3d...` | ✓ PASS |
| `3B-HHR.MS.MRG.3IMERG.20240725-S113000-E115959.0690.V07B.HDF5` | 8,187,754 | `c1f05e51d8488fe7c315f3b68cf219f8dec1e6551697e4bc324bd9da9472f2e6` | `c1f05e51...` | ✓ PASS |
| `3B-HHR.MS.MRG.3IMERG.20240725-S120000-E122959.0720.V07B.HDF5` | 8,071,903 | `20ad1ae0e902f9b6135247859a9e280b1e6c0b48388de343bb1064a2f09f6746` | `20ad1ae0...` | ✓ PASS |

---

## 5. Downloader Warning Investigation

During bulk acquisition, the following Node.js warning was observed:
`MaxListenersExceededWarning: Possible EventEmitter memory leak detected. 11 secureConnect listeners added to [TLSSocket]. MaxListeners is 10.`

### Diagnostic Root Cause:
Node's `https.globalAgent` pools and reuses TLS sockets via HTTP Keep-Alive. When a pooled socket was reused:
1. `socket.authorized` / `socket.encrypted` was true, so `socket.once('secureConnect', onConnected)` was attached.
2. Because the socket was **already connected**, the `secureConnect` event had already fired in a previous request and **never fired again** on that socket.
3. The listener remained registered on the socket instance across multiple keep-alive requests. Upon reaching the 11th reuse of the same socket, Node's EventEmitter triggered `MaxListenersExceededWarning`.

### Corrective Action:
Updated `backend/src/ingestion/downloadImergGranules.js`:
- Added `if (!socket.connecting) { onConnected(); return; }` check to start response timers immediately on reused sockets without adding a listener.
- Ensured any registered event listener is explicitly detached via `socket.removeListener` in `clearAllTimers()`.

---

## 6. Discrepancies and Limitations

- **Discrepancies:** Zero (0 missing files, 0 corrupted files, 0 hash mismatches).
- **Limitations:**
  - The 233 newly acquired granules have their SHA-256 hashes matched against the acquisition manifest recorded during download; they do not have prior external baseline records (only the 7 original granules have external pre-acquisition baseline hashes).
  - Scientific validation of precipitation values against ground gauges is an ongoing platform feature and is explicitly flagged in metadata as `unverified_remote_sensing_estimate`.

---

## 7. Final Recommendation

**Validation Result:** **`PASS`**  
All 240 NASA GPM IMERG Final Run V07B granules are physically present, structurally sound, validly formatted, and cryptographically verified. The dataset is fully validated and ready for database ingestion.
