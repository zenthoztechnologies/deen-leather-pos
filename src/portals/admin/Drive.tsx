import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronRight, CloudOff, Download, File as FileIcon, FileText, Folder, FolderInput, FolderLock, FolderPlus, Image as ImageIcon, Pencil, RefreshCw, Search, Trash2, Upload } from 'lucide-react';
import { createFolder, deleteItem, type DriveItem, type DriveList, driveSpace, fileSize, listDrive, MAX_UPLOAD, moveItem, openItem, renameItem, uploadTo } from '../../lib/drive';
import { date } from '../../lib/format';
import { Badge, Button, cx, EmptyState, Field, IconButton, Modal, PageHeader, Panel, useToast } from '../../components/ui';

const message = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong');

interface Place {
  id: string | null;
  name: string;
}
const HOME: Place = { id: null, name: 'Drive' };

const isGoogleDoc = (i: DriveItem) => i.type.startsWith('application/vnd.google-apps.');
/** Types shown in the app. Everything else is downloaded, never opened as a page here. */
const previewOf = (i: DriveItem) => (/^image\/(jpeg|png|webp|gif)$/.test(i.type) ? 'image' : i.type === 'application/pdf' || isGoogleDoc(i) ? 'pdf' : null);
const downloadName = (i: DriveItem) => (isGoogleDoc(i) ? `${i.name}.pdf` : i.name);

const saveAs = (blob: Blob, name: string) => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
};

