import { cleanUp, createUser, listUsers, login, setup, status, updateUser } from './auth';
import { addPhoto, backUp, backUpNow, getPhoto, storageStatus } from './google';
import { HttpError, json } from './http';
import { putSnapshot, sync } from './sync';

const route = async (request: Request, env: Env): Promise<Response> => {
  const { pathname } = new URL(request.url);
  const user = /^\/api\/users\/([a-z0-9._-]{3,32})$/.exec(pathname);
  if (request.method === 'POST' && user) return updateUser(request, env, user[1]);
  if (request.method === 'GET' && pathname.startsWith('/photos/')) return getPhoto(env, pathname.slice('/photos/'.length));

  switch (`${request.method} ${pathname}`) {
    case 'GET /api/status':
      return status(env);
    case 'POST /api/setup':
      return setup(request, env);
    case 'POST /api/login':
      return login(request, env);
    case 'GET /api/users':
      return listUsers(request, env);
    case 'POST /api/users':
      return createUser(request, env);
    case 'POST /api/sync':
      return sync(request, env);
    case 'POST /api/snapshot':
      return putSnapshot(request, env);
    case 'POST /api/photos':
      return addPhoto(request, env);
    case 'GET /api/storage':
      return storageStatus(request, env);
    case 'POST /api/backup':
      return backUpNow(request, env);
    default:
      throw new HttpError(404, 'Not found');
  }
};

export default {
  async fetch(request, env) {
    try {
      return await route(request, env);
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message }, e.status);
      // Details go to the log, not to whoever is asking.
      console.error(JSON.stringify({ message: 'request failed', path: new URL(request.url).pathname, error: e instanceof Error ? e.message : String(e) }));
      return json({ error: 'Something went wrong on the server' }, 500);
    }
  },

  async scheduled(_controller, env) {
    await cleanUp(env);
    await backUp(env);
  },
} satisfies ExportedHandler<Env>;
