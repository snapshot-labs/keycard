import { capture } from '@snapshot-labs/snapshot-sentry';
import express from 'express';
import {
  name as packageName,
  version as packageVersion
} from '../package.json';
import { authChecker } from './helpers/auth';
import { rpcError, rpcSuccess } from './helpers/utils';
import {
  createKey,
  deleteKey,
  generateKey,
  getKeys,
  getKeysByOwner,
  logReq,
  logReqs,
  renameKey,
  whitelistAddress
} from './methods';

const router = express.Router();

router.get('/', async (req, res) => {
  const commit = process.env.COMMIT_HASH || '';
  const version = commit
    ? `${packageVersion}#${commit.substring(0, 7)}`
    : packageVersion;
  return res.json({
    name: packageName,
    version
  });
});

router.post('/', authChecker, async (req, res) => {
  const { id = null, method, params = {} } = req.body;
  if (!method) return rpcError(res, 400, 'missing method', id);
  try {
    let result: any = {};
    if (method === 'log_req') result = await logReq(params.key, params.app);
    else if (method === 'log_reqs')
      result = await logReqs(params.app, params.counts);
    else if (method === 'get_keys') result = await getKeys(params.app);
    else if (method === 'get_keys_by_owner')
      result = await getKeysByOwner(params);
    else if (method === 'generate_key') result = await generateKey(params);
    else if (method === 'create_key') result = await createKey(params);
    else if (method === 'rename_key') result = await renameKey(params);
    else if (method === 'delete_key') result = await deleteKey(params);
    else if (method === 'whitelist') result = await whitelistAddress(params);
    else return rpcError(res, 400, 'invalid method', id);

    if (result.error)
      return rpcError(res, result.code || 500, result.error, id);
    return rpcSuccess(res, result, id);
  } catch (err) {
    capture(err, { context: { method } });
    return rpcError(res, 500, err, id);
  }
});

export default router;