export const Drive: React.FC = () => {
  const toast = useToast();
  const [path, setPath] = useState<Place[]>([HOME]);
  const [text, setText] = useState('');
  const [find, setFind] = useState('');
  const [list, setList] = useState<DriveList | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [space, setSpace] = useState<{ used: number; limit: number | null } | null>(null);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState<string | null>(null);
  const [naming, setNaming] = useState<'new' | DriveItem | null>(null);
  const [moving, setMoving] = useState<DriveItem | null>(null);
  const [deleting, setDeleting] = useState<DriveItem | null>(null);
  const [viewing, setViewing] = useState<DriveItem | null>(null);
  const latest = useRef(0);

  const here = path[path.length - 1];
  const searching = find.length > 0;

  const load = useCallback(async () => {
    const mine = ++latest.current;
    setLoading(true);
    try {
      const result = await listDrive(find ? { find } : { folder: here.id });
      // A slower reply for a folder already left is ignored.
      if (mine !== latest.current) return;
      setList(result);
      setError(null);
    } catch (e) {
      if (mine === latest.current) setError(message(e));
    } finally {
      if (mine === latest.current) setLoading(false);
    }
  }, [find, here.id]);
  const loadSpace = useCallback(() => void driveSpace().then(setSpace, () => {}), []);

  useEffect(() => {
    setList(null);
    void load();
  }, [load]);
  useEffect(loadSpace, [loadSpace]);
  useEffect(() => {
    const t = window.setTimeout(() => setFind(text.trim()), 400);
    return () => window.clearTimeout(t);
  }, [text]);

  const more = async () => {
    if (!list?.next) return;
    const mine = latest.current;
    try {
      const page = await listDrive({ ...(find ? { find } : { folder: here.id }), page: list.next });
      if (mine === latest.current) setList({ ...page, items: [...list.items, ...page.items] });
    } catch (e) {
      toast(message(e), 'error');
    }
  };

  const open = (i: DriveItem) => {
    if (i.folder) {
      setPath(searching ? [HOME, { id: i.id, name: i.name }] : [...path, { id: i.id, name: i.name }]);
      setText('');
      setFind('');
    } else if (previewOf(i)) setViewing(i);
    else void download(i);
  };
  const download = async (i: DriveItem) => {
    try {
      saveAs(await openItem(i.id), downloadName(i));
    } catch (e) {
      toast(message(e), 'error');
    }
  };

  const upload = async (files: File[]) => {
    let done = 0;
    for (const [n, f] of files.entries()) {
      setUploading(files.length > 1 ? `Uploading ${n + 1} of ${files.length}` : 'Uploading');
      try {
        if (f.size > MAX_UPLOAD) throw new Error('is larger than 25 MB');
        await uploadTo(f, here.id);
        done++;
      } catch (e) {
        toast(`${f.name}: ${message(e)}`, 'error');
      }
    }
    setUploading(null);
    if (done) toast(done === 1 ? 'File uploaded' : `${done} files uploaded`);
    void load();
    loadSpace();
  };

  const canAdd = !searching && !!list && !list.managed;
  const changed = (text: string) => {
    toast(text);
    void load();
    loadSpace();
  };

  return (
    <div>
      <PageHeader
        title="Drive"
        subtitle="Bills, reports and files in the Leather House Google Drive"
        actions={
          <>
            <Button icon={FolderPlus} onClick={() => setNaming('new')} disabled={!canAdd}>
              New folder
            </Button>
            <label
              className={cx(
                'inline-flex h-10 items-center gap-2 rounded-xl bg-brand-600 px-4 text-sm font-semibold text-white focus-within:ring-2 focus-within:ring-brand-300',
                canAdd && !uploading ? 'cursor-pointer hover:bg-brand-700' : 'opacity-45'
              )}
            >
              <Upload className="size-4" />
              {uploading ?? 'Upload files'}
              <input
                type="file"
                multiple
                className="sr-only"
                disabled={!canAdd || !!uploading}
                onChange={(e) => {
                  const files = [...(e.target.files ?? [])];
                  e.target.value = '';
                  if (files.length) void upload(files);
                }}
              />
            </label>
          </>
        }
      />

      <Space space={space} />

      <Panel padded={false} className="mt-4 overflow-hidden">
        <div className="flex flex-wrap items-center gap-3 border-b border-brand-100/60 px-4 py-3">
          <nav aria-label="Folder" className="flex min-w-0 flex-1 basis-full flex-wrap items-center gap-1 text-sm sm:basis-0">
            {searching ? (
              <span className="font-semibold text-slate-800">Results for “{find}”</span>
            ) : (
              <Crumbs path={path} onGo={setPath} />
            )}
          </nav>
          <div className="relative flex-1 sm:w-64 sm:flex-none">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" />
            <input value={text} onChange={(e) => setText(e.target.value)} className="field !pl-9" placeholder="Search by name or invoice no." aria-label="Search Drive" />
          </div>
          <IconButton icon={RefreshCw} label="Refresh" onClick={() => void load()} className={loading ? 'animate-spin' : ''} />
        </div>

        {error ? (
          <EmptyState icon={CloudOff} title={navigator.onLine ? 'Drive did not open' : 'No internet'} text={error} action={<Button onClick={() => void load()}>Try again</Button>} />
        ) : !list ? (
          <p className="px-6 py-14 text-center text-sm text-slate-500">Loading…</p>
        ) : !list.items.length ? (
          <EmptyState icon={searching ? Search : Folder} title={searching ? 'Nothing found' : 'This folder is empty'} text={canAdd ? 'Upload files or add a folder.' : undefined} />
        ) : (
          <ul className="divide-y divide-brand-100/60">
            {list.items.map((i) => (
              <Row
                key={i.id}
                item={i}
                onOpen={() => open(i)}
                onDownload={() => void download(i)}
                onRename={() => setNaming(i)}
                onMove={() => setMoving(i)}
                onDelete={() => setDeleting(i)}
              />
            ))}
          </ul>
        )}
        {list?.next && !error && (
          <div className="border-t border-brand-100/60 p-3 text-center">
            <Button size="sm" onClick={() => void more()}>
              Show more
            </Button>
          </div>
        )}
      </Panel>

      {naming && (
        <NameForm
          item={naming === 'new' ? null : naming}
          onClose={() => setNaming(null)}
          onSave={async (name) => {
            if (naming === 'new') await createFolder(name, here.id);
            else await renameItem(naming.id, name);
            setNaming(null);
            changed(naming === 'new' ? 'Folder created' : 'Renamed');
          }}
        />
      )}
      {moving && (
        <MoveForm
          item={moving}
          onClose={() => setMoving(null)}
          onMove={async (to) => {
            await moveItem(moving.id, to.id);
            setMoving(null);
            changed(`Moved to ${to.name}`);
          }}
        />
      )}
      {deleting && (
        <DeleteForm
          item={deleting}
          onClose={() => setDeleting(null)}
          onDelete={async () => {
            await deleteItem(deleting.id);
            setDeleting(null);
            changed('Deleted');
          }}
        />
      )}
      {viewing && <Viewer item={viewing} onClose={() => setViewing(null)} />}
    </div>
  );
};

