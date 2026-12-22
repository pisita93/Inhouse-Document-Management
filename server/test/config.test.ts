import { describe, it, expect } from 'vitest';
import { loadConfig } from '../src/config.js';

describe('loadConfig', () => {
  it('parses valid env', () => {
    const cfg = loadConfig({ PORT: '5900', DATA_DIR: '/data', NODE_ENV: 'production' });
    expect(cfg.port).toBe(5900);
    expect(cfg.dataDir).toBe('/data');
    expect(cfg.nodeEnv).toBe('production');
  });

  it('defaults PORT to 5900 and NODE_ENV to development', () => {
    const cfg = loadConfig({ DATA_DIR: '/data' });
    expect(cfg.port).toBe(5900);
    expect(cfg.nodeEnv).toBe('development');
  });

  it('throws if DATA_DIR is missing', () => {
    expect(() => loadConfig({})).toThrow(/DATA_DIR/);
  });

  it('throws if PORT is not a number', () => {
    expect(() => loadConfig({ DATA_DIR: '/data', PORT: 'abc' })).toThrow();
  });

  it('exposes derived paths', () => {
    const cfg = loadConfig({ DATA_DIR: '/x' });
    expect(cfg.dbPath).toBe('/x/db/receipts.db');
    expect(cfg.fileRoot).toBe('/x/file');
  });

  it('reads the four auth variables', () => {
    const cfg = loadConfig({
      DATA_DIR: '/data',
      DMS_INITIAL_USERNAME: 'pisit',
      DMS_INITIAL_PASSWORD: 'first-password',
      DMS_RECOVER_USERNAME: 'amy',
      DMS_RECOVER_PASSWORD: 'recover-password',
    });
    expect(cfg.auth).toEqual({
      initialUsername: 'pisit',
      initialPassword: 'first-password',
      recoverUsername: 'amy',
      recoverPassword: 'recover-password',
    });
  });

  it('treats empty strings as unset', () => {
    const cfg = loadConfig({
      DATA_DIR: '/data',
      DMS_INITIAL_USERNAME: '',
      DMS_INITIAL_PASSWORD: '',
      DMS_RECOVER_USERNAME: '',
      DMS_RECOVER_PASSWORD: '',
    });
    expect(cfg.auth).toEqual({
      initialUsername: undefined,
      initialPassword: undefined,
      recoverUsername: undefined,
      recoverPassword: undefined,
    });
  });

  it('reads BACKUP_DIR, and treats empty as unset', () => {
    expect(loadConfig({ DATA_DIR: '/data', BACKUP_DIR: '/backup' }).backupDir).toBe('/backup');
    expect(loadConfig({ DATA_DIR: '/data', BACKUP_DIR: '' }).backupDir).toBeUndefined();
    expect(loadConfig({ DATA_DIR: '/data' }).backupDir).toBeUndefined();
  });

  it.each(['/data', '/data/', '/data/backup', '/'])(
    'refuses BACKUP_DIR=%s, which overlaps the live folder',
    (dir) => {
      expect(() => loadConfig({ DATA_DIR: '/data', BACKUP_DIR: dir })).toThrow(
        /DATA_DIR.*BACKUP_DIR/,
      );
    },
  );

  it('accepts folders whose names only start alike', () => {
    expect(loadConfig({ DATA_DIR: '/data', BACKUP_DIR: '/data-backup' }).backupDir).toBe(
      '/data-backup',
    );
    expect(loadConfig({ DATA_DIR: '/x/data', BACKUP_DIR: '/x/..backup' }).backupDir).toBe(
      '/x/..backup',
    );
  });
});
