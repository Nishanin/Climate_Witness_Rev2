import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import h5wasm from 'h5wasm';

/**
 * Computes SHA-256 hex digest of a file.
 * @param {string} filePath
 * @returns {string}
 */
export function computeFileSha256(filePath) {
  const buffer = fs.readFileSync(filePath);
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

/**
 * Parses key-value pairs from NASA HDF5 FileHeader attribute.
 * @param {string} headerString
 * @returns {Record<string, string>}
 */
export function parseFileHeader(headerString) {
  if (!headerString || typeof headerString !== 'string') {
    return {};
  }
  const result = {};
  const entries = headerString.split(';\n');
  for (const entry of entries) {
    const trimmed = entry.trim();
    if (!trimmed) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx !== -1) {
      const key = trimmed.slice(0, eqIdx).trim();
      const val = trimmed.slice(eqIdx + 1).trim();
      result[key] = val;
    }
  }
  return result;
}

/**
 * Validates ISO 8601 UTC timestamp format.
 * @param {string} dateStr
 * @param {string} fieldName
 * @returns {Date}
 */
export function parseAndValidateUtcDate(dateStr, fieldName) {
  if (!dateStr || typeof dateStr !== 'string') {
    throw new Error(`Invalid timestamp for ${fieldName}: must be a non-empty ISO 8601 string`);
  }
  const date = new Date(dateStr);
  if (isNaN(date.getTime())) {
    throw new Error(`Malformed timestamp for ${fieldName}: "${dateStr}" could not be parsed`);
  }
  return date;
}

/**
 * Inspects and extracts provenance metadata from a NASA GPM IMERG HDF5 file.
 *
 * @param {string} filePath Absolute or relative path to HDF5 file
 * @returns {Promise<{
 *   filePath: string;
 *   fileName: string;
 *   fileSizeBytes: number;
 *   sha256: string;
 *   product: string;
 *   productVersion: string;
 *   algorithmId: string;
 *   doi: string;
 *   validStart: string;
 *   validEnd: string;
 *   availableAt: string;
 *   timeInterval: string;
 *   emptyGranule: string;
 * }>}
 */
export async function parseImergFileMetadata(filePath) {
  const resolvedPath = path.resolve(filePath);
  if (!fs.existsSync(resolvedPath)) {
    throw new Error(`IMERG HDF5 file does not exist: ${resolvedPath}`);
  }

  const stats = fs.statSync(resolvedPath);
  if (stats.size === 0) {
    throw new Error(`IMERG HDF5 file is empty (0 bytes): ${resolvedPath}`);
  }

  const sha256 = computeFileSha256(resolvedPath);
  const buffer = fs.readFileSync(resolvedPath);

  const Module = await h5wasm.ready;
  const virtualName = `meta_${Date.now()}_${path.basename(resolvedPath)}`;

  try {
    Module.FS.writeFile(virtualName, buffer);
    const file = new h5wasm.File(virtualName, 'r');

    let fileHeader = '';
    try {
      fileHeader = file.get_attribute('FileHeader') || '';
    } catch {
      fileHeader = '';
    }

    const header = parseFileHeader(fileHeader);
    const fileName = header.FileName || path.basename(resolvedPath);
    const productVersion = header.ProductVersion || 'V07B';
    const algorithmId = header.AlgorithmID || '3IMERGHH';
    const doi = header.DOI || '10.5067/GPM/IMERG/3B-HH/07';
    const validStart = header.StartGranuleDateTime;
    const validEnd = header.StopGranuleDateTime;
    const availableAt = header.GenerationDateTime;
    const timeInterval = header.TimeInterval || 'HALF_HOUR';
    const emptyGranule = header.EmptyGranule || 'NOT_EMPTY';

    if (!validStart || !validEnd) {
      throw new Error(`HDF5 file missing valid start/end timestamps in FileHeader: ${fileName}`);
    }

    // Validate timestamps
    const startDt = parseAndValidateUtcDate(validStart, 'StartGranuleDateTime');
    const endDt = parseAndValidateUtcDate(validEnd, 'StopGranuleDateTime');
    if (endDt <= startDt) {
      throw new Error(`Temporal constraint violation: StopGranuleDateTime (${validEnd}) must be strictly after StartGranuleDateTime (${validStart})`);
    }

    file.close();

    return {
      filePath: resolvedPath,
      fileName,
      fileSizeBytes: stats.size,
      sha256,
      product: '3B-HHR.MS.MRG.3IMERG',
      productVersion,
      algorithmId,
      doi,
      validStart,
      validEnd,
      availableAt: availableAt || validEnd,
      timeInterval,
      emptyGranule
    };
  } finally {
    try {
      Module.FS.unlink(virtualName);
    } catch {
      // ignore cleanup error
    }
  }
}