const Space: React.FC<{ space: { used: number; limit: number | null } | null }> = ({ space }) => {
  const share = space?.limit ? Math.min(100, (space.used / space.limit) * 100) : 0;
  return (
    <Panel>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="text-sm font-bold text-slate-900">Storage</span>
        <span className="text-xs text-slate-500">
          {space ? (space.limit ? `${fileSize(space.used)} of ${fileSize(space.limit)} used` : `${fileSize(space.used)} used`) : '–'}
        </span>
      </div>
      <div
        role="progressbar"
        aria-label="Google storage used"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(share)}
        className="mt-2 h-2.5 overflow-hidden rounded-full bg-brand-100"
      >
        <div
          className={cx('h-full rounded-full transition-[width]', share > 90 ? 'bg-rose-600' : share > 75 ? 'bg-amber-500' : 'bg-brand-600')}
          style={{ width: space?.used ? `max(${share}%, 6px)` : 0 }}
        />
      </div>
      <p className="mt-2 text-xs text-slate-500">
        {share > 90 ? 'Almost full. Delete files you no longer need, then empty the bin in Google Drive.' : 'Includes Gmail and everything else in this Google account.'}
      </p>
    </Panel>
  );
};

const Crumbs: React.FC<{ path: Place[]; onGo: (path: Place[]) => void }> = ({ path, onGo }) => (
  <>
    {path.map((p, n) => {
      const last = n === path.length - 1;
      return (
        <React.Fragment key={p.id ?? 'home'}>
          {n > 0 && <ChevronRight className="size-4 shrink-0 text-slate-400" />}
          <button
            type="button"
            aria-current={last || undefined}
            onClick={() => !last && onGo(path.slice(0, n + 1))}
            className={cx('max-w-48 truncate rounded-lg px-1.5 py-1', last ? 'font-semibold text-slate-800' : 'text-slate-500 hover:text-brand-700')}
          >
            {p.name}
          </button>
        </React.Fragment>
      );
    })}
  </>
);

const Row: React.FC<{ item: DriveItem; onOpen: () => void; onDownload: () => void; onRename: () => void; onMove: () => void; onDelete: () => void }> = ({
  item,
  onOpen,
  onDownload,
  onRename,
  onMove,
  onDelete,
}) => {
  const fixed = item.system || item.managed;
  const Icon = item.folder ? (item.system ? FolderLock : Folder) : previewOf(item) === 'image' ? ImageIcon : previewOf(item) === 'pdf' ? FileText : FileIcon;
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 hover:bg-white/50">
      <button type="button" onClick={onOpen} className="flex min-w-0 flex-1 basis-56 items-center gap-3 py-1 text-left">
        <Icon className={cx('size-5 shrink-0', item.folder ? 'text-brand-600' : 'text-slate-400')} />
        <span className="min-w-0">
          <span className="block truncate text-sm font-semibold text-slate-800">{item.name}</span>
          <span className="block text-xs text-slate-500">
            {[item.size !== null && !item.folder && fileSize(item.size), item.modified && date(item.modified)].filter(Boolean).join(' · ')}
          </span>
        </span>
      </button>
      {item.folder && item.system && <Badge>System</Badge>}
      <div className="flex shrink-0 items-center">
        {!item.folder && <IconButton icon={Download} label={`Download ${item.name}`} onClick={onDownload} />}
        {!fixed && (
          <>
            <IconButton icon={Pencil} label={`Rename ${item.name}`} onClick={onRename} />
            <IconButton icon={FolderInput} label={`Move ${item.name}`} onClick={onMove} />
            <IconButton icon={Trash2} tone="danger" label={`Delete ${item.name}`} onClick={onDelete} />
          </>
        )}
      </div>
    </li>
  );
};

/** Runs a change, keeping the window open with the reason when it fails. */
const useSaving = () => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setError('');
    try {
      await work();
    } catch (e) {
      setError(message(e));
      setBusy(false);
    }
  };
  return { busy, error, run };
};
const Problem: React.FC<{ text: string }> = ({ text }) => (text ? <p role="alert" className="mt-3 text-sm text-rose-600">{text}</p> : null);

const NameForm: React.FC<{ item: DriveItem | null; onClose: () => void; onSave: (name: string) => Promise<void> }> = ({ item, onClose, onSave }) => {
  // The ending (.pdf, .jpg) stays as it is, so the file still opens after renaming.
  const ending = item && !item.folder && !isGoogleDoc(item) ? (/\.[A-Za-z0-9]{1,5}$/.exec(item.name)?.[0] ?? '') : '';
  const [name, setName] = useState(item ? item.name.slice(0, item.name.length - ending.length) : '');
  const { busy, error, run } = useSaving();
  return (
    <Modal
      open
      onClose={onClose}
      title={item ? 'Rename' : 'New folder'}
      icon={item ? Pencil : FolderPlus}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" type="submit" form="drive-name" disabled={busy || !name.trim()}>
            {item ? 'Rename' : 'Create folder'}
          </Button>
        </>
      }
    >
      <form
        id="drive-name"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim() && !busy) void run(() => onSave(name.trim() + ending));
        }}
      >
        <Field label="Name" hint={ending ? `Keeps ${ending}` : undefined}>
          <input value={name} onChange={(e) => setName(e.target.value)} className="field" maxLength={90} />
        </Field>
        <Problem text={error} />
      </form>
    </Modal>
  );
};

