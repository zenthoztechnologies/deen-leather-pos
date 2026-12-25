import React, { useEffect, useState } from 'react';
import { Mail, Save } from 'lucide-react';
import { api } from '../../lib/auth';
import { dateTime } from '../../lib/format';
import { Button, Field, Panel, Toggle, useToast } from '../../components/ui';

interface EmailSettings {
  address: string;
  monthly: boolean;
  stock: boolean;
  sentAt: number | null;
  figuresAt: number | null;
  error: string | null;
}
const message = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong');
const post = (path: string, body?: unknown) =>
  api<EmailSettings>(path, { method: 'POST', ...(body !== undefined && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) });

/** Where the monthly report and stock alerts are emailed. Kept on the server, which sends them. */
export const EmailPanel: React.FC = () => {
  const toast = useToast();
  const [s, setS] = useState<EmailSettings | null>(null);
  const [saved, setSaved] = useState<EmailSettings | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const show = (x: EmailSettings) => {
    setS(x);
    setSaved(x);
    setError(x.error ?? '');
  };
  useEffect(() => void api<EmailSettings>('/api/email').then(show, (e) => setError(message(e))), []);

  const run = async (work: () => Promise<EmailSettings>, done: string) => {
    setBusy(true);
    setError('');
    try {
      show(await work());
      toast(done);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  };
  const changed = !!s && !!saved && (s.address !== saved.address || s.monthly !== saved.monthly || s.stock !== saved.stock);
  const save = () => post('/api/email', { address: s!.address.trim(), monthly: s!.monthly, stock: s!.stock });

  return (
    <Panel title="Email Reports & Alerts">
      {s && (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void run(save, 'Email settings saved');
          }}
        >
          <Field label="Send to">
            <input required type="email" value={s.address} onChange={(e) => setS({ ...s, address: e.target.value })} className="field" />
          </Field>
          <Toggle checked={s.monthly} onChange={(monthly) => setS({ ...s, monthly })} label="Monthly report" description="On the 1st at 8 am, for the month before" />
          <Toggle checked={s.stock} onChange={(stock) => setS({ ...s, stock })} label="Low stock alerts" description="At 8 am, only when more products run low" />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="sm" variant="primary" icon={Save} disabled={busy || !changed}>
              Save
            </Button>
            <Button
              type="button"
              size="sm"
              icon={Mail}
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  if (changed) await save();
                  return post('/api/email/test');
                }, `Test email sent to ${s.address}`)
              }
            >
              Send test email
            </Button>
          </div>
          {s.sentAt && <p className="text-xs text-slate-500">Last email sent {dateTime(new Date(s.sentAt).toISOString())}</p>}
        </form>
      )}
      {error && <p className="mt-3 text-sm text-rose-600">{error}</p>}
    </Panel>
  );
};
