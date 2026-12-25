import React, { useEffect, useState } from 'react';
import { CloudUpload, KeyRound } from 'lucide-react';
import { LOGINS, type Login } from '../../data/shops';
import { backUpNow, changePassword, passwordProblem, storageStatus, type StorageStatus } from '../../lib/auth';
import { dateTime } from '../../lib/format';
import { Badge, Button, Field, Modal, Panel, useToast } from '../../components/ui';

const message = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong');

/** The three logins and their passwords. Changing one needs the internet. */
export const AccessPanel: React.FC = () => {
  const [changing, setChanging] = useState<Login | null>(null);
  return (
    <Panel title="Logins & Passwords">
      <div className="space-y-2">
        {LOGINS.map((l) => (
          <div key={l.username} className="flex flex-wrap items-center gap-2 rounded-2xl bg-white/50 p-3 ring-1 ring-brand-100">
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold text-slate-800">{l.name}</div>
              <div className="text-xs text-slate-500">{l.place}</div>
            </div>
            <Button size="sm" icon={KeyRound} onClick={() => setChanging(l)}>
              Change password
            </Button>
          </div>
        ))}
      </div>
      {changing && <PasswordForm login={changing} onClose={() => setChanging(null)} />}
    </Panel>
  );
};

const PasswordForm: React.FC<{ login: Login; onClose: () => void }> = ({ login, onClose }) => {
  const toast = useToast();
  const [f, setF] = useState({ owner: '', next: '', again: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const isOwner = login.role === 'admin';

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const problem = passwordProblem(f.next) ?? (f.next !== f.again ? 'The two new passwords are different' : null);
    if (problem) return setError(problem);
    setBusy(true);
    try {
      await changePassword(login.username, f.owner, f.next);
      toast(`${login.name} password changed`);
      onClose();
    } catch (err) {
      setError(message(err));
      setBusy(false);
    }
  };

  return (
    <Modal open onClose={onClose} title={`${login.name} password`} icon={KeyRound} width="max-w-sm">
      <form onSubmit={save} className="space-y-4">
        {(
          [
            ['owner', isOwner ? 'Current password' : 'Owner password', 'current-password'],
            ['next', `New ${login.name} password`, 'new-password'],
            ['again', 'New password again', 'new-password'],
          ] as const
        ).map(([k, label, autoComplete]) => (
          <Field key={k} label={label} hint={k === 'next' ? 'At least 10 characters' : undefined}>
            <input
              required
              type="password"
              autoComplete={autoComplete}
              value={f[k]}
              onChange={(e) => {
                setF((s) => ({ ...s, [k]: e.target.value }));
                setError('');
              }}
              className="field"
            />
          </Field>
        ))}
        <p className="text-xs text-slate-500">
          {isOwner ? 'Other devices signed in as the owner will be signed out.' : `Every ${login.name} device will ask for the new password.`}
        </p>
        {error && <p className="text-sm font-semibold text-rose-600">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={busy}>
            Save
          </Button>
        </div>
      </form>
    </Modal>
  );
};

/** Google Drive: product photos, uploaded files and the nightly backup. */
export const StoragePanel: React.FC = () => {
  const toast = useToast();
  const [s, setS] = useState<StorageStatus | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => void storageStatus().then(setS, () => {}), []);

  const run = async () => {
    setBusy(true);
    try {
      setS(await backUpNow());
      toast('Backup saved to Google Drive');
    } catch (e) {
      toast(message(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel title="Google Drive">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={!s ? 'neutral' : s.connected ? 'good' : 'warn'}>{!s ? 'Checking' : s.connected ? 'Connected' : 'Not connected'}</Badge>
          {s?.connected && <span className="text-xs text-slate-500">{s.lastBackup ? `Last backup ${dateTime(new Date(s.lastBackup).toISOString())}` : 'No backup yet'}</span>}
        </div>
        {s?.connected && (
          <p className="text-xs text-slate-500">
            Full backup every Monday and Thursday, newest 3 kept. {s.lastFullBackup ? `Last one ${dateTime(new Date(s.lastFullBackup).toISOString())}` : 'None yet'}
          </p>
        )}
        {s?.error && <p className="text-sm text-rose-600">Last backup failed: {s.error}</p>}
        {s?.connected && (
          <Button size="sm" icon={CloudUpload} onClick={run} disabled={busy}>
            Back up now
          </Button>
        )}
      </div>
    </Panel>
  );
};
