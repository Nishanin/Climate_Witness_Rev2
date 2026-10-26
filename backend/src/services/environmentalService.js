import { environmentalRepository } from '../repositories/environmentalRepository.js';

export const environmentalService = {
  /**
   * Retrieves environmental rainfall measurements with scientific provenance metadata.
   *
   * @param {object} options
   * @param {string} [options.variable='rain_rate']
   * @param {string} [options.from]
   * @param {string} [options.to]
   * @param {string} [options.asOf]
   * @param {number[]} [options.bbox]
   * @param {number} [options.limit=50]
   * @param {number} [options.offset=0]
   * @param {string} [options.format='json']
   * @returns {Promise<object>}
   */
  async getRainfall({
    variable = 'rain_rate',
    origin = 'all',
    from,
    to,
    asOf,
    bbox,
    limit = 50,
    offset = 0,
    format = 'json'
  } = {}) {
    const [records, total] = await Promise.all([
      environmentalRepository.findMeasurements({ variable, origin, from, to, asOf, bbox, limit, offset }),
      environmentalRepository.countMeasurements({ variable, origin, from, to, asOf, bbox })
    ]);

    const hasHistorical = records.some((r) => r.dataOrigin === 'historical');
    const hasSynthetic = records.some((r) => r.dataOrigin === 'synthetic' || r.dataOrigin === 'fixture');

    let provenanceStatus = 'unverified_synthetic_fixture';
    let dataOriginResult = origin === 'historical' ? 'historical' : 'synthetic';
    let dataset = 'NASA GPM IMERG Late Precipitation L3 (Illustrative Fixture)';
    let sourceProvenance = 'unverified_synthetic_fixture';
    let dataOriginCaveat =
      'SYNTHETIC TEST FIXTURE: Rainfall values are illustrative test data structured according to the NASA GPM IMERG specification for pipeline verification. They are NOT authenticated NASA satellite observations and do NOT confirm localized street-level flooding.';

    if (hasHistorical && !hasSynthetic) {
      provenanceStatus = 'authenticated_satellite_estimate';
      dataOriginResult = 'historical';
      sourceProvenance = 'authenticated_nasa_earthdata_granule';
      dataset = 'NASA GPM IMERG Final Precipitation L3 (V07B)';
      dataOriginCaveat =
        'AUTHENTICATED SATELLITE ESTIMATE: Precipitation estimates ingested directly from NASA GPM IMERG V07B Final Run granules. Represents regional satellite-estimated precipitation context (~10 km resolution). It is NOT independently verified ground observation and does NOT confirm localized street-level flooding or ground truth.';
    } else if (hasHistorical && hasSynthetic) {
      provenanceStatus = 'mixed';
      dataOriginResult = 'mixed';
      sourceProvenance = 'mixed';
      dataset = 'NASA GPM IMERG Precipitation (Mixed Origins)';
      dataOriginCaveat =
        'Dataset contains a combination of authenticated NASA satellite observations and illustrative test fixtures. Satellite estimates are not independently verified ground observations.';
    } else if (records.length === 0) {
      if (origin === 'historical') {
        provenanceStatus = 'authenticated_satellite_estimate';
        dataOriginResult = 'historical';
        sourceProvenance = 'authenticated_nasa_earthdata_granule';
        dataset = 'NASA GPM IMERG Final Precipitation L3 (V07B)';
        dataOriginCaveat = 'No observations found matching the specified temporal/spatial filters.';
      } else {
        provenanceStatus = 'unverified_synthetic_fixture';
        dataOriginResult = origin === 'all' ? 'synthetic' : origin;
        sourceProvenance = 'unverified_synthetic_fixture';
        dataset = 'NASA GPM IMERG Late Precipitation L3 (Illustrative Fixture)';
        dataOriginCaveat = 'No observations found matching the specified temporal/spatial filters.';
      }
    }

    const scientificMeta = {
      dataset,
      variable,
      measurementType: 'satellite_estimated_precipitation',
      unit: variable === 'rain_rate' ? 'mm/hr' : 'mm',
      nominalResolution: '0.1 degree (~10 km)',
      provenanceStatus,
      sourceProvenance,
      scientificValidation: 'unverified_remote_sensing_estimate',
      independentGroundValidation: false,
      dataOrigin: dataOriginResult,
      gridDecouplingNote:
        'Spatial unit grid (500m) is strictly for spatial indexing and citizen evidence aggregation. Environmental rainfall data (~10 km) is decoupled from the 500m grid and must not be interpreted as street-level resolution.',
      dataOriginCaveat,
      pagination: {
        total,
        limit,
        offset,
        count: records.length,
        hasMore: offset + records.length < total
      }
    };

    if (format === 'geojson') {
      const features = records.map((r) => ({
        type: 'Feature',
        id: r.id,
        geometry: r.coverage,
        properties: {
          id: r.id,
          sourceId: r.sourceId,
          sourceName: r.sourceName,
          provider: r.provider,
          dataOrigin: r.dataOrigin,
          variable: r.variable,
          value: r.value,
          unit: r.unit,
          validStart: r.validStart,
          validEnd: r.validEnd,
          availableAt: r.availableAt,
          productVersion: r.productVersion,
          naturalKey: r.naturalKey,
          quality: r.quality
        }
      }));

      return {
        type: 'FeatureCollection',
        features,
        meta: {
          ...scientificMeta,
          crs: 'urn:ogc:def:crs:OGC:1.3:CRS84'
        }
      };
    }

    return {
      data: records,
      meta: scientificMeta
    };
  }
};

export default environmentalService;
