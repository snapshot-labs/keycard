import request from 'supertest';
import { limits } from '../../src/config.json';
import { closeDatabase, db } from '../../src/db';
import { keys } from '../../src/schema';
import { updateTotal } from '../../src/writer';
import { cleanupDb, HOST } from '../utils';

const NAME = 'test-get-keys-name';
const ADDRESS = '0x0000000000000000000000000000000000000002';
const KEY = 'test-get-keys-key';
const ADMIN_KEY = 'test-get-keys-admin-key';

const apps = Object.keys(limits);

describe('POST / { method: get_keys }', () => {
  describe('when the given app exists', () => {
    beforeEach(async () => {
      await cleanupDb(KEY);
      await cleanupDb(ADMIN_KEY);
    });

    afterAll(async () => {
      await cleanupDb(KEY);
      await cleanupDb(ADMIN_KEY);
      return closeDatabase();
    });

    it('does not include inactive keys', async () => {
      await db
        .insert(keys)
        .values({ owner: ADDRESS, name: NAME, key: KEY, active: false });
      await updateTotal(KEY, apps[0]);

      const response = await request(HOST)
        .post('/')
        .set({ secret: process.env.SECRET })
        .send({ method: 'get_keys', params: { app: apps[0] } });

      expect(response.status).toBe(200);
      expect(response.body.result[apps[0]].key_counts[KEY]).toBeUndefined();
    });

    it('reports 0 monthly usage for keys without requests', async () => {
      await db.insert(keys).values({ owner: ADDRESS, name: NAME, key: KEY });

      const response = await request(HOST)
        .post('/')
        .set({ secret: process.env.SECRET })
        .send({ method: 'get_keys', params: { app: apps[0] } });

      expect(response.status).toBe(200);
      expect(response.body.result[apps[0]].key_counts[KEY]).toMatchObject({
        tier: 0,
        month: 0
      });
    });

    it('names each key and tells the keys of admins', async () => {
      await db.insert(keys).values([
        { owner: ADDRESS, name: NAME, key: KEY },
        // An admin in config.json, in lowercase as an owner can be stored
        {
          owner: '0x220bc93d88c0af11f1159ea89a885d5add3a7cf6',
          name: 'mana',
          key: ADMIN_KEY
        }
      ]);

      const response = await request(HOST)
        .post('/')
        .set({ secret: process.env.SECRET })
        .send({ method: 'get_keys', params: { app: 'brovider' } });

      expect(response.status).toBe(200);
      const { key_counts, limits } = response.body.result.brovider;
      expect(key_counts[KEY]).toEqual({
        tier: 0,
        month: 0,
        name: NAME,
        admin: false
      });
      expect(key_counts[ADMIN_KEY]).toMatchObject({
        name: 'mana',
        admin: true
      });
      // No limit on brovider
      expect(limits).toEqual({});
    });

    it('returns the requests usage of each key', async () => {
      await db.insert(keys).values({ owner: ADDRESS, name: NAME, key: KEY });
      await updateTotal(KEY, apps[0]);

      const response = await request(HOST)
        .post('/')
        .set({ secret: process.env.SECRET })
        .send({ method: 'get_keys', params: { app: apps[0] } });

      expect(response.status).toBe(200);
      expect(response.body.result[apps[0]].key_counts[KEY]).toMatchObject({
        tier: 0,
        month: 1
      });
      expect(response.body.result[apps[0]].limits[0].monthly).toBe(
        limits[apps[0]][0].monthly
      );
      expect(parseInt(response.body.result[apps[0]].reset)).toBeGreaterThan(
        Date.now() / 1e3
      );
    });
  });

  describe('when the given app does not exist', () => {
    it('returns a 401 error', async () => {
      const response = await request(HOST)
        .post('/')
        .set({ secret: process.env.SECRET })
        .send({ method: 'get_keys', params: { app: 'test' } });

      expect(response.status).toBe(401);
      expect(response.body.error.data).toContain('not allowed');
    });
  });
});