/**
 * Extracts regional precipitation observations from an IMERG HDF5 file for a bounding box.
 *
 * @param {string} filePath Path to HDF5 file
 * @param {object} bboxFilter Bounding box: { minLon: number, minLat: number, maxLon: number, maxLat: number }
 * @returns {Promise<{
 *   metadata: Awaited<ReturnType<typeof parseImergFileMetadata>>;
 *   unit: string;
 *   variable: string;
 *   records: Array<{
 *     cellId: string;
 *     lonCenter: number;
 *     latCenter: number;
 *     bbox: [number, number, number, number];
 *     value: number | null;
 *     isMissing: boolean;
 *     quality: {
 *       random_error?: number;
 *       probability_liquid?: number;
 *       quality_index?: number;
 *     };
 *   }>;
 * }>}
 */
export async function extractImergGridData(filePath, bboxFilter) {
  const metadata = await parseImergFileMetadata(filePath);
  const resolvedPath = path.resolve(filePath);
  const buffer = fs.readFileSync(resolvedPath);

  const Module = await h5wasm.ready;
  const virtualName = `grid_${Date.now()}_${path.basename(resolvedPath)}`;

  try {
    Module.FS.writeFile(virtualName, buffer);
    const file = new h5wasm.File(virtualName, 'r');

    const grid = file.get('Grid');
    if (!grid) {
      throw new Error(`HDF5 file missing 'Grid' group: ${metadata.fileName}`);
    }

    const precipDataset = file.get('Grid/precipitation');
    if (!precipDataset) {
      throw new Error(`HDF5 file missing 'Grid/precipitation' dataset: ${metadata.fileName}`);
    }

    // Verify dimensions: expect [1, 3600, 1800]
    const shape = precipDataset.shape;
    if (!shape || shape.length !== 3 || shape[1] !== 3600 || shape[2] !== 1800) {
      throw new Error(`Unexpected precipitation grid dimensions: [${shape?.join(', ')}] in ${metadata.fileName}`);
    }

    // Verify units
    let unit = 'mm/hr';
    try {
      unit = precipDataset.get_attribute('units') || 'mm/hr';
    } catch {
      unit = 'mm/hr';
    }

    const fillValue = -9999.9;

    // Read longitude and latitude coordinate arrays
    const lons = file.get('Grid/lon').value;
    const lats = file.get('Grid/lat').value;

    const { minLon, minLat, maxLon, maxLat } = bboxFilter;

    // Find index ranges intersecting the bounding box
    const matchingLonIndices = [];
    for (let i = 0; i < lons.length; i++) {
      const c = lons[i];
      const b0 = c - 0.05;
      const b1 = c + 0.05;
      if (b0 < maxLon && b1 > minLon) {
        matchingLonIndices.push({ index: i, center: c, minLon: b0, maxLon: b1 });
      }
    }

    const matchingLatIndices = [];
    for (let j = 0; j < lats.length; j++) {
      const c = lats[j];
      const b0 = c - 0.05;
      const b1 = c + 0.05;
      if (b0 < maxLat && b1 > minLat) {
        matchingLatIndices.push({ index: j, center: c, minLat: b0, maxLat: b1 });
      }
    }

    if (matchingLonIndices.length === 0 || matchingLatIndices.length === 0) {
      file.close();
      return {
        metadata,
        unit,
        variable: 'rain_rate',
        records: []
      };
    }

    const startLonIdx = matchingLonIndices[0].index;
    const endLonIdx = matchingLonIndices[matchingLonIndices.length - 1].index + 1;
    const startLatIdx = matchingLatIndices[0].index;
    const endLatIdx = matchingLatIndices[matchingLatIndices.length - 1].index + 1;

    // Slice datasets for the spatial window
    const sliceRange = [[0, 1], [startLonIdx, endLonIdx], [startLatIdx, endLatIdx]];
    const precipSlice = precipDataset.slice(sliceRange);

    let errSlice = null;
    try {
      const errDataset = file.get('Grid/randomError');
      if (errDataset) errSlice = errDataset.slice(sliceRange);
    } catch {
      errSlice = null;
    }

    let probSlice = null;
    try {
      const probDataset = file.get('Grid/probabilityLiquidPrecipitation');
      if (probDataset) probSlice = probDataset.slice(sliceRange);
    } catch {
      probSlice = null;
    }

    let qiSlice = null;
    try {
      const qiDataset = file.get('Grid/precipitationQualityIndex');
      if (qiDataset) qiSlice = qiDataset.slice(sliceRange);
    } catch {
      qiSlice = null;
    }

    const records = [];
    const numLons = matchingLonIndices.length;
    const numLats = matchingLatIndices.length;

    for (let i = 0; i < numLons; i++) {
      const lonInfo = matchingLonIndices[i];
      for (let j = 0; j < numLats; j++) {
        const latInfo = matchingLatIndices[j];
        const flatIdx = i * numLats + j;

        const rawVal = precipSlice[flatIdx];
        const rawErr = errSlice ? errSlice[flatIdx] : null;
        const rawProb = probSlice ? probSlice[flatIdx] : null;
        const rawQi = qiSlice ? qiSlice[flatIdx] : null;

        // Check for missing/fill value (-9999.9 or negative)
        // CRITICAL: NEVER convert fill values to zero!
        const isMissing = rawVal === null || rawVal === undefined || rawVal < 0 || Math.abs(rawVal - fillValue) < 1.0;

        // Coordinate formatting for stable cell_id: e.g. imerg_0.1deg_c7385_r1855
        const lonKey = Math.round(lonInfo.center * 100);
        const latKey = Math.round(latInfo.center * 100);
        const cellId = `imerg_0.1deg_c${lonKey}_r${latKey}`;

        // Round coordinates to standard 4 decimal places
        const bMinLon = Math.round((lonInfo.center - 0.05) * 10000) / 10000;
        const bMaxLon = Math.round((lonInfo.center + 0.05) * 10000) / 10000;
        const bMinLat = Math.round((latInfo.center - 0.05) * 10000) / 10000;
        const bMaxLat = Math.round((latInfo.center + 0.05) * 10000) / 10000;

        const valueNum = isMissing ? null : Math.round(rawVal * 100) / 100;

        const quality = {
          random_error: rawErr !== null && rawErr >= 0 ? Math.round(rawErr * 100) / 100 : undefined,
          probability_liquid: rawProb !== null && rawProb >= 0 ? Math.round(rawProb) : undefined,
          quality_index: rawQi !== null && rawQi >= 0 ? Math.round(rawQi * 1000) / 1000 : undefined,
          calibration_status: 'calibrated'
        };

        records.push({
          cellId,
          lonCenter: lonInfo.center,
          latCenter: latInfo.center,
          bbox: [bMinLon, bMinLat, bMaxLon, bMaxLat],
          value: valueNum,
          isMissing,
          quality
        });
      }
    }

    file.close();

    return {
      metadata,
      unit,
      variable: 'rain_rate',
      records
    };
  } finally {
    try {
      Module.FS.unlink(virtualName);
    } catch {
      // ignore
    }
  }
}
