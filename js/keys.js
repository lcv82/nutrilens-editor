// Public keys that sign licences (keyId → SPKI, standard base64). Same keys as the app:
// app/src/main/java/pt/nutrilens/app/data/plan/ProductionLicenseKeys.kt (real) and
// app/src/debug/.../DebugLicenseKeys.kt (test key, only trusted by debug builds of the app).
export const TEST_KEY_ID = 'debug-1';

export const TRUSTED_KEYS = Object.freeze({
  'nl-2026-1':
    'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEOvKebjeP6J7zGSpWKKH7YSWTXWNQFvPsosaK1+Ghd30fRp64+8qlM1MKswlyfKK0uw+OAlCYEXNZrp1me5a0mA==',
});
