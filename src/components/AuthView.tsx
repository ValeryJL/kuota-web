import { useEffect, useState, type FormEvent } from 'react';
import { Lock, Mail, ArrowRight, AlertCircle, User } from 'lucide-react';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { getSupabaseErrorMessage } from '../lib/supabaseError';
import { ACCENT_THEMES, type AccentId } from '../lib/theme';
import { KuotaLogo } from './KuotaLogo';

interface AuthViewProps {
  accentId: AccentId;
  onChangeAccent: (id: AccentId) => void;
  onDemoLogin: () => void;
}

export function AuthView({ accentId, onChangeAccent, onDemoLogin }: AuthViewProps) {
  const [mode, setMode] = useState<'login' | 'signup'>(() =>
    window.location.pathname.replace(/\/+$/, '').toLowerCase() === '/register' ? 'signup' : 'login',
  );

  useEffect(() => {
    const syncUrl = () => {
      const clean = window.location.pathname.replace(/\/+$/, '').toLowerCase();
      setMode(clean === '/register' ? 'signup' : 'login');
    };
    const clean = window.location.pathname.replace(/\/+$/, '').toLowerCase();
    if (clean !== '/signin' && clean !== '/register') {
      window.history.replaceState({}, '', mode === 'signup' ? '/register' : '/signin');
    }
    window.addEventListener('popstate', syncUrl);
    return () => window.removeEventListener('popstate', syncUrl);
  }, [mode]);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [privacyAccepted, setPrivacyAccepted] = useState(false);
  const [showPrivacyModal, setShowPrivacyModal] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const accent = ACCENT_THEMES[accentId];

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);

    if (!supabase) {
      setError('Faltan las variables VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY. Podés usar el modo preview.');
      return;
    }

    if (mode === 'signup' && !privacyAccepted) {
      setError('Tenés que aceptar la política de privacidad para crear tu cuenta.');
      return;
    }

    setLoading(true);
    try {
      if (mode === 'login') {
        const { error: signInError } = await supabase.auth.signInWithPassword({ email, password });
        if (signInError) throw signInError;
      } else {
        const { error: signUpError } = await supabase.auth.signUp({
          email,
          password,
          options: {
            data: {
              full_name: fullName.trim(),
              privacy_accepted: true,
              privacy_accepted_at: new Date().toISOString(),
              privacy_policy_version: '2026-12',
            },
          },
        });
        if (signUpError) throw signUpError;
        setInfo('Cuenta creada. Revisá tu correo si requiere confirmación.');
      }
    } catch (err) {
      setError(getSupabaseErrorMessage(err, 'No se pudo iniciar sesión.'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[#0F1218] px-4 py-12 text-[#F1F5F9]">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 left-1/2 h-72 w-[32rem] -translate-x-1/2 rounded-full opacity-15 blur-3xl"
        style={{ backgroundColor: accent.hex }}
      />

      <div className="relative w-full max-w-sm space-y-6">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <KuotaLogo size={44} hueRotate={accent.logoHueRotate} />
            <div>
              <span className="text-xl font-bold tracking-tight text-[#F1F5F9]">Kuota</span>
              <p className="text-xs text-[#94A3B8]">Finanzas personales y caja común</p>
            </div>
          </div>

          {/* Quick accent switcher */}
          <div className="flex items-center gap-1.5" title="Color de acento">
            {Object.values(ACCENT_THEMES).map((t) => (
              <button
                key={t.id}
                type="button"
                aria-label={`Color ${t.label}`}
                onClick={() => onChangeAccent(t.id)}
                className={`h-3.5 w-3.5 rounded-full transition ${
                  accentId === t.id ? 'ring-2 ring-white ring-offset-2 ring-offset-[#0F1218]' : 'opacity-60 hover:opacity-100'
                }`}
                style={{ backgroundColor: t.hex }}
              />
            ))}
          </div>
        </div>

        <form
          onSubmit={handleSubmit}
          className="space-y-4 rounded-2xl border border-[#262D3D] bg-[#171B24] p-6 shadow-2xl shadow-black/40"
        >
          <div className="pb-1">
            <h1 className="text-xl font-semibold tracking-tight text-[#F1F5F9]">
              {mode === 'login' ? 'Iniciá sesión' : 'Creá tu cuenta'}
            </h1>
            <p className="mt-0.5 text-xs text-[#94A3B8]">
              {mode === 'login'
                ? 'Ingresá para ver tus tarjetas, pagos del 1 y 15, y horas.'
                : 'Completá tus datos para empezar.'}
            </p>
          </div>

          {mode === 'signup' && (
            <div className="space-y-1.5">
              <label htmlFor="fullName" className="block text-xs font-medium text-[#CBD5E1]">
                Nombre
              </label>
              <div className="relative">
                <User className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#64748B]" />
                <input
                  id="fullName"
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Tu nombre"
                  className="w-full rounded-lg border border-[#2E3648] bg-[#11151D] py-2 pl-9 pr-3 text-sm text-[#F1F5F9] placeholder:text-[#64748B] focus:border-current focus:outline-none"
                />
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <label htmlFor="email" className="block text-xs font-medium text-[#CBD5E1]">
              Email
            </label>
            <div className="relative">
              <Mail className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#64748B]" />
              <input
                id="email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="nombre@correo.com"
                className="w-full rounded-lg border border-[#2E3648] bg-[#11151D] py-2 pl-9 pr-3 text-sm text-[#F1F5F9] placeholder:text-[#64748B] focus:border-current focus:outline-none"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="password" className="block text-xs font-medium text-[#CBD5E1]">
              Contraseña
            </label>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#64748B]" />
              <input
                id="password"
                type="password"
                required
                minLength={8}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Mínimo 8 caracteres"
                className="w-full rounded-lg border border-[#2E3648] bg-[#11151D] py-2 pl-9 pr-3 text-sm text-[#F1F5F9] placeholder:text-[#64748B] focus:border-current focus:outline-none"
              />
            </div>
          </div>

          {mode === 'signup' && (
            <label className="flex cursor-pointer items-start gap-2.5 pt-1 text-xs text-[#94A3B8]">
              <input
                type="checkbox"
                checked={privacyAccepted}
                onChange={(e) => setPrivacyAccepted(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-[#2E3648] bg-[#11151D]"
                style={{ accentColor: accent.hex }}
              />
              <span>
                Acepto la{' '}
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    setShowPrivacyModal(true);
                  }}
                  style={{ color: accent.hex }}
                  className="underline underline-offset-2 hover:opacity-80"
                >
                  Política de Privacidad (Ley 25.326 / IRAM-ISO/IEC 27701)
                </button>{' '}
                y el tratamiento de mis datos personales.
              </span>
            </label>
          )}

          {error && (
            <div className="flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-300">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
              <span>{error}</span>
            </div>
          )}

          {info && (
            <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-300">
              {info}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            style={{ backgroundColor: accent.hex }}
            className="flex w-full items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold text-[#0B1215] transition hover:opacity-90 disabled:opacity-50"
          >
            {loading ? 'Procesando...' : mode === 'login' ? 'Entrar' : 'Crear cuenta'}
            <ArrowRight className="h-4 w-4" />
          </button>

          {isSupabaseConfigured && (
            <button
              type="button"
              onClick={async () => {
                setError(null);
                setInfo(null);
                if (!email.trim()) {
                  setError('Escribí tu email arriba para enviarte el enlace de acceso.');
                  return;
                }
                if (!supabase) return;
                setLoading(true);
                const { error: resetErr } = await supabase.auth.resetPasswordForEmail(email.trim(), {
                  redirectTo: `${window.location.origin}/register`,
                });
                setLoading(false);
                if (resetErr) {
                  setError(getSupabaseErrorMessage(resetErr));
                } else {
                  setInfo('Te enviamos un enlace a tu email para crear o restablecer tu contraseña.');
                }
              }}
              className="w-full text-center text-xs text-[#94A3B8] underline underline-offset-4 hover:text-white"
            >
              ¿Te invitaron o no tenés contraseña? Enviar enlace por email
            </button>
          )}

          {mode === 'login' && isSupabaseConfigured && typeof window !== 'undefined' && Boolean(window.PublicKeyCredential) && (
            <button
              type="button"
              disabled={loading}
              onClick={async () => {
                if (!supabase) return;
                setError(null);
                setInfo(null);
                setLoading(true);
                try {
                  const { error: pkErr } = await supabase.auth.signInWithPasskey();
                  if (pkErr) throw pkErr;
                } catch (err) {
                  setError(getSupabaseErrorMessage(err, 'No se pudo iniciar sesión con Passkey.'));
                } finally {
                  setLoading(false);
                }
              }}
              className="w-full rounded-lg border border-sky-500/35 bg-sky-500/10 px-4 py-2 text-xs font-semibold text-sky-200 transition hover:bg-sky-500/20 disabled:opacity-50"
            >
              Entrar con Passkey (huella / Face ID)
            </button>
          )}

          <button
            type="button"
            onClick={onDemoLogin}
            className="w-full rounded-lg border border-[#2E3648] bg-[#11151D] px-4 py-2 text-xs font-medium text-[#CBD5E1] transition hover:bg-[#1E2432]"
          >
            {isSupabaseConfigured
              ? 'Probar modo demo (datos de ejemplo)'
              : 'Entrar en modo preview (sin Supabase)'}
          </button>
        </form>

        <p className="text-center text-xs text-[#94A3B8]">
          {mode === 'login' ? '¿Todavía no tenés cuenta?' : '¿Ya tenés cuenta?'}{' '}
          <button
            type="button"
            onClick={() => {
              const nextMode = mode === 'login' ? 'signup' : 'login';
              setMode(nextMode);
              window.history.pushState({}, '', nextMode === 'signup' ? '/register' : '/signin');
              setError(null);
              setInfo(null);
            }}
            style={{ color: accent.hex }}
            className="font-semibold underline underline-offset-4 hover:opacity-80"
          >
            {mode === 'login' ? 'Registrate' : 'Iniciá sesión'}
          </button>
        </p>
      </div>

      {showPrivacyModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-[#262C3B] bg-[#161B26] p-6 space-y-4 text-xs text-[#CBD5E1] shadow-2xl">
            <h2 className="text-base font-semibold text-white">
              Política de Privacidad y Protección de Datos (Ley 25.326 · IRAM-ISO/IEC 27701)
            </h2>
            <div className="space-y-2 max-h-72 overflow-y-auto pr-1 leading-relaxed text-[#94A3B8]">
              <p>
                <strong className="text-white">Responsable y finalidad:</strong> Kuota almacena tu correo, nombre, tarjetas, cuotas, gastos fijos y registros laborales únicamente para brindarte el servicio de gestión financiera personal y espacios compartidos que vos autorices.
              </p>
              <p>
                <strong className="text-white">Infraestructura y transferencias:</strong> Los datos se alojan cifrados en tránsito (TLS) y en reposo en Supabase (PostgreSQL con Row Level Security) y el frontend se distribuye vía Cloudflare Workers.
              </p>
              <p>
                <strong className="text-white">Conservación y derechos ARCO:</strong> Podés acceder, exportar en formato JSON (portabilidad) o eliminar permanentemente tu cuenta y todos tus datos en cualquier momento desde Configuración.
              </p>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowPrivacyModal(false)}
                className="rounded-lg border border-white/10 px-3 py-1.5 text-xs text-[#94A3B8] hover:text-white"
              >
                Cerrar
              </button>
              <button
                type="button"
                onClick={() => {
                  setPrivacyAccepted(true);
                  setShowPrivacyModal(false);
                }}
                style={{ backgroundColor: accent.hex }}
                className="rounded-lg px-3 py-1.5 text-xs font-semibold text-[#0B1215]"
              >
                Aceptar política
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
