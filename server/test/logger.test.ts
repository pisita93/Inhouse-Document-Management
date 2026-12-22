import { describe, it, expect } from 'vitest';
import express from 'express';
import request from 'supertest';
import pino from 'pino';
import { pinoHttp } from 'pino-http';
import { buildLoggerOptions } from '../src/logger.js';

describe('request logging', () => {
  it('keeps session tokens out of logged request and response lines', async () => {
    const lines: string[] = [];
    const log = pino(buildLoggerOptions('info'), { write: (s: string) => void lines.push(s) });
    const app = express();
    app.use(pinoHttp({ logger: log }));
    app.get('/x', (_req, res) => {
      res.append('Set-Cookie', 'dms_session=SECRETOUT; HttpOnly');
      res.json({ ok: true });
    });

    await request(app).get('/x').set('Cookie', 'dms_session=SECRETIN');

    const output = lines.join('');
    expect(output).toContain('"url":"/x"');
    expect(output).not.toContain('SECRETIN');
    expect(output).not.toContain('SECRETOUT');
  });
});
