import React, { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, BarChart3, Eye, EyeOff, LayoutDashboard, Lock, ShoppingBag, Warehouse } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { LOGOS } from '../data/logos';
import { FRONT, SUPER, type Login as LoginInfo } from '../data/shops';
import { chooseFirstPassword, chooseStartingPassword, openShop, siteStatus, passwordProblem, signIn } from '../lib/auth';
import { Button, cx, Logo } from '../components/ui';

const [ADMIN, ...PLACES] = FRONT;
const TILES = [...PLACES, ADMIN];
const ICONS = { warehouse: Warehouse, owner: LayoutDashboard };

/** Four boxes: a shop's till, the warehouse or the admin portal. At /super, only the super admin's password. */
export const Login: React.FC<{ superPage?: boolean }> = ({ superPage = false }) => {
  const { notice } = useAuth();
  // The login whose password is being asked for; null shows all four.
  const [asking, setAsking] = useState<LoginInfo | null>(superPage ? SUPER : null);
  // A new site: the starting password has to be chosen before anything else.
  const [setup, setSetup] = useState(false);
  const [unset, setUnset] = useState<string[]>([]);
  useEffect(
    () =>
      void siteStatus().then(
        (s) => {
          setSetup(s.needsSetup);
          setUnset(s.unset);
        },
        () => {}
      ),
    []
  );
  const first = !setup && !!asking && unset.includes(asking.username);

  return (
    <div className="relative flex min-h-dvh items-center justify-center overflow-clip p-4">
      {/* Decorative orbs — static, painted once */}
      <div className="pointer-events-none absolute -top-24 -left-24 size-[28rem] rounded-full bg-gradient-to-br from-brand-300/40 to-amber-200/40 blur-3xl" />
      <div className="pointer-events-none absolute -right-20 -bottom-28 size-[30rem] rounded-full bg-gradient-to-tr from-orange-200/50 to-amber-300/30 blur-3xl" />

      <div className="relative grid w-full max-w-5xl items-center gap-10 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <div className="hidden min-w-0 lg:block">
          <Logo subtitle="Materials & Upholstery" />
          <h1 className="mt-10 font-brand text-[42px] leading-[1.1] font-bold tracking-tight text-slate-900 xl:text-5xl">
            Precision cutting,
            <br />
            <span className="bg-gradient-to-r from-amber-600 via-brand-600 to-brand-800 bg-clip-text text-transparent">seamless POS billing.</span>
          </h1>
          <p className="mt-5 max-w-md text-base text-slate-600">
            Auto-convert meters, feet, yards, and inches without mistakes. Manage your Kandy stores, stocks, suppliers, and customer credit from anywhere.
          </p>
          <div className="mt-8 grid max-w-md grid-cols-2 gap-3">
            {[
              { icon: ShoppingBag, title: 'Counter Till', text: 'Fast cuts, measurement conversions & receipts' },
              { icon: BarChart3, title: 'Admin Portal', text: 'Multi-store sales, pending bills & inventory' },
            ].map(({ icon: Icon, title, text }) => (
              <div key={title} className="tile rounded-2xl p-4">
                <div className="mb-2 flex size-9 items-center justify-center rounded-xl bg-amber-100 text-amber-800">
                  <Icon className="size-[18px]" />
                </div>
                <div className="text-sm font-bold text-slate-900">{title}</div>
                <div className="mt-0.5 text-xs text-slate-500">{text}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="glass-strong animate-rise mx-auto w-full max-w-md rounded-[28px] p-7 sm:p-9">
          <div className="mb-7 lg:hidden">
            <Logo subtitle="Materials & Upholstery" />
          </div>
          {setup || asking ? (
            <PasswordForm
              key={`${setup}${first}${asking?.username}`}
              setup={setup}
              first={first}
              login={setup ? ADMIN : asking!}
              onBack={superPage ? undefined : () => setAsking(null)}
            />
          ) : (
            <>
              <h2 className="text-2xl font-bold tracking-tight text-slate-900">Where are you working?</h2>
              {notice && <p className="mt-1 text-sm text-slate-500">{notice}</p>}
              <div className="mt-6 grid grid-cols-2 gap-3 sm:gap-4">
                {TILES.map((s) => {
                  const Icon = ICONS[s.username as keyof typeof ICONS];
                  return (
                  <button
                    key={s.username}
                    type="button"
                    onClick={() => (s !== ADMIN && openShop(s.username)) || setAsking(s)}
                    className="tile rounded-3xl p-3 text-center transition-transform hover:-translate-y-0.5 active:translate-y-0"
                  >
                    {Icon ? (
                      <span className="flex aspect-square w-full items-center justify-center rounded-2xl bg-gradient-to-br from-amber-600 to-brand-800 text-white">
                        <Icon className="size-14" strokeWidth={1.5} />
                      </span>
                    ) : (
                      <img src={LOGOS[s.username as keyof typeof LOGOS]} alt="" className="aspect-square w-full rounded-2xl object-cover" />
                    )}
                    <span className="mt-3 block text-sm font-bold text-slate-900">{s.name}</span>
                  </button>
                  );
                })}
              </div>
            </>
          )}

        </div>
      </div>
    </div>
  );
};

const PasswordForm: React.FC<{ setup: boolean; first: boolean; login: LoginInfo; onBack?: () => void }> = ({ setup, first, login, onBack }) => {
  const choosing = setup || first;
  const [admin, setAdmin] = useState('');
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [show, setShow] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const problem = choosing ? passwordProblem(password) ?? (password !== again ? 'The two passwords are different' : null) : null;
    if (problem) return setError(problem);
    setBusy(true);
    setError('');
    try {
      if (setup) await chooseStartingPassword(password);
      else if (first) await chooseFirstPassword(login.username, admin, password);
      else await signIn(login.username, password);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not sign in');
      setBusy(false);
    }
  };

  const field = (label: string, value: string, set: (v: string) => void, first: boolean) => (
    <label className="block">
      <span className="mb-1.5 block text-xs font-semibold text-slate-600">{label}</span>
      <div className="relative">
        <Lock className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-brand-400" />
        <input
          autoFocus={first}
          type={show ? 'text' : 'password'}
          autoComplete={choosing && set !== setAdmin ? 'new-password' : 'current-password'}
          value={value}
          onChange={(e) => {
            set(e.target.value);
            setError('');
          }}
          className={cx('field h-12 pr-11 pl-10', error && 'border-rose-300')}
        />
        {first && (
          <button
            type="button"
            onClick={() => setShow((s) => !s)}
            className="absolute top-1/2 right-2 flex size-8 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 hover:text-brand-600"
            aria-label={show ? 'Hide password' : 'Show password'}
          >
            {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
          </button>
        )}
      </div>
    </label>
  );

  return (
    <>
      {!setup && onBack && (
        <button type="button" onClick={onBack} className="mb-4 flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-brand-700">
          <ArrowLeft className="size-3.5" />
          Back
        </button>
      )}
      <h2 className="text-2xl font-bold tracking-tight text-slate-900">
        {setup ? 'Choose a starting password' : login.name}
      </h2>
      <p className="mt-1 text-sm text-slate-500">
        {setup
          ? 'It works for Admin, Deen Leather, Liberty Rexine and Warehouse. You can change each one in Settings.'
          : first
          ? 'This login has no password yet. Confirm with the admin password, then choose one.'
          : login.role === 'admin' || login.role === 'super'
          ? 'Enter the password.'
          : 'Enter the password. This device will remember it.'}
      </p>
      <form onSubmit={submit} className="mt-6 space-y-4">
        {/* Lets password managers save this as one login. */}
        <input type="text" autoComplete="username" value={login.username} readOnly hidden />
        {first && field('Admin password', admin, setAdmin, true)}
        {field(first ? `New password for ${login.name}` : 'Password', password, setPassword, !first)}
        {choosing && field('Password again', again, setAgain, false)}
        {error && (
          <p className="animate-fade rounded-xl bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-600 ring-1 ring-rose-200/70">{error}</p>
        )}
        <Button type="submit" variant="primary" size="lg" className="w-full" disabled={!password || (first && !admin) || busy}>
          {busy ? 'Checking...' : choosing ? 'Save password' : 'Open'}
          <ArrowRight className="size-4" />
        </Button>
      </form>
    </>
  );
};
