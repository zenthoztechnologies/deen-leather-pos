import React, { useEffect, useState } from 'react';
import { ArrowRight, BarChart3, Eye, EyeOff, KeyRound, Lock, ShoppingBag, UserRound } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { needsSetup, passwordProblem } from '../lib/auth';
import { Button, cx, Logo } from '../components/ui';

export const Login: React.FC = () => {
  const { login, createOwner, notice } = useAuth();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // A new site with no accounts yet: the same form creates the owner's.
  const [setup, setSetup] = useState(false);
  const [name, setName] = useState('');
  const [setupCode, setSetupCode] = useState('');
  useEffect(() => void needsSetup().then(setSetup, () => {}), []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const weak = setup ? passwordProblem(password) : null;
    if (weak) return setError(weak);
    setBusy(true);
    setError('');
    try {
      if (setup) await createOwner(setupCode, name, username, password);
      else await login(username, password);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not sign in');
      setBusy(false);
    }
  };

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
              { icon: BarChart3, title: 'Owner Portal', text: 'Multi-store sales, pending bills & inventory' },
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
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">{setup ? 'Create the owner account' : 'Welcome back'}</h2>
          <p className="mt-1 text-sm text-slate-500">{setup ? 'First time here: use the setup code from the server settings.' : notice ?? 'Sign in to continue to your workspace.'}</p>

          <form onSubmit={submit} className="mt-7 space-y-4">
            {setup &&
              [
                { label: 'Setup code', icon: KeyRound, value: setupCode, set: setSetupCode },
                { label: 'Your name', icon: UserRound, value: name, set: setName },
              ].map(({ label, icon: Icon, value, set }) => (
                <label key={label} className="block">
                  <span className="mb-1.5 block text-xs font-semibold text-slate-600">{label}</span>
                  <div className="relative">
                    <Icon className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-brand-400" />
                    <input required autoComplete="off" value={value} onChange={(e) => set(e.target.value)} className="field h-12 pl-10" />
                  </div>
                </label>
              ))}
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold text-slate-600">Username</span>
              <div className="relative">
                <UserRound className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-brand-400" />
                <input
                  autoFocus
                  autoComplete="username"
                  value={username}
                  onChange={(e) => {
                    setUsername(e.target.value);
                    setError('');
                  }}
                  className="field h-12 pl-10"
                  placeholder="Enter your username"
                />
              </div>
            </label>

            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold text-slate-600">Password</span>
              <div className="relative">
                <Lock className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-brand-400" />
                <input
                  type={show ? 'text' : 'password'}
                  autoComplete={setup ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    setError('');
                  }}
                  className={cx('field h-12 pr-11 pl-10', error && 'border-rose-300')}
                  placeholder="Enter your password"
                />
                <button
                  type="button"
                  onClick={() => setShow((s) => !s)}
                  className="absolute top-1/2 right-2 flex size-8 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 hover:text-brand-600"
                  aria-label={show ? 'Hide password' : 'Show password'}
                >
                  {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
            </label>

            {error && (
              <p className="animate-fade rounded-xl bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-600 ring-1 ring-rose-200/70">
                {error}
              </p>
            )}

            <Button type="submit" variant="primary" size="lg" className="w-full" disabled={!username || !password || busy}>
              {busy ? 'Checking...' : setup ? 'Create account' : 'Sign in'}
              <ArrowRight className="size-4" />
            </Button>
          </form>

          <p className="mt-6 text-center text-[11px] font-medium text-slate-400">Deen Leather Kandy · Cloud POS</p>
        </div>
      </div>
    </div>
  );
};
