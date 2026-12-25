import React, { useMemo, useState } from 'react';
import { Search, Sparkles, UserPlus, Users } from 'lucide-react';
import type { Customer } from '../../types/pos';
import { useActions, useStore } from '../../context/StoreContext';
import { initials } from '../../lib/format';
import { Avatar, Button, EmptyState, Field, Modal, useToast } from '../../components/ui';

/** Two customers can't share one mobile number: it's how the till finds them. */
export const findDuplicatePhone = (customers: Customer[], phone: string, exceptId?: string) => {
  const digits = phone.replace(/\D/g, '').replace(/^94/, '0');
  if (digits.length < 7) return undefined;
  return customers.find((c) => c.id !== exceptId && c.phone.replace(/\D/g, '').replace(/^94/, '0') === digits);
};

export const CustomerForm: React.FC<{ onSaved: (c: Customer) => void; onCancel: () => void; initialName?: string }> = ({ onSaved, onCancel, initialName = '' }) => {
  const { saveCustomer } = useActions();
  const { customers } = useStore();
  const toast = useToast();
  const [name, setName] = useState(initialName);
  const [companyName, setCompanyName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [notes, setNotes] = useState('');

  const duplicate = findDuplicatePhone(customers, phone);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !phone.trim() || duplicate) return;
    const c = saveCustomer({
      name: name.trim(),
      companyName: companyName.trim() || undefined,
      phone: phone.trim(),
      email: email.trim() || undefined,
      notes: notes.trim() || undefined,
      creditLimit: 50000,
      balance: 0,
      points: 0,
    });
    toast(`${c.name} added`);
    onSaved(c);
  };

  return (
    <form onSubmit={submit} className="space-y-3">
      <Field label="Full name">
        <input autoFocus value={name} onChange={(e) => setName(e.target.value)} className="field" placeholder="e.g. Mohamed Rizvi" required />
      </Field>
      <Field label="Workshop / Business name (Optional)">
        <input value={companyName} onChange={(e) => setCompanyName(e.target.value)} className="field" placeholder="e.g. Rizvi Sofa Works" />
      </Field>
      <Field label="Mobile number">
        <input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" className="field" placeholder="077 123 4567" required />
        {duplicate && <span className="mt-1 block text-xs font-semibold text-rose-600">This number already belongs to {duplicate.name}.</span>}
      </Field>
      <Field label="Email" hint="Optional">
        <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="field" placeholder="name@example.com" />
      </Field>
      <Field label="Preferences & Workshop notes" hint="Optional">
        <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} className="field resize-none" placeholder="e.g. Regular buyer of grass carpets & foam" />
      </Field>
      <div className="flex justify-end gap-2 pt-1">
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" disabled={!name.trim() || !phone.trim() || !!duplicate}>
          Save customer
        </Button>
      </div>
    </form>
  );
};

export const CustomerPicker: React.FC<{ open: boolean; onClose: () => void; onPick: (c: Customer | null) => void }> = ({ open, onClose, onPick }) => {
  const { customers } = useStore();
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);

  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    const digits = s.replace(/\D/g, '');
    return customers.filter(
      (c) => !s || c.name.toLowerCase().includes(s) || c.companyName?.toLowerCase().includes(s) || (digits && c.phone.replace(/\D/g, '').includes(digits))
    );
  }, [customers, q]);

  const close = () => {
    setQ('');
    setAdding(false);
    onClose();
  };
  const pick = (c: Customer | null) => {
    onPick(c);
    close();
  };

  return (
    <Modal open={open} onClose={close} title={adding ? 'New customer' : 'Choose customer'} icon={adding ? UserPlus : Users} width="max-w-md">
      {adding ? (
        <CustomerForm onSaved={(c) => pick(c)} onCancel={() => setAdding(false)} initialName={/\d/.test(q) ? '' : q} />
      ) : (
        <div className="space-y-3">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-brand-400" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name or phone" className="field pl-10" />
          </div>
          <div className="max-h-[50vh] space-y-1 overflow-y-auto">
            {list.map((c) => (
              <button key={c.id} onClick={() => pick(c)} className="flex w-full items-center gap-3 rounded-2xl p-2.5 text-left transition-colors hover:bg-white/80">
                <Avatar text={initials(c.name)} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold text-slate-800">{c.name}</div>
                  <div className="truncate text-xs text-slate-500">
                    {c.phone}
                    {c.companyName ? ` · ${c.companyName}` : ''}
                  </div>
                </div>
                <div className="flex items-center gap-1 text-xs font-semibold text-slate-500">
                  <Sparkles className="size-3 text-amber-500" />
                  {c.points.toLocaleString()}
                </div>
              </button>
            ))}
            {list.length === 0 && <EmptyState icon={Users} title="No match" text="Add them as a new customer." />}
          </div>
          <div className="flex gap-2 border-t border-brand-100/70 pt-3">
            <Button className="flex-1" onClick={() => pick(null)}>
              Walk-in customer
            </Button>
            <Button className="flex-1" variant="primary" icon={UserPlus} onClick={() => setAdding(true)}>
              New customer
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
};
