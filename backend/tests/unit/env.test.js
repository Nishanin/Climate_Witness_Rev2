import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { validateEnv } from '../../src/config/env.js';

describe('Environment Configuration Validation (env.js)', () => {
  it('should accept valid configuration with default values', () => {
    const config = validateEnv({
      PORT: '3001',
      NODE_ENV: 'test',
      PGPORT: '5433'
    });

    assert.equal(config.PORT, 3001);
    assert.equal(config.NODE_ENV, 'test');
    assert.equal(config.PGPORT, 5433);
    assert.equal(config.PGUSER, 'cw_app');
  });

  it('should reject invalid PORT numbers', () => {
    assert.throws(
      () => {
        validateEnv({ PORT: '999999' });
      },
      {
        message: /PORT/
      }
    );

    assert.throws(
      () => {
        validateEnv({ PORT: 'not-a-number' });
      },
      {
        message: /PORT/
      }
    );
  });

  it('should reject invalid LOG_LEVEL values', () => {
    assert.throws(
      () => {
        validateEnv({ LOG_LEVEL: 'verbose_invalid' });
      },
      {
        message: /LOG_LEVEL/
      }
    );
  });

  it('should reject invalid NODE_ENV values', () => {
    assert.throws(
      () => {
        validateEnv({ NODE_ENV: 'staging' });
      },
      {
        message: /NODE_ENV/
      }
    );
  });

  it('should reject short HMAC_SECRET', () => {
    assert.throws(
      () => {
        validateEnv({ HMAC_SECRET: 'short' });
      },
      {
        message: /HMAC_SECRET/
      }
    );
  });
});
