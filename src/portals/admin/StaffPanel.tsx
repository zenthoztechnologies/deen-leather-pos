import React, { useCallback, useEffect, useState } from 'react';
import { CloudUpload, KeyRound, UserPlus } from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { useAuth } from '../../context/AuthContext';
import {
  addAccount,
  backUpNow,
  listAccounts,
  passwordProblem,
  setAccountActive,
  setAccountPassword,
  storageStatus,
  type Account,
  type StorageStatus,
} from '../../lib/auth';
import { dateTime } from '../../lib/format';
import type { Role } from '../../types/pos';
import { Badge, Button, Field, Modal, Panel, Segmented, useToast } from '../../components/ui';

const message = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong');

/** Who can sign in. Changes need the internet, since accounts are kept on the server. */
export const StaffPanel: React.FC = () => {
  const { outlets } = useStore();
  const { user } = useAuth();
  const toast = useToast();
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [problem, setProblem] = useState('');
  const [editing, setEditing] = useState<Account | 'new' | null>(null);

  const refresh = useCallback(
    () =>
      listAccounts().then(
        (a) => {
          setAccounts(a);
          setProblem('');
        },
        (e) => setProblem(message(e))
      ),
    []
  );
  useEffect(() => void refresh(), [refresh]);

  const toggle = async (a: Account) => {
    try {
      await setAccountActive(a.username, !a.active);
      toast(a.active ? `${a.name} can no longer sign in` : `${a.name} can sign in again`);
      await refresh();
    } catch (e) {
      toast(message(e), 'error');
    }
  };

  return (
    <Panel
      title="Staff Accounts"
      actions={
        <Button size="sm" icon={UserPlus} onClick={() => setEditing('new')}>
          Add account
        </Button>
      }
    >
      {problem && <p className="text-sm text-rose-600">{problem}</p>}
      <div className="space-y-2">
        {accounts?.map((a) => (
          <div key={a.username} className="flex flex-wrap items-center gap-2 rounded-2xl bg-white/50 p-3 ring-1 ring-brand-100">
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold text-slate-800">{a.name}</div>
              <div className="text-xs text-slate-500">
                {a.username} · {a.role === 'admin' ? 'Owner' : outlets.find((o) => o.id === a.outletId)?.shortName ?? 'Cashier'}
              </div>
            </div>
            {!a.active && <Badge tone="bad">Turned off</Badge>}
            <Button size="sm" variant="ghost" icon={KeyRound} onClick={() => setEditing(a)}>
              New password
            </Button>
            {a.username !== user?.username && (
              <Button size="sm" variant="ghost" onClick={() => toggle(a)}>
                {a.active ? 'Turn off' : 'Turn on'}
              </Button>
            )}
          </div>
        ))}
      </div>
      {editing && (
        <AccountForm
          account={editing === 'new' ? undefined : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            void refresh();
          }}
        />
      )}
    </Panel>
  );
};

const AccountForm: React.FC<{ account?: Account; onClose: () => void; onSaved: () => void }> = ({ account, onClose, onSaved }) => {
  const { outlets } = useStore();
  const toast = useToast();
  const [f, setF] = useState({ name: '', username: '', role: 'cashier' as Role, outletId: outlets.find((o) => !o.isWarehouse)?.id ?? '', password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const weak = passwordProblem(f.password);
    if (weak) return setError(weak);
    setBusy(true);
    try {
      if (account) await setAccountPassword(account.username, f.password);
      else {
        const { password, outletId, ...rest } = f;
        await addAccount({ ...rest, outletId: f.role === 'cashier' ? outletId : undefined }, password);
      }
      toast(account ? `New password set for ${account.name}` : `${f.name} can now sign in`);
      onSaved();
    } catch (err) {
      setError(message(err));
      setBusy(false);
    }
  };

  return (
    <Modal open onClose={onClose} title={account ? `New password for ${account.name}` : 'Add account'}>
      <form onSubmit={save} className="space-y-4">
        {!account && (
          <>
            <Field as="div" label="Type">
              <Segmented
                value={f.role}
                onChange={(role) => setF((s) => ({ ...s, role }))}
                options={[
                  { value: 'cashier', label: 'Cashier' },
                  { value: 'admin', label: 'Owner' },
                ]}
              />
            </Field>
            <Field label="Name">
              <input required value={f.name} onChange={(e) => setF((s) => ({ ...s, name: e.target.value }))} className="field" />
            </Field>
            <Field label="Username">
              <input required autoComplete="off" value={f.username} onChange={(e) => setF((s) => ({ ...s, username: e.target.value }))} className="field" />
            </Field>
            {f.role === 'cashier' && (
              <Field label="Store">
                <select value={f.outletId} onChange={(e) => setF((s) => ({ ...s, outletId: e.target.value }))} className="field">
                  {outlets
                    .filter((o) => !o.isWarehouse)
                    .map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.shortName}
                      </option>
                    ))}
                </select>
              </Field>
            )}
          </>
        )}
        <Field label="Password" hint="At least 10 characters">
          <input
            required
            type="password"
            autoComplete="new-password"
            value={f.password}
            onChange={(e) => {
              setF((s) => ({ ...s, password: e.target.value }));
              setError('');
            }}
            className="field"
          />
        </Field>
        {account && <p className="text-xs text-slate-500">This signs {account.name} out on every device.</p>}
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

/** Google Cloud Storage: product photos and the nightly backup. */
export const StoragePanel: React.FC = () => {
  const toast = useToast();
  const [s, setS] = useState<StorageStatus | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => void storageStatus().then(setS, () => {}), []);

  const run = async () => {
    setBusy(true);
    try {
      setS(await backUpNow());
      toast('Backup saved to Google storage');
    } catch (e) {
      toast(message(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel title="Google Storage">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={!s ? 'neutral' : s.connected ? 'good' : 'warn'}>{!s ? 'Checking' : s.connected ? 'Connected' : 'Not connected'}</Badge>
          {s?.connected && <span className="text-xs text-slate-500">{s.lastBackup ? `Last backup ${dateTime(new Date(s.lastBackup).toISOString())}` : 'No backup yet'}</span>}
        </div>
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
