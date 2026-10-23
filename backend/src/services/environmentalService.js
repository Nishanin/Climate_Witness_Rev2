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
    from,
    to,
    asOf,
    bbox,
    limit = 50,
    offset = 0,
    format = 'json'
  } = {}) {
    const [records, total] = await Promise.all([
      environmentalRepository.findMeasurements({ variable, from, to, asOf, bbox, limit, offset }),
      environmentalRepository.countMeasurements({ variable, from, to, asOf, bbox })
    ]);

    const scientificMeta = {
      dataset: 'NASA GPM IMERG Late Precipitation L3',
      variable,
      unit: variable === 'rain_rate' ? 'mm/hr' : 'mm',
      nominalResolution: '0.1 degree (~10 km)',
      dataOriginCaveat: 'Environmental rainfall represents regional background context (~10 km resolution). It does NOT confirm localized street-level flooding.',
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
