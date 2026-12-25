import React, { useDeferredValue, useMemo, useState } from 'react';
import {
  Banknote,
  Building,
  CheckCircle2,
  ChevronRight,
  Download,
  FilePlus,
  Mail,
  MapPin,
  Pencil,
  Phone,
  Plus,
  Receipt,
  Search,
  Trash2,
  Truck,
  Wallet,
  X,
} from 'lucide-react';
import type { Supplier, SupplierBill } from '../../types/pos';
import { useActions, useStore } from '../../context/StoreContext';
import { dateTime, lkr, num } from '../../lib/format';
import { Badge, Button, cx, EmptyState, Field, Modal, PageHeader, Panel, useToast } from '../../components/ui';
import { adminPage, downloadCsv } from './shared';

export const Suppliers: React.FC = () => {
  const { suppliers, supplierBills, outlets, products } = useStore();
  const [selectedProductId, setSelectedProductId] = useState<string>('');
  const { saveSupplier, deleteSupplier, addSupplierBill, recordSupplierPayment } = useActions();
  const toast = useToast();

  const [q, setQ] = useState('');
  const [editingSupplier, setEditingSupplier] = useState<Supplier | null>(null);
  const [isNewSupplier, setIsNewSupplier] = useState(false);
  const [activeSupplierBills, setActiveSupplierBills] = useState<Supplier | null>(null);
  const [newBillSupplier, setNewBillSupplier] = useState<Supplier | null>(null);
  const [paySupplier, setPaySupplier] = useState<Supplier | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // New Supplier Form State
  const [formName, setFormName] = useState('');
  const [formContact, setFormContact] = useState('');
  const [formPhone, setFormPhone] = useState('');
  const [formEmail, setFormEmail] = useState('');
  const [formAddress, setFormAddress] = useState('');
  const [formMaterials, setFormMaterials] = useState('');
  const [formTerms, setFormTerms] = useState('');
  const [formBalance, setFormBalance] = useState('0');

  // New Supplier Bill Form State
  const [billNo, setBillNo] = useState('');
  const [billOutlet, setBillOutlet] = useState(outlets[0]?.id || 'store-warehouse');
  const [billDesc, setBillDesc] = useState('');
  const [billQty, setBillQty] = useState('10');
  const [billUnit, setBillUnit] = useState('meter');
  const [billRate, setBillRate] = useState('1500');
  const [billPaid, setBillPaid] = useState('0');
  const [billNotes, setBillNotes] = useState('');

  const handleSelectProduct = (prodId: string) => {
    setSelectedProductId(prodId);
    if (!prodId || prodId === 'custom') {
      return;
    }
    const match = products.find((p) => p.id === prodId);
    if (match) {
      setBillDesc(match.name);
      setBillUnit(match.baseUnit);
      setBillRate(String(match.costPrice));
    }
  };

  const dq = useDeferredValue(q.trim().toLowerCase());

  // Validation: no two suppliers with the same name, no paying more than is owed, no bill paid beyond its total.
  const nameTaken = (suppliers || []).find(
    (sp) => sp.id !== editingSupplier?.id && sp.name.trim().toLowerCase() === formName.trim().toLowerCase()
  );
  const supplierValid = !!formName.trim() && !!formContact.trim() && !nameTaken;
  const billTotal = (parseFloat(billQty) || 0) * (parseFloat(billRate) || 0);
  const billPaidNum = parseFloat(billPaid) || 0;
  const billNoTaken = !!newBillSupplier && (supplierBills || []).some(
    (b) => b.supplierId === newBillSupplier.id && b.billNo.trim().toLowerCase() === billNo.trim().toLowerCase()
  );
  const billProblem = !billNo.trim()
    ? 'Enter the supplier bill number'
    : billNoTaken
    ? 'This bill number is already logged for this supplier'
    : billTotal <= 0
    ? 'Enter a quantity and unit cost'
    : billPaidNum < 0 || billPaidNum > billTotal
    ? 'Amount paid cannot be more than the bill total'
    : null;
  const payNum = parseFloat(payAmount) || 0;
  const payValid = !!paySupplier && payNum > 0 && payNum <= paySupplier.balance + 0.001;

  const list = useMemo(() => {
    return (suppliers || []).filter(
      (s) =>
        !dq ||
        s.name.toLowerCase().includes(dq) ||
        s.contactPerson.toLowerCase().includes(dq) ||
        s.phone.includes(dq) ||
        s.materialsSupplied.toLowerCase().includes(dq)
    );
  }, [suppliers, dq]);

  const totalOwed = useMemo(
    () => (suppliers || []).reduce((sum, s) => sum + s.balance, 0),
    [suppliers]
  );

  const openNewSupplierModal = () => {
    setEditingSupplier(null);
    setIsNewSupplier(true);
    setFormName('');
    setFormContact('');
    setFormPhone('');
    setFormEmail('');
    setFormAddress('');
    setFormMaterials('');
    setFormTerms('Cheque 30 days');
    setFormBalance('0');
  };

  const openEditSupplierModal = (s: Supplier) => {
    setEditingSupplier(s);
    setIsNewSupplier(false);
    setFormName(s.name);
    setFormContact(s.contactPerson);
    setFormPhone(s.phone);
    setFormEmail(s.email || '');
    setFormAddress(s.address || '');
    setFormMaterials(s.materialsSupplied);
    setFormTerms(s.paymentTerms || '');
    setFormBalance(String(s.balance));
  };

  const handleSaveSupplier = (e: React.FormEvent) => {
    e.preventDefault();
    if (!supplierValid) return;

    saveSupplier({
      id: editingSupplier?.id,
      name: formName.trim(),
      contactPerson: formContact.trim(),
      phone: formPhone.trim(),
      email: formEmail.trim() || undefined,
      address: formAddress.trim() || undefined,
      materialsSupplied: formMaterials.trim() || 'General Leather & Upholstery Supplies',
      paymentTerms: formTerms.trim() || undefined,
      balance: Math.max(0, parseFloat(formBalance) || 0),
      createdAt: editingSupplier?.createdAt,
    });

    toast(editingSupplier ? 'Supplier details updated' : 'New supplier added');
    setEditingSupplier(null);
    setIsNewSupplier(false);
  };

  const handleDeleteSupplier = (id: string) => {
    deleteSupplier(id);
    toast('Supplier removed');
    setConfirmDeleteId(null);
  };

  const openNewBill = (sp: Supplier) => {
    setSelectedProductId('');
    setNewBillSupplier(sp);
    setBillNo(`INV-${Date.now().toString().slice(-5)}`);
    setBillDesc(`${sp.materialsSupplied.split(',')[0]} batch`);
    setBillQty('10');
    setBillUnit('meter');
    setBillRate('1500');
    setBillPaid('0');
    setBillNotes('');
  };

  const handleCreateSupplierBill = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newBillSupplier || billProblem) return;

    const qty = parseFloat(billQty) || 0;
    const rate = parseFloat(billRate) || 0;
    const total = Math.round(qty * rate * 100) / 100;
    const paid = billPaidNum;

    addSupplierBill({
      supplierId: newBillSupplier.id,
      supplierName: newBillSupplier.name,
      billNo: billNo.trim(),
      outletId: billOutlet,
      date: new Date().toISOString(),
      items: [
        {
          description: billDesc.trim() || 'Materials delivery',
          qty,
          unit: billUnit,
          unitPrice: rate,
          total,
        },
      ],
      total,
      paid,
      status: paid >= total ? 'paid' : paid > 0 ? 'partial' : 'pending',
      notes: billNotes.trim() || undefined,
    });

    toast(`Purchase invoice ${billNo} logged and supplier balance updated`);
    setNewBillSupplier(null);
  };

  const handleRecordPayment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!paySupplier || !payValid) return;
    const amount = payNum;

    recordSupplierPayment(paySupplier.id, amount);
    toast(`Payment of ${lkr(amount)} recorded for ${paySupplier.name}`);
    setPaySupplier(null);
    setPayAmount('');
  };

  const exportSuppliersCsv = () => {
    downloadCsv('deen-leather-suppliers.csv', [
      ['Supplier Name', 'Contact Person', 'Phone', 'Email', 'Address', 'Materials Supplied', 'Balance Owed (LKR)', 'Payment Terms'],
      ...(suppliers || []).map((s) => [
        s.name,
        s.contactPerson,
        s.phone,
        s.email || '',
        s.address || '',
        s.materialsSupplied,
        s.balance.toFixed(2),
        s.paymentTerms || '',
      ]),
    ]);
  };

  return (
    <div className={adminPage}>
      <PageHeader
        title="Supplier Management"
        subtitle="Manage leather, carpet, foam, hardware & glue suppliers, purchase bills and payment terms."
        actions={
          <div className="flex items-center gap-2">
            <Button icon={Download} onClick={exportSuppliersCsv}>
              Export CSV
            </Button>
            <Button variant="primary" icon={Plus} onClick={openNewSupplierModal}>
              New Supplier
            </Button>
          </div>
        }
      />

      {/* Summary Stats */}
      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="tile rounded-2xl p-4">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
            <Truck className="size-4 text-brand-500" />
            Active Suppliers
          </div>
          <div className="mt-1.5 text-xl font-bold tracking-tight text-slate-900">
            {suppliers?.length || 0}
          </div>
        </div>

        <div className="tile rounded-2xl p-4">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
            <Wallet className="size-4 text-rose-500" />
            Total Balance Owed
          </div>
          <div className="mt-1.5 truncate text-xl font-bold tracking-tight text-rose-600">{lkr(totalOwed)}</div>
        </div>

        <div className="tile rounded-2xl p-4">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
            <Receipt className="size-4 text-brand-500" />
            Purchase Bills Logged
          </div>
          <div className="mt-1.5 text-xl font-bold tracking-tight text-slate-900">
            {supplierBills?.length || 0} bills
          </div>
        </div>

        <div className="tile rounded-2xl p-4">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
            <CheckCircle2 className="size-4 text-emerald-500" />
            Fully Settled
          </div>
          <div className="mt-1.5 text-xl font-bold tracking-tight text-slate-900">
            {(suppliers || []).filter((sp) => sp.balance <= 0).length} suppliers
          </div>
        </div>
      </div>

      <Panel padded={false}>
        {/* Search header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-brand-100/70 p-4">
          <div className="relative w-full sm:max-w-sm">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-brand-400" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search supplier, contact, phone, materials..."
              className="field pl-10"
            />
          </div>
          <span className="text-xs font-medium text-slate-500">
            Showing {list.length} of {suppliers.length} suppliers
          </span>
        </div>

        {/* Suppliers Grid */}
        <div className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-3">
          {list.map((s) => (
            <div
              key={s.id}
              className="tile flex flex-col justify-between rounded-2xl p-4 transition-all hover:shadow-md hover:ring-1 hover:ring-brand-200"
            >
              <div>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="font-bold text-slate-900 line-clamp-1">{s.name}</h3>
                    <div className="text-xs font-semibold text-brand-700">{s.contactPerson}</div>
                  </div>
                  {s.balance > 0 ? (
                    <Badge tone="bad">Due {lkr(s.balance)}</Badge>
                  ) : (
                    <Badge tone="good">Settled</Badge>
                  )}
                </div>

                <div className="mt-3 space-y-1.5 text-xs text-slate-600">
                  <div className="flex items-center gap-2">
                    <Phone className="size-3.5 text-slate-400" />
                    <span>{s.phone}</span>
                  </div>
                  {s.email && (
                    <div className="flex items-center gap-2 truncate">
                      <Mail className="size-3.5 text-slate-400" />
                      <span className="truncate">{s.email}</span>
                    </div>
                  )}
                  {s.address && (
                    <div className="flex items-center gap-2 truncate">
                      <MapPin className="size-3.5 text-slate-400" />
                      <span className="truncate">{s.address}</span>
                    </div>
                  )}
                </div>

                <div className="mt-3 rounded-xl bg-slate-50 p-2.5 text-xs ring-1 ring-slate-100">
                  <div className="font-bold text-slate-700">Supplies:</div>
                  <div className="text-slate-600 line-clamp-2">{s.materialsSupplied}</div>
                  {s.paymentTerms && (
                    <div className="mt-1 text-[11px] text-slate-400 font-medium">Terms: {s.paymentTerms}</div>
                  )}
                </div>
              </div>

              {/* Action Buttons */}
              <div className="mt-4 flex flex-wrap items-center justify-between gap-1.5 border-t border-brand-100/60 pt-3">
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => openNewBill(s)}
                    className="rounded-lg bg-brand-50 px-2 py-1 text-xs font-bold text-brand-700 ring-1 ring-brand-200 hover:bg-brand-100"
                    title="Log new incoming purchase bill"
                  >
                    + Bill
                  </button>

                  {s.balance > 0 && (
                    <button
                      onClick={() => {
                        setPaySupplier(s);
                        setPayAmount(String(s.balance));
                      }}
                      className="rounded-lg bg-emerald-50 px-2 py-1 text-xs font-bold text-emerald-700 ring-1 ring-emerald-200 hover:bg-emerald-100"
                      title="Record payment made to supplier"
                    >
                      Pay
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-1">
                  <button
                    onClick={() => setActiveSupplierBills(s)}
                    className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                    title="View purchase history"
                  >
                    <Receipt className="size-4" />
                  </button>
                  <button
                    onClick={() => openEditSupplierModal(s)}
                    className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                    title="Edit supplier details"
                  >
                    <Pencil className="size-4" />
                  </button>
                  <button
                    onClick={() => setConfirmDeleteId(s.id)}
                    className="rounded-lg p-1 text-rose-500 hover:bg-rose-50"
                    title="Delete supplier"
                    aria-label={`Delete ${s.name}`}
                  >
                    <Trash2 className="size-4" />
                  </button>
                </div>
              </div>
            </div>
          ))}

          {list.length === 0 && (
            <div className="col-span-full py-12 text-center text-slate-400">
              <EmptyState
                icon={Truck}
                title="No suppliers found"
                text="Click 'New Supplier' above to add your first supplier."
              />
            </div>
          )}
        </div>
      </Panel>

      {/* Add / Edit Supplier Modal */}
      <Modal
        open={isNewSupplier || !!editingSupplier}
        onClose={() => {
          setIsNewSupplier(false);
          setEditingSupplier(null);
        }}
        title={isNewSupplier ? 'Add New Supplier' : `Edit ${editingSupplier?.name}`}
        icon={Truck}
        width="max-w-xl"
        footer={
          <>
            <Button
              variant="ghost"
              onClick={() => {
                setIsNewSupplier(false);
                setEditingSupplier(null);
              }}
            >
              Cancel
            </Button>
            <Button type="submit" form="supplier-form" variant="primary" disabled={!supplierValid}>
              Save Supplier
            </Button>
          </>
        }
      >
        <form id="supplier-form" onSubmit={handleSaveSupplier} className="grid gap-3 sm:grid-cols-2">
          <Field label="Supplier / Company Name" className="sm:col-span-2">
            <input
              required
              value={formName}
              onChange={(e) => setFormName(e.target.value)}
              className="field"
              placeholder="e.g. Lanka Rexine & Synthetic Mills"
            />
            {nameTaken && <span className="mt-1 block text-xs font-semibold text-rose-600">A supplier with this name already exists.</span>}
          </Field>

          <Field label="Contact Person">
            <input
              required
              value={formContact}
              onChange={(e) => setFormContact(e.target.value)}
              className="field"
              placeholder="e.g. Mr. Asoka Wickramasinghe"
            />
          </Field>

          <Field label="Phone Number">
            <input
              required
              value={formPhone}
              onChange={(e) => setFormPhone(e.target.value)}
              className="field"
              placeholder="e.g. +94 11 254 8899"
            />
          </Field>

          <Field label="Email Address">
            <input
              type="email"
              value={formEmail}
              onChange={(e) => setFormEmail(e.target.value)}
              className="field"
              placeholder="e.g. sales@supplier.lk"
            />
          </Field>

          <Field label="Payment Terms">
            <input
              value={formTerms}
              onChange={(e) => setFormTerms(e.target.value)}
              className="field"
              placeholder="e.g. Cheque 30 days / COD / Net 15"
            />
          </Field>

          <Field label="Factory / Warehouse Address" className="sm:col-span-2">
            <input
              value={formAddress}
              onChange={(e) => setFormAddress(e.target.value)}
              className="field"
              placeholder="e.g. Industrial Zone, Kelaniya"
            />
          </Field>

          <Field label="Materials Supplied" className="sm:col-span-2">
            <textarea
              rows={2}
              value={formMaterials}
              onChange={(e) => setFormMaterials(e.target.value)}
              className="field"
              placeholder="e.g. Grass Carpets 10mm-50mm, Exhibition Felt, PVC Vinyl Runners"
            />
          </Field>

          <Field label={editingSupplier ? 'Current Balance Owed (LKR)' : 'Opening Balance Owed (LKR)'} className="sm:col-span-2">
            <input
              type="number"
              step="any"
              value={formBalance}
              onChange={(e) => setFormBalance(e.target.value)}
              className="field font-bold"
              placeholder="0"
            />
          </Field>
        </form>
      </Modal>

      {/* Log Purchase Bill Modal */}
      <Modal
        open={!!newBillSupplier}
        onClose={() => setNewBillSupplier(null)}
        title={`Record Purchase from ${newBillSupplier?.name}`}
        icon={Receipt}
        width="max-w-lg"
        footer={
          <>
            <Button variant="ghost" onClick={() => setNewBillSupplier(null)}>
              Cancel
            </Button>
            <Button type="submit" form="supplier-bill-form" variant="primary" disabled={!!billProblem}>
              Log Purchase Bill
            </Button>
          </>
        }
      >
        <form id="supplier-bill-form" onSubmit={handleCreateSupplierBill} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Supplier Bill / Invoice No.">
              <input
                required
                value={billNo}
                onChange={(e) => setBillNo(e.target.value)}
                className="field font-mono"
                placeholder="e.g. RT-INV-9921"
              />
            </Field>
            <Field label="Receiving Outlet / Warehouse">
              <select
                value={billOutlet}
                onChange={(e) => setBillOutlet(e.target.value)}
                className="field"
              >
                {outlets.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.shortName}
                  </option>
                ))}
              </select>
            </Field>
          </div>

                    {/* Supplier Product Dropdown */}
          <Field label="Choose from Catalog / Materials (or type below)">
            <select
              value={selectedProductId}
              onChange={(e) => handleSelectProduct(e.target.value)}
              className="field"
            >
              <option value="">-- Select matching product to auto-fill --</option>
              {products
                .filter(
                  (p) =>
                    !newBillSupplier ||
                    p.supplierId === newBillSupplier.id ||
                    p.brand.toLowerCase().includes(newBillSupplier.name.toLowerCase()) ||
                    newBillSupplier.materialsSupplied.toLowerCase().includes(p.category.toLowerCase())
                )
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.brand}) – {p.baseUnit} @ LKR {p.costPrice}
                  </option>
                ))}
              <option value="custom">Enter custom / new material manually</option>
            </select>
          </Field>

          <Field label="Item Description">
            <input
              required
              value={billDesc}
              onChange={(e) => setBillDesc(e.target.value)}
              className="field"
              placeholder="e.g. Grass Carpet 25mm rolls"
            />
          </Field>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Field label="Quantity">
              <input
                type="number"
                step="any"
                value={billQty}
                onChange={(e) => setBillQty(e.target.value)}
                className="field font-bold"
              />
            </Field>
            <Field label="Unit">
              <select
                value={billUnit}
                onChange={(e) => setBillUnit(e.target.value)}
                className="field"
              >
                <option value="meter">Meters</option>
                <option value="roll">Rolls</option>
                <option value="sheet">Sheets</option>
                <option value="can">Cans</option>
                <option value="pkt">Packets</option>
                <option value="sq.ft">Sq.Ft</option>
                <option value="pcs">Pieces</option>
              </select>
            </Field>
            <Field label="Unit Cost (LKR)" className="col-span-2 sm:col-span-1">
              <input
                type="number"
                step="any"
                value={billRate}
                onChange={(e) => setBillRate(e.target.value)}
                className="field font-bold"
              />
            </Field>
          </div>

          <div className="tile flex items-center justify-between rounded-xl p-3 bg-brand-50/50">
            <span className="text-xs font-semibold text-slate-600">Total Purchase Value:</span>
            <span className="text-lg font-bold text-slate-900">{lkr(billTotal)}</span>
          </div>

          <Field label="Amount Paid Advance / Immediate (LKR)">
            <input
              type="number"
              step="any"
              value={billPaid}
              onChange={(e) => setBillPaid(e.target.value)}
              className="field"
              placeholder="0 (leave 0 if full amount on credit)"
            />
          </Field>

          <Field label="Notes / Delivery remarks">
            <input
              value={billNotes}
              onChange={(e) => setBillNotes(e.target.value)}
              className="field"
              placeholder="e.g. Received at Mawilmada warehouse in good condition"
            />
          </Field>

          {billProblem && <p className="rounded-xl bg-rose-50 p-3 text-xs font-semibold text-rose-700 ring-1 ring-rose-200">{billProblem}</p>}
        </form>
      </Modal>

      {/* Record Payment to Supplier Modal */}
      <Modal
        open={!!paySupplier}
        onClose={() => setPaySupplier(null)}
        title={`Record Payment to ${paySupplier?.name}`}
        icon={Banknote}
        width="max-w-sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setPaySupplier(null)}>
              Cancel
            </Button>
            <Button type="submit" form="supplier-pay-form" variant="primary" disabled={!payValid}>
              Confirm Payment
            </Button>
          </>
        }
      >
        <form id="supplier-pay-form" onSubmit={handleRecordPayment} className="space-y-3">
          <div className="tile rounded-xl p-3 bg-rose-50/60">
            <div className="text-xs text-rose-700">Current Balance Owed:</div>
            <div className="text-xl font-bold text-rose-800">{lkr(paySupplier?.balance || 0)}</div>
          </div>

          <Field label="Payment Amount (LKR)">
            <input
              type="number"
              step="any"
              required
              value={payAmount}
              onChange={(e) => setPayAmount(e.target.value)}
              className="field text-lg font-bold"
              placeholder="e.g. 50000"
              autoFocus
            />
            {payNum > (paySupplier?.balance ?? 0) + 0.001 && (
              <span className="mt-1 block text-xs font-semibold text-rose-600">More than the {lkr(paySupplier?.balance ?? 0)} owed.</span>
            )}
          </Field>
        </form>
      </Modal>

            {/* Supplier Bills History & Statement Modal */}
      <Modal
        open={!!activeSupplierBills}
        onClose={() => setActiveSupplierBills(null)}
        title={activeSupplierBills ? `Account Ledger: ${activeSupplierBills.name}` : 'Supplier History'}
        subtitle={activeSupplierBills ? `Owed: ${lkr(activeSupplierBills.balance)} · Terms: ${activeSupplierBills.paymentTerms || 'Standard'}` : undefined}
        icon={Receipt}
        width="max-w-3xl"
        footer={
          activeSupplierBills ? (
            <div className="flex items-center justify-between w-full">
              <Button
                variant="secondary"
                icon={Download}
                size="sm"
                onClick={() => {
                  const bills = (supplierBills || []).filter((b) => b.supplierId === activeSupplierBills.id);
                  downloadCsv(
                    `supplier-ledger-${activeSupplierBills.name.toLowerCase().replace(/\s+/g, '-')}.csv`,
                    [
                      ['Bill No', 'Date', 'Outlet', 'Items', 'Total (LKR)', 'Paid (LKR)', 'Balance (LKR)', 'Status'],
                      ...bills.map((b) => [
                        b.billNo,
                        b.date,
                        outlets.find((o) => o.id === b.outletId)?.shortName || b.outletId,
                        b.items.map((i) => `${i.description} (${i.qty} ${i.unit})`).join('; '),
                        String(b.total),
                        String(b.paid),
                        String(Math.max(0, b.total - b.paid)),
                        b.status,
                      ]),
                    ]
                  );
                }}
              >
                Export Ledger (CSV)
              </Button>

              <div className="flex items-center gap-2">
                {activeSupplierBills.balance > 0 && (
                  <Button
                    variant="primary"
                    size="sm"
                    icon={Banknote}
                    onClick={() => {
                      setPaySupplier(activeSupplierBills);
                      setPayAmount(String(activeSupplierBills.balance));
                      setActiveSupplierBills(null);
                    }}
                  >
                    Record Payment ({lkr(activeSupplierBills.balance)})
                  </Button>
                )}
                <Button variant="ghost" size="sm" onClick={() => setActiveSupplierBills(null)}>
                  Close
                </Button>
              </div>
            </div>
          ) : undefined
        }
      >
        {activeSupplierBills && (
          <div className="space-y-4">
            {/* Quick Supplier Summary Card */}
            <div className="tile grid grid-cols-2 sm:grid-cols-4 gap-3 p-3 bg-brand-50/50 rounded-2xl text-xs">
              <div>
                <span className="text-slate-500 block">Contact:</span>
                <strong className="text-slate-900">{activeSupplierBills.contactPerson}</strong>
              </div>
              <div>
                <span className="text-slate-500 block">Phone:</span>
                <strong className="text-slate-900">{activeSupplierBills.phone}</strong>
              </div>
              <div>
                <span className="text-slate-500 block">Payment Terms:</span>
                <strong className="text-slate-900">{activeSupplierBills.paymentTerms || 'Standard'}</strong>
              </div>
              <div>
                <span className="text-slate-500 block">Total Outstanding:</span>
                <strong className="text-rose-700 font-bold text-sm">{lkr(activeSupplierBills.balance)}</strong>
              </div>
            </div>

            {/* Bills Ledger Table */}
            <div className="divide-y divide-brand-100/60 rounded-2xl bg-white ring-1 ring-brand-100/70 overflow-hidden">
              {(supplierBills || [])
                .filter((b) => b.supplierId === activeSupplierBills.id)
                .map((b) => {
                  const billBal = Math.max(0, Math.round((b.total - b.paid) * 100) / 100);
                  const receivingOutlet = outlets.find((o) => o.id === b.outletId)?.shortName || b.outletId;
                  return (
                    <div key={b.id} className="p-3 text-xs transition-colors hover:bg-slate-50/60">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-bold text-slate-900">{b.billNo}</span>
                          <span className="text-[11px] text-slate-400">· {receivingOutlet}</span>
                        </div>
                        <Badge tone={b.status === 'paid' ? 'good' : b.status === 'partial' ? 'warn' : 'bad'}>
                          {b.status === 'paid' ? 'Paid in Full' : b.status === 'partial' ? 'Partially Paid' : 'Pending / Unpaid'}
                        </Badge>
                      </div>

                      <div className="mt-1 flex items-center justify-between text-slate-500">
                        <span>Date: {dateTime(b.date)}</span>
                        <div className="space-x-2">
                          <span>Total: <strong className="text-slate-900">{lkr(b.total)}</strong></span>
                          {b.paid > 0 && <span>Paid: <strong className="text-emerald-700">{lkr(b.paid)}</strong></span>}
                          {billBal > 0 && <span>Due: <strong className="text-rose-600">{lkr(billBal)}</strong></span>}
                        </div>
                      </div>

                      <div className="mt-1.5 rounded-lg bg-slate-50 p-2 text-slate-700 font-medium space-y-0.5">
                        {b.items.map((item, idx) => (
                          <div key={idx} className="flex justify-between">
                            <span>• {item.description} ({item.qty} {item.unit} @ {lkr(item.unitPrice)})</span>
                            <span className="font-bold">{lkr(item.total)}</span>
                          </div>
                        ))}
                      </div>

                      {b.notes && <div className="mt-1 text-[11px] italic text-slate-500">Note: {b.notes}</div>}
                    </div>
                  );
                })}

              {(supplierBills || []).filter((b) => b.supplierId === activeSupplierBills.id).length === 0 && (
                <div className="p-8 text-center text-slate-400">
                  No previous bills logged for this supplier yet. Click "+ Bill" to record the first purchase invoice.
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* Delete Confirmation */}
      <Modal
        open={!!confirmDeleteId}
        onClose={() => setConfirmDeleteId(null)}
        title="Delete Supplier?"
        icon={Trash2}
        width="max-w-sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmDeleteId(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              onClick={() => confirmDeleteId && handleDeleteSupplier(confirmDeleteId)}
            >
              Delete
            </Button>
          </>
        }
      >
        <p className="text-sm text-slate-600">
          This removes the supplier from your list. Their logged purchase bills stay in your records.
        </p>
      </Modal>
    </div>
  );
};
