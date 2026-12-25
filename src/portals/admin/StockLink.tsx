import React, { useEffect, useState } from 'react';
import { Copy, ExternalLink, Link2, RefreshCw } from 'lucide-react';
import { api } from '../../lib/auth';
import { Button, Modal, useToast } from '../../components/ui';

/** The link to the stock page, which opens without signing in. */
export const StockLink: React.FC = () => {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button icon={Link2} onClick={() => setOpen(true)}>
        Stock page link
      </Button>
      {open && <LinkModal onClose={() => setOpen(false)} />}
    </>
  );
};

const LinkModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const toast = useToast();
  const [key, setKey] = useState('');
  const [error, setError] = useState('');
  const [asking, setAsking] = useState(false);
  const load = (method: 'GET' | 'POST') =>
    api<{ key: string }>('/api/stock/link', { method }).then(
      (r) => {
        setKey(r.key);
        setError('');
        if (method === 'POST') toast('New link made. The old one has stopped working.');
      },
      (e: unknown) => setError(e instanceof Error ? e.message : 'The link did not load')
    );
  useEffect(() => void load('GET'), []);
  const link = key && `${window.location.origin}/stock#${key}`;

  return (
    <Modal open onClose={onClose} title="Stock page link" icon={Link2} width="max-w-md">
      <div className="space-y-4">
        <p className="text-sm text-slate-600">
          Anyone with this link can see the stock in each shop and the warehouse, and who moved it, without signing in. It shows no prices or customers, and nothing can be changed there.
        </p>
        <input readOnly value={link} placeholder={error || 'Loading…'} aria-label="Stock page link" onFocus={(e) => e.target.select()} className="field text-xs" />
        <div className="flex flex-wrap gap-2">
          <Button
            variant="primary"
            icon={Copy}
            disabled={!link}
            onClick={() =>
              navigator.clipboard.writeText(link).then(
                () => toast('Link copied'),
                () => toast('Could not copy. Select the link and copy it.', 'error')
              )
            }
          >
            Copy
          </Button>
          <Button icon={ExternalLink} disabled={!link} onClick={() => window.open(link, '_blank', 'noopener')}>
            Open
          </Button>
          <Button variant="ghost" icon={RefreshCw} disabled={!link} onClick={() => (asking ? (setAsking(false), void load('POST')) : setAsking(true))}>
            {asking ? 'Yes, stop the old link' : 'Make a new link'}
          </Button>
        </div>
      </div>
    </Modal>
  );
};
