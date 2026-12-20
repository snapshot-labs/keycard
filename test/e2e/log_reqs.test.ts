import { and, eq } from 'drizzle-orm';
import request from 'supertest';
import { closeDatabase, db } from '../../src/db';
import {
  currentDay,
  currentMonth,
  keys,
  reqs,
  reqsDaily,
  reqsMonthly
} from '../../src/schema';
import { cleanupDb, HOST } from '../utils';

const ADDRESS = '0x0000000000000000000000000000000000000004';
const KEY = 'test-log-reqs-key';
const OTHER_KEY = 'test-log-reqs-other-key';
const APP = 'brovider';

const logReqs = (
  params: Record<string, unknown>,
  secret = process.env.SECRET
) =>
  request(HOST).post('/').set({ secret }).send({ method: 'log_reqs', params });

async function getTotals(key: string) {
  const [all] = await db
    .select({ total: reqs.total })
    .from(reqs)
    .where(and(eq(reqs.key, key), eq(reqs.app, APP)));
  const [daily] = await db
    .select({ total: reqsDaily.total })
    .from(reqsDaily)
    .where(
      and(
        eq(reqsDaily.key, key),
        eq(reqsDaily.app, APP),
        eq(reqsDaily.day, currentDay)
      )
    );
  const [monthly] = await db
    .select({ total: reqsMonthly.total })
    .from(reqsMonthly)
    .where(
      and(
        eq(reqsMonthly.key, key),
        eq(reqsMonthly.app, APP),
        eq(reqsMonthly.month, currentMonth)
      )
    );
  return [all?.total, daily?.total, monthly?.total];
}

describe('POST / { method: log_reqs }', () => {
  beforeEach(async () => {
    await cleanupDb(KEY);
    await cleanupDb(OTHER_KEY);
    await db.insert(keys).values({ owner: ADDRESS, name: 'test', key: KEY });
  });

  afterAll(async () => {
    await cleanupDb(KEY);
    await cleanupDb(OTHER_KEY);
    return closeDatabase();
  });

  it('adds each count to the all time, daily and monthly totals', async () => {
    expect((await logReqs({ app: APP, counts: { [KEY]: 250 } })).body).toEqual(
      expect.objectContaining({ result: { success: true } })
    );
    await logReqs({ app: APP, counts: { [KEY]: 50 } });

    expect(await getTotals(KEY)).toEqual([300, 300, 300]);
  });

  it('keeps totals above the 32-bit integer limit', async () => {
    const total = 2 ** 31 - 10;
    await db.insert(reqs).values({ key: KEY, app: APP, total });
    await db
      .insert(reqsDaily)
      .values({ key: KEY, app: APP, day: currentDay, total });
    await db
      .insert(reqsMonthly)
      .values({ key: KEY, app: APP, month: currentMonth, total });

    await logReqs({ app: APP, counts: { [KEY]: 100 } });

    expect(await getTotals(KEY)).toEqual([
      2 ** 31 + 90,
      2 ** 31 + 90,
      2 ** 31 + 90
    ]);
  });

  it('drops the requests of unknown and deleted keys', async () => {
    await db
      .insert(keys)
      .values({ owner: ADDRESS, name: 'test', key: OTHER_KEY, active: false });

    const response = await logReqs({
      app: APP,
      counts: { [KEY]: 1, [OTHER_KEY]: 5, unknown: 7 }
    });

    expect(response.status).toBe(200);
    expect(await getTotals(KEY)).toEqual([1, 1, 1]);
    expect(await getTotals(OTHER_KEY)).toEqual([
      undefined,
      undefined,
      undefined
    ]);
  });

  it('accepts an empty batch', async () => {
    expect((await logReqs({ app: APP, counts: {} })).status).toBe(200);
  });

  it.each([
    ['missing', undefined],
    ['null', null],
    ['an array', [[KEY, 1]]],
    ['a string', 'abc'],
    ['a zero count', { [KEY]: 0 }],
    ['a negative count', { [KEY]: -1 }],
    ['a fraction', { [KEY]: 1.5 }],
    ['a count as text', { [KEY]: '1' }],
    ['a huge count', { [KEY]: 1e9 }]
  ])('rejects counts that are %s, and logs nothing', async (_, counts) => {
    const response = await logReqs({ app: APP, counts });

    expect(response.status).toBe(400);
    expect(response.body.error.data).toBe('Invalid counts');
    expect(await getTotals(KEY)).toEqual([undefined, undefined, undefined]);
  });

  it('rejects an unknown app', async () => {
    const response = await logReqs({ app: 'test', counts: { [KEY]: 1 } });

    expect(response.status).toBe(401);
    expect(response.body.error.data).toContain('not allowed');
  });

  it('rejects a call without the secret', async () => {
    const response = await logReqs({ app: APP, counts: { [KEY]: 1 } }, 'no');

    expect(response.status).toBe(401);
    expect(await getTotals(KEY)).toEqual([undefined, undefined, undefined]);
  });
});
