import { useEffect, useState, type FormEvent } from 'react';
import type { Session } from '@supabase/supabase-js';
import { AuthView } from './components/AuthView';
import { AppShell } from './components/AppShell';
import { supabase } from './lib/supabase';
import { getSupabaseErrorMessage } from './lib/supabaseError';
import { ACCENT_THEMES, loadSavedAccent, saveAccent, type AccentId } from './lib/theme';

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [demoMode, setDemoMode] = useState(false);
  const [loading, setLoading] = useState(Boolean(supabase));
  const [needsPasswordSetup, setNeedsPasswordSetup] = useState(() => {
    const raw = window.location.hash + window.location.search;
    return raw.includes('type=invite') || raw.includes('type=recovery');
  });
  const [setupName, setSetupName] = useState('');
  const [setupPassword, setSetupPassword] = useState('');
  const [setupError, setSetupError] = useState<string | null>(null);
  const [setupSaving, setSetupSaving] = useState(false);
  const [mfaFactorId, setMfaFactorId] = useState<string | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const [mfaError, setMfaError] = useState<string | null>(null);
  const [mfaVerifying, setMfaVerifying] = useState(false);
  const [accentId, setAccentId] = useState<AccentId>(() => loadSavedAccent());

  const handleChangeAccent = (id: AccentId) => {
    setAccentId(id);
    saveAccent(id);
    if (supabase && session) {
      supabase
        .from('profiles')
        .update({ accent_id: id })
        .eq('id', session.user.id)
        .then(({ error }) => {
          if (error) console.error('[kuota] Error saving accent:', error);
        });
    }
  };

  useEffect(() => {
    if (!supabase || !session || needsPasswordSetup) return;
    const clean = window.location.pathname.replace(/\/+$/, '').toLowerCase();
    if (clean === '/signin' || clean === '/register' || clean === '') {
      window.history.replaceState({}, '', '/inicio');
    }
    supabase
      .from('profiles')
      .select('accent_id')
      .eq('id', session.user.id)
      .maybeSingle()
      .then(({ data }) => {
        const dbAccent = data?.accent_id as AccentId | undefined;
        if (dbAccent && dbAccent in ACCENT_THEMES) {
          setAccentId(dbAccent);
          saveAccent(dbAccent);
        }
      });
  }, [session, needsPasswordSetup]);

  useEffect(() => {
    if (!supabase) return;

    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setLoading(false);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (event === 'PASSWORD_RECOVERY') {
        setNeedsPasswordSetup(true);
      }
      setSession(nextSession);
    });

    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!supabase || !session || needsPasswordSetup) {
      setMfaFactorId(null);
      return;
    }
    let cancelled = false;
    supabase.auth.mfa.getAuthenticatorAssuranceLevel().then(async ({ data }) => {
      if (cancelled) return;
      if (data?.currentLevel === 'aal1' && data?.nextLevel === 'aal2') {
        const { data: factors } = await supabase!.auth.mfa.listFactors();
        const totp = factors?.totp?.find((f) => f.status === 'verified');
        if (!cancelled && totp) {
          setMfaFactorId(totp.id);
        }
      } else {
        setMfaFactorId(null);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [session, needsPasswordSetup]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0F1218] text-sm text-[#94A3B8]">
        Cargando Kuota...
      </div>
    );
  }

  if (!session && !demoMode) {
    return (
      <AuthView
        accentId={accentId}
        onChangeAccent={handleChangeAccent}
        onDemoLogin={() => setDemoMode(true)}
      />
    );
  }

  if (session && needsPasswordSetup && supabase) {
    const accent = ACCENT_THEMES[accentId];
    const handleFinishSetup = async (e: FormEvent) => {
      e.preventDefault();
      if (!supabase) return;
      setSetupError(null);
      setSetupSaving(true);
      const { error } = await supabase.auth.updateUser({
        password: setupPassword,
        data: setupName.trim() ? { full_name: setupName.trim() } : undefined,
      });
      setSetupSaving(false);
      if (error) {
        setSetupError(getSupabaseErrorMessage(error));
        return;
      }
      setNeedsPasswordSetup(false);
      window.history.replaceState({}, '', '/inicio');
    };

    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0F1218] p-4">
        <form
          onSubmit={handleFinishSetup}
          className="w-full max-w-sm rounded-2xl border border-[#262D3D] bg-[#191E29] p-6 space-y-4"
        >
          <h1 className="text-lg font-semibold text-white">Completá tu cuenta</h1>
          <p className="text-xs text-[#94A3B8]">
            Elegí una contraseña para ingresar a Kuota con <strong>{session.user.email}</strong>.
          </p>
          <div>
            <label className="mb-1 block text-xs text-[#CBD5E1]">Nombre (opcional)</label>
            <input
              type="text"
              value={setupName}
              onChange={(e) => setSetupName(e.target.value)}
              placeholder="Tu nombre"
              className="w-full rounded-lg border border-[#2E3648] bg-[#11151D] px-3 py-2 text-sm text-white"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-[#CBD5E1]">Contraseña (mín. 8 caracteres)</label>
            <input
              type="password"
              required
              minLength={8}
              value={setupPassword}
              onChange={(e) => setSetupPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full rounded-lg border border-[#2E3648] bg-[#11151D] px-3 py-2 text-sm text-white"
            />
          </div>
          {setupError && <p className="text-xs text-rose-400">{setupError}</p>}
          <button
            type="submit"
            disabled={setupSaving}
            style={{ backgroundColor: accent.hex }}
            className="w-full rounded-lg py-2.5 text-sm font-semibold text-[#0B1215] disabled:opacity-50"
          >
            {setupSaving ? 'Guardando...' : 'Guardar y entrar'}
          </button>
        </form>
      </div>
    );
  }

  const handleSignOut = async () => {
    if (supabase && session) {
      await supabase.auth.signOut();
    }
    try {
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const k = localStorage.key(i);
        if (k && k.startsWith('kuota_salary_cache_')) {
          localStorage.removeItem(k);
        }
      }
    } catch {
      // ignore storage errors
    }
    setDemoMode(false);
    window.history.pushState({}, '', '/signin');
  };

  if (session && mfaFactorId && supabase) {
    const accent = ACCENT_THEMES[accentId];
    const handleVerifyMfa = async (e: FormEvent) => {
      e.preventDefault();
      if (!supabase) return;
      setMfaError(null);
      setMfaVerifying(true);
      try {
        const { error: mfaErr } = await supabase.auth.mfa.challengeAndVerify({
          factorId: mfaFactorId,
          code: mfaCode.trim(),
        });
        if (mfaErr) throw mfaErr;
        setMfaFactorId(null);
        setMfaCode('');
      } catch (err) {
        setMfaError(getSupabaseErrorMessage(err, 'Código 2FA inválido.'));
      } finally {
        setMfaVerifying(false);
      }
    };

    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0F1218] p-4">
        <form
          onSubmit={handleVerifyMfa}
          className="w-full max-w-md space-y-4 rounded-2xl border border-[#262C3B] bg-[#161B26] p-6 shadow-2xl"
        >
          <h1 className="text-lg font-semibold text-white">Verificación en dos pasos (2FA)</h1>
          <p className="text-xs text-[#94A3B8]">
            Ingresá el código de 6 dígitos de tu aplicación autenticadora para continuar.
          </p>
          <input
            type="text"
            inputMode="numeric"
            required
            maxLength={6}
            value={mfaCode}
            onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, ''))}
            placeholder="000000"
            className="w-full rounded-lg border border-[#2E3648] bg-[#11151D] px-3 py-2 text-center font-mono text-base tracking-widest text-white"
          />
          {mfaError && <p className="text-xs text-rose-400">{mfaError}</p>}
          <button
            type="submit"
            disabled={mfaVerifying || mfaCode.length !== 6}
            style={{ backgroundColor: accent.hex }}
            className="w-full rounded-lg py-2.5 text-sm font-semibold text-[#0B1215] disabled:opacity-50"
          >
            {mfaVerifying ? 'Verificando...' : 'Verificar y entrar'}
          </button>
          <button
            type="button"
            onClick={handleSignOut}
            className="w-full text-center text-xs text-[#94A3B8] hover:text-white"
          >
            Cerrar sesión
          </button>
        </form>
      </div>
    );
  }

  return (
    <AppShell
      userEmail={session?.user.email ?? 'demo@kuota.local'}
      isDemo={demoMode}
      accentId={accentId}
      onChangeAccent={handleChangeAccent}
      onSignOut={handleSignOut}
    />
  );
}
