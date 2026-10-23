import { query, withTransaction } from '../config/db.js';

/**
 * Base repository providing safe, parameterized database operations.
 */
export class BaseRepository {
  /**
   * Executes a parameterized query.
   *
   * @param {string} sql Parameterized query string
   * @param {any[]} [params] Parameter array
   * @returns {Promise<import('pg').QueryResult>}
   */
  async query(sql, params = []) {
    return query(sql, params);
  }

  /**
   * Executes a callback within a managed database transaction.
   *
   * @template T
   * @param {(client: import('pg').PoolClient) => Promise<T>} callback
   * @returns {Promise<T>}
   */
  async transaction(callback) {
    return withTransaction(callback);
  }
}

export default BaseRepository;
