import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import { makeTestEnv } from './helpers.js';

const logged = vi.hoisted(() => ({ lines: [] as string[] }));

vi.mock('../src/logger.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/logger.js')>();
  const { default: pino } = await import('pino');
  const sink = { write: (line: string) => void logged.lines.push(line) };
  return { ...actual, logger: pino(actual.buildLoggerOptions('trace'), sink) };
});

describe('request bodies the parser refuses', () => {
  let env: ReturnType<typeof makeTestEnv>;

  beforeEach(() => {
    logged.lines.length = 0;
    env = makeTestEnv();
  });
  afterEach(() => env.cleanup());

  const signIn = (body: string, contentType = 'application/json') =>
    request(env.anonApp).post('/api/auth/sign-in').set('Content-Type', contentType).send(body);

  it.each([
    ['malformed JSON', '{"username":"pisit","password":"hunter2-secret",}', undefined, 400],
    ['an oversized body', `{"password":"hunter2-secret${'x'.repeat(200_000)}"}`, undefined, 413],
    ['an unknown charset', '{"password":"hunter2-secret"}', 'application/json; charset=nope', 415],
  ])('refuses %s without logging the body', async (_name, body, contentType, status) => {
    const res = await signIn(body, contentType);

    expect(res.status).toBe(status);
    expect(res.body).toEqual({ error: { code: 'VALIDATION', message: 'Invalid request' } });
    const output = logged.lines.join('');
    expect(output).toContain('/api/auth/sign-in');
    expect(output).not.toContain('hunter2-secret');
  });
});