const MoveForm: React.FC<{ item: DriveItem; onClose: () => void; onMove: (to: Place) => Promise<void> }> = ({ item, onClose, onMove }) => {
  const [path, setPath] = useState<Place[]>([HOME]);
  const [folders, setFolders] = useState<DriveItem[] | null>(null);
  const [failed, setFailed] = useState('');
  const { busy, error, run } = useSaving();
  const here = path[path.length - 1];

  useEffect(() => {
    let current = true;
    setFolders(null);
    setFailed('');
    listDrive({ folder: here.id }).then(
      (r) => current && setFolders(r.items.filter((i) => i.folder && !i.managed && i.id !== item.id)),
      (e) => current && setFailed(message(e))
    );
    return () => {
      current = false;
    };
  }, [here.id, item.id]);

  return (
    <Modal
      open
      onClose={onClose}
      title={`Move ${item.name}`}
      icon={FolderInput}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={busy || !folders} onClick={() => void run(() => onMove(here))}>
            Move to {here.name}
          </Button>
        </>
      }
    >
      <div className="flex flex-wrap items-center gap-1 text-sm">
        <Crumbs path={path} onGo={setPath} />
      </div>
      <ul className="mt-3 divide-y divide-brand-100/60">
        {folders?.map((f) => (
          <li key={f.id}>
            <button type="button" onClick={() => setPath([...path, { id: f.id, name: f.name }])} className="flex w-full items-center gap-3 rounded-lg px-2 py-2.5 text-left text-sm font-medium text-slate-800 hover:bg-white">
              <Folder className="size-5 shrink-0 text-brand-600" />
              <span className="min-w-0 flex-1 truncate">{f.name}</span>
              <ChevronRight className="size-4 text-slate-400" />
            </button>
          </li>
        ))}
      </ul>
      {!folders && !failed && <p className="py-6 text-center text-sm text-slate-500">Loading…</p>}
      {folders && !folders.length && <p className="py-6 text-center text-sm text-slate-500">No folders in here</p>}
      <Problem text={error || failed} />
    </Modal>
  );
};

const DeleteForm: React.FC<{ item: DriveItem; onClose: () => void; onDelete: () => Promise<void> }> = ({ item, onClose, onDelete }) => {
  const { busy, error, run } = useSaving();
  return (
    <Modal
      open
      onClose={onClose}
      title={item.folder ? 'Delete folder?' : 'Delete file?'}
      icon={Trash2}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="danger" disabled={busy} onClick={() => void run(onDelete)}>
            Delete
          </Button>
        </>
      }
    >
      <p className="text-sm text-slate-700">
        <b className="break-words">{item.name}</b>
        {item.folder ? ' and everything in it' : ''} will move to the bin in Google Drive. You can restore it there for 30 days.
      </p>
      <Problem text={error} />
    </Modal>
  );
};

const Viewer: React.FC<{ item: DriveItem; onClose: () => void }> = ({ item, onClose }) => {
  const [file, setFile] = useState<{ blob: Blob; url: string } | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let url = '';
    let current = true;
    openItem(item.id).then(
      (blob) => {
        if (!current) return;
        url = URL.createObjectURL(blob);
        setFile({ blob, url });
      },
      (e) => current && setError(message(e))
    );
    return () => {
      current = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [item.id]);
  return (
    <Modal
      open
      onClose={onClose}
      title={item.name}
      width="max-w-4xl"
      footer={
        <Button icon={Download} disabled={!file} onClick={() => file && saveAs(file.blob, downloadName(item))}>
          Download
        </Button>
      }
    >
      {file ? (
        previewOf(item) === 'image' ? (
          <img src={file.url} alt={item.name} className="mx-auto max-h-[70dvh] rounded-xl object-contain" />
        ) : (
          <iframe src={file.url} title={item.name} className="h-[70dvh] w-full rounded-xl bg-white" />
        )
      ) : (
        !error && <p className="py-14 text-center text-sm text-slate-500">Opening…</p>
      )}
      <Problem text={error} />
    </Modal>
  );
};
