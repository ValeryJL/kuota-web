import { useState, type ChangeEvent } from 'react';
import { Check, Download, Plus, Trash2, Upload } from 'lucide-react';
import { es } from '../i18n/es';
import { isPayDateBetweenClosingAndDue } from '../lib/calculations';
import type { CardRecord, KuotaState, PaymentDateConfig, UserProfileSettings } from '../lib/kuotaStore';
import { supabase } from '../lib/supabase';
import { getSupabaseErrorMessage } from '../lib/supabaseError';
import { ACCENT_THEMES, type AccentId, type AccentTheme } from '../lib/theme';

interface SettingsViewProps {
  year: number;
  month: number;
  isDemo: boolean;
  accentId: AccentId;
  accent: AccentTheme;
  onChangeAccent: (id: AccentId) => void;
  profile: UserProfileSettings;
  onUpdateProfile: (next: Partial<UserProfileSettings>) => void;
  cards: CardRecord[];
  paymentDates: PaymentDateConfig[];
  onAddPayDate: (day: number) => void;
  onDeletePayDate: (id: string) => void;
  onToggleCardInPayDate: (payDateId: string, cardId: string) => void;
  onExportJson: () => void;
  onImportJson: (data: Partial<KuotaState>) => void;
}

export function SettingsView({
  year,
  month,
  isDemo,
  accentId,
  accent,
  onChangeAccent,
  profile,
  onUpdateProfile,
  cards,
  paymentDates,
  onAddPayDate,
  onDeletePayDate,
  onToggleCardInPayDate,
  onExportJson,
  onImportJson,
}: SettingsViewProps) {
  const [newDay, setNewDay] = useState('');
  const [deleteMsg, setDeleteMsg] = useState<string | null>(null);
  const [importMsg, setImportMsg] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const handleImportFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      setImportMsg('El archivo supera el tamaño máximo permitido (2 MB).');
      e.target.value = '';
      return;
    }
    try {
      const text = await file.text();
      const raw = JSON.parse(text) as unknown;
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        throw new Error('invalid');
      }
      const obj = raw as Record<string, unknown>;
      const allowedArrayKeys = [
        'spaces',
        'cards',
        'paymentDates',
        'plans',
        'installments',
        'fixedValues',
        'fixedCardOverrides',
        'incomeItems',
        'sideJobs',
        'sideJobEntries',
      ] as const;
      const allowedRecordKeys = [
        'workEntriesByMonth',
        'holidaysByMonth',
        'salaryPeriodsByMonth',
        'salaryHistory',
      ] as const;
      const sanitized: Partial<KuotaState> = {};
      for (const k of allowedArrayKeys) {
        if (k in obj) {
          if (!Array.isArray(obj[k])) throw new Error('invalid');
          (sanitized as Record<string, unknown>)[k] = obj[k];
        }
      }
      for (const k of allowedRecordKeys) {
        if (k in obj) {
          if (!obj[k] || typeof obj[k] !== 'object' || Array.isArray(obj[k])) throw new Error('invalid');
          (sanitized as Record<string, unknown>)[k] = obj[k];
        }
      }
      if ('profile' in obj && obj.profile && typeof obj.profile === 'object' && !Array.isArray(obj.profile)) {
        const p = obj.profile as Record<string, unknown>;
        if (typeof p.avatarUrl === 'string' && p.avatarUrl && !p.avatarUrl.startsWith('https://')) {
          p.avatarUrl = null;
        }
        sanitized.profile = p as unknown as KuotaState['profile'];
      }
      onImportJson(sanitized);
      setImportMsg('Datos importados correctamente.');
    } catch {
      setImportMsg('El archivo JSON no tiene un formato válido.');
    }
    e.target.value = '';
  };

  const handleAddPayDate = () => {
    const day = Number(newDay);
    if (!Number.isInteger(day) || day < 1 || day > 31) return;
    onAddPayDate(day);
    setNewDay('');
  };

  const handleDeleteAccount = async () => {
    if (isDemo || !supabase) {
      setDeleteMsg('En modo demo no hay cuenta real para eliminar.');
      setConfirmDelete(false);
      return;
    }
    const { error } = await supabase.functions.invoke('delete-user-account');
    if (error) {
      setDeleteMsg(getSupabaseErrorMessage(error));
    } else {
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
      await supabase.auth.signOut();
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-white">{es.settings.title}</h1>
        <p className="text-sm text-[#94A3B8]">{es.settings.subtitle}</p>
      </div>

      {/* Fechas de pago */}
      <section className="rounded-xl border border-white/10 bg-[#171B24] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-medium text-white">{es.settings.payDatesTitle}</h2>
            <p className="text-xs text-[#94A3B8]">{es.settings.payDatesSubtitle}</p>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="number"
              min={1}
              max={31}
              value={newDay}
              onChange={(e) => setNewDay(e.target.value)}
              placeholder={es.settings.addPayDatePlaceholder}
              className="w-28 rounded-lg border border-white/10 bg-[#0F1218] px-3 py-1.5 text-sm text-white"
            />
            <button
              type="button"
              onClick={handleAddPayDate}
              className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium text-white"
              style={{ backgroundColor: accent.hex }}
            >
              <Plus className="h-4 w-4" />
              {es.settings.addPayDateBtn}
            </button>
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          {paymentDates.map((pd) => (
            <div key={pd.id} className="rounded-lg border border-white/10 bg-[#0F1218] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-medium text-white">
                  Día {pd.dayOfMonth} {pd.label ? `· ${pd.label}` : ''}
                </span>
                <button
                  type="button"
                  onClick={() => onDeletePayDate(pd.id)}
                  className="text-xs text-rose-400 hover:text-rose-300"
                  title={es.app.delete}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                {cards.map((card) => {
                  const selected = pd.cardIds.includes(card.id);
                  const suggested = isPayDateBetweenClosingAndDue(card, pd.dayOfMonth, year, month);
                  return (
                    <button
                      key={card.id}
                      type="button"
                      onClick={() => onToggleCardInPayDate(pd.id, card.id)}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs transition ${
                        selected
                          ? 'border-transparent text-white'
                          : 'border-white/10 bg-white/5 text-[#94A3B8] hover:text-white'
                      }`}
                      style={selected ? { backgroundColor: accent.hex } : undefined}
                    >
                      {selected && <Check className="h-3 w-3" />}
                      <span>{card.name}</span>
                      {suggested && !selected && (
                        <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] text-emerald-300">
                          {es.settings.suggestedBadge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Apariencia, moneda y Privacidad */}
      <div className="grid gap-6 md:grid-cols-2">
        <section className="rounded-xl border border-white/10 bg-[#171B24] p-5 space-y-4">
          <h2 className="text-base font-medium text-white">{es.settings.appearanceTitle}</h2>
          <div>
            <label className="mb-2 block text-xs text-[#94A3B8]">{es.settings.accentLabel}</label>
            <div className="flex flex-wrap gap-2">
              {(Object.keys(ACCENT_THEMES) as AccentId[]).map((id) => {
                const theme = ACCENT_THEMES[id];
                const active = id === accentId;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => onChangeAccent(id)}
                    className={`flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs ${
                      active ? 'border-white text-white' : 'border-white/10 text-[#94A3B8]'
                    }`}
                  >
                    <span className="h-3 w-3 rounded-full" style={{ backgroundColor: theme.hex }} />
                    {theme.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs text-[#94A3B8]">{es.settings.currencyLabel}</label>
              <select
                value={profile.currency}
                onChange={(e) => onUpdateProfile({ currency: e.target.value })}
                className="w-full rounded-lg border border-white/10 bg-[#0F1218] px-3 py-2 text-sm text-white"
              >
                <option value="ARS">ARS ($)</option>
                <option value="USD">USD (US$)</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs text-[#94A3B8]">{es.settings.formatLabel}</label>
              <select
                value={profile.currencyFormat}
                onChange={(e) => onUpdateProfile({ currencyFormat: e.target.value })}
                className="w-full rounded-lg border border-white/10 bg-[#0F1218] px-3 py-2 text-sm text-white"
              >
                <option value="es-AR">Argentina (1.234,56)</option>
                <option value="en-US">EE.UU. (1,234.56)</option>
              </select>
            </div>
          </div>
        </section>

        <section className="rounded-xl border border-white/10 bg-[#171B24] p-5 space-y-4">
          <h2 className="text-base font-medium text-white">{es.settings.privacyTitle}</h2>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={onExportJson}
              className="inline-flex items-center gap-2 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-sm text-white hover:bg-white/10"
            >
              <Download className="h-4 w-4" />
              {es.settings.exportDataBtn}
            </button>
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-sm text-white hover:bg-white/10">
              <Upload className="h-4 w-4" />
              Importar datos (JSON)
              <input
                type="file"
                accept="application/json,.json"
                onChange={handleImportFile}
                className="hidden"
              />
            </label>
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="inline-flex items-center gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-300 hover:bg-rose-500/20"
            >
              <Trash2 className="h-4 w-4" />
              {es.settings.deleteAccountBtn}
            </button>
          </div>
          {importMsg && <p className="text-xs text-emerald-300">{importMsg}</p>}
          {confirmDelete && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-950/30 p-3 text-xs text-rose-200 space-y-2">
              <p>{es.settings.deleteConfirmText}</p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={handleDeleteAccount}
                  className="rounded bg-rose-600 px-3 py-1 font-medium text-white"
                >
                  {es.app.confirm}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="rounded bg-white/10 px-3 py-1 text-white"
                >
                  {es.app.cancel}
                </button>
              </div>
            </div>
          )}
          {deleteMsg && <p className="text-xs text-amber-300">{deleteMsg}</p>}
        </section>
      </div>
    </div>
  );
}
