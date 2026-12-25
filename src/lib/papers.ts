import type { Customer, SalesPaper } from '../types/pos';
import { api, apiFile } from './auth';
import { toJpeg } from './pdf';

/** Saves the PDF in Drive, replacing the copy saved before. */
export const filePaper = (paper: SalesPaper, number: string, pdf: Blob, customer?: Customer) => {
  const d = new Date(paper.date);
  const params = new URLSearchParams({
    paper: paper.id,
    kind: paper.kind,
    name: `${paper.kind === 'invoice' ? 'Invoice' : 'Quotation'} ${number}.pdf`,
    month: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`,
    ...(customer && { customer: customer.id }),
  });
  return api(`/api/papers?${params}`, {
    method: 'POST',
    body: pdf,
    // In a header, so customers' names stay out of web addresses.
    headers: customer ? { 'X-Customer': encodeURIComponent(customer.name) } : {},
    signal: AbortSignal.timeout(120_000),
  });
};

/** Puts a payment slip in Drive. Photos are made smaller first. */
export const uploadSlip = async (file: File, number: string): Promise<SalesPaper['slips'][number]> => {
  const isPdf = file.type === 'application/pdf';
  const body = isPdf ? file : await toJpeg(file);
  const name = `Slip ${number}.${isPdf ? 'pdf' : 'jpg'}`;
  const { id } = await api<{ id: string }>(`/api/slips?${new URLSearchParams({ name })}`, { method: 'POST', body, signal: AbortSignal.timeout(120_000) });
  return { id, name: file.name.slice(0, 80) || name };
};

export const openSlip = (id: string) => apiFile(`/api/slips?id=${id}`);
