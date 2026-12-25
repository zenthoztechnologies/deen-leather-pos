import { ask } from './ask';
import { emailSettings, morningEmails, putDigest, saveEmailSettings, sendTestEmail } from './email';
import { changePassword, cleanUp, firstPassword, login, setup, status } from './auth';
import { addSlip, changeFile, deleteFile, driveSpace, fileBill, filePaper, listFiles, newFolder, openFile, openSlip, uploadFile } from './files';
import { addPhoto, addUpload, backUp, backUpFull, backUpNow, getPhoto, storageStatus } from './google';
import { HttpError, json } from './http';
import { getStockView, putStockView, stockLink } from './stock';
import { putSnapshot, sync } from './sync';

const route = async (request: Request, env: Env): Promise<Response> => {
  const { pathname } = new URL(request.url);
  if (request.method === 'GET' && pathname.startsWith('/photos/')) return getPhoto(env, pathname.slice('/photos/'.length));

  switch (`${request.method} ${pathname}`) {
    case 'GET /api/status':
      return status(env);
    case 'POST /api/setup':
      return setup(request, env);
    case 'POST /api/login':
      return login(request, env);
    case 'POST /api/first-password':
      return firstPassword(request, env);
    case 'POST /api/password':
      return changePassword(request, env);
    case 'POST /api/sync':
      return sync(request, env);
    case 'POST /api/snapshot':
      return putSnapshot(request, env);
    case 'POST /api/photos':
      return addPhoto(request, env);
    case 'POST /api/uploads':
      return addUpload(request, env);
    case 'POST /api/ask':
      return ask(request, env);
    case 'POST /api/bills':
      return fileBill(request, env);
    case 'POST /api/papers':
      return filePaper(request, env);
    case 'POST /api/slips':
      return addSlip(request, env);
    case 'GET /api/slips':
      return openSlip(request, env);
    case 'GET /api/drive':
      return listFiles(request, env);
    case 'GET /api/drive/space':
      return driveSpace(request, env);
    case 'GET /api/drive/file':
      return openFile(request, env);
    case 'POST /api/drive/folder':
      return newFolder(request, env);
    case 'POST /api/drive/upload':
      return uploadFile(request, env);
    case 'POST /api/drive/change':
      return changeFile(request, env);
    case 'POST /api/drive/delete':
      return deleteFile(request, env);
    case 'POST /api/digest':
      return putDigest(request, env);
    case 'GET /api/email':
      return emailSettings(request, env);
    case 'POST /api/email':
      return saveEmailSettings(request, env);
    case 'POST /api/email/test':
      return sendTestEmail(request, env);
    case 'GET /api/stock':
      return getStockView(request, env);
    case 'POST /api/stock':
      return putStockView(request, env);
    case 'GET /api/stock/link':
    case 'POST /api/stock/link':
      return stockLink(request, env);
    case 'GET /api/storage':
      return storageStatus(request, env);
    case 'POST /api/backup':
      return backUpNow(request, env);
    default:
      throw new HttpError(404, 'Not found');
  }
};

/** Crons in wrangler.jsonc; the remaining one is for the full backups. */
const NIGHTLY = '30 19 * * *';
const MORNING = '30 2 * * *';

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

  async scheduled(controller, env) {
    if (controller.cron === MORNING) return morningEmails(env, controller.scheduledTime);
    if (controller.cron !== NIGHTLY) return backUpFull(env);
    await cleanUp(env);
    await backUp(env);
  },
} satisfies ExportedHandler<Env>;
