import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Pencil, Plus, Trash2, X } from 'lucide-react';
import {
  formatARS,
  resolveCardDatesForMonth,
  sortCardsByDueDate,
  summarizeCardInstallments,
  type CardInstallmentItem,
  type ClosingRuleType,
} from '../lib/calculations';
import { supabase } from '../lib/supabase';
import { getSupabaseErrorMessage } from '../lib/supabaseError';
import type { AccentTheme } from '../lib/theme';

export type CardNetwork = 'visa' | 'mastercard' | 'maestro' | 'amex' | 'mp' | 'carrefour' | 'other';

export interface PaymentMethodRecord {
  id: string;
  userId?: string;
  name: string;
  dueDay: number;
  closingDay: number | null;
  closingRuleType: ClosingRuleType;
  closingOrdinal: number | null;
  closingWeekday: number | null;
  dueOffsetDays: number | null;
  colorHex: string;
  network: CardNetwork;
}

interface CardsViewProps {
  year: number;
  month: number;
  isDemo: boolean;
  accent: AccentTheme;
  onCardsChanged?: () => void;
}

const WEEKDAY_NAMES = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
const ORDINAL_LABELS: Record<number, string> = {
  1: '1er',
  2: '2do',
  3: '3er',
  4: '4to',
  '-2': 'Penúltimo',
  '-1': 'Último',
};

function formatShortDate(d: Date): string {
  return `${d.getDate()}/${d.getMonth() + 1}`;
}

function inferNetwork(name: string): CardNetwork {
  const n = name.toLowerCase();
  if (n.includes('visa')) return 'visa';
  if (n.includes('master')) return 'mastercard';
  if (n.includes('maestro')) return 'maestro';
  if (n.includes('amex')) return 'amex';
  if (n.includes('mp') || n.includes('mercado')) return 'mp';
  if (n.includes('carrefour')) return 'carrefour';
  return 'other';
}

function NetworkBadge({ network }: { network: CardNetwork }) {
  if (network === 'visa') {
    return <span className="text-sm font-black italic tracking-wider text-sky-300">VISA</span>;
  }
  if (network === 'mastercard') {
    return (
      <span className="inline-flex items-center gap-1.5">
        <span className="inline-flex -space-x-1.5">
          <span className="h-4 w-4 rounded-full bg-rose-500/90" />
          <span className="h-4 w-4 rounded-full bg-amber-400/90" />
        </span>
        <span className="text-[10px] font-semibold uppercase tracking-wide text-[#CBD5E1]">Mastercard</span>
      </span>
    );
  }
  if (network === 'maestro') {
    return (
      <span className="inline-flex items-center gap-1.5">
        <span className="inline-flex -space-x-1.5">
          <span className="h-4 w-4 rounded-full bg-rose-500/90" />
          <span className="h-4 w-4 rounded-full bg-sky-500/90" />
        </span>
        <span className="text-[10px] font-semibold uppercase tracking-wide text-[#CBD5E1]">Maestro</span>
      </span>
    );
  }
  if (network === 'amex') {
    return (
      <span className="rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-extrabold tracking-wider text-sky-300">
        AMEX
      </span>
    );
  }
  if (network === 'mp') {
    return (
      <span className="rounded bg-cyan-500/20 px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-cyan-300">
        Mercado Pago
      </span>
    );
  }
  if (network === 'carrefour') {
    return (
      <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-emerald-300">
        Carrefour
      </span>
    );
  }
  return <span className="text-[10px] font-semibold uppercase tracking-wider text-[#94A3B8]">Tarjeta</span>;
}

export function CardsView({ year, month, isDemo, accent, onCardsChanged }: CardsViewProps) {
  const [methods, setMethods] = useState<PaymentMethodRecord[]>([]);
  const [installments, setInstallments] = useState<CardInstallmentItem[]>([]);
  const [detailMethod, setDetailMethod] = useState<PaymentMethodRecord | null>(null);
  const [loading, setLoading] = useState(false);

  const [editingMethod, setEditingMethod] = useState<PaymentMethodRecord | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [formName, setFormName] = useState('');
  const [formRuleType, setFormRuleType] = useState<ClosingRuleType>('fixed_day');
  const [formDueDay, setFormDueDay] = useState(1);
  const [formClosingDay, setFormClosingDay] = useState('');
  const [formOrdinal, setFormOrdinal] = useState(3);
  const [formWeekday, setFormWeekday] = useState(4);
  const [formOffsetDays, setFormOffsetDays] = useState(13);
  const [formColor, setFormColor] = useState('#10B981');
  const [formNetwork, setFormNetwork] = useState<CardNetwork>('visa');
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmDeleteCard, setConfirmDeleteCard] = useState(false);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);

  useEffect(() => {
    if (isDemo || !supabase) return;
    let cancelled = false;
    setLoading(true);

    Promise.all([
      supabase.auth.getUser(),
      supabase
        .from('payment_methods')
        .select('id, user_id, name, due_day, closing_day, color_hex, network, closing_rule_type, closing_ordinal, closing_weekday, due_offset_days')
        .eq('is_active', true),
      supabase
        .from('expense_installments')
        .select('id, payment_method_id, installment_number, amount, is_paid, expense_plans(description, total_installments)')
        .eq('year', year)
        .eq('month', month),
    ]).then(([userRes, pmRes, instRes]) => {
      if (cancelled) return;
      if (pmRes.error) console.error('[kuota] Error loading cards:', pmRes.error);
      if (instRes.error) console.error('[kuota] Error loading card installments:', instRes.error);
      setCurrentUserId(userRes.data.user?.id ?? null);
      if (pmRes.data) {
        setMethods(
          pmRes.data
            .filter((row) => !(row.name as string).toLowerCase().includes('alquiler'))
            .map((row) => {
              const name = row.name as string;
              return {
                id: row.id as string,
                userId: row.user_id as string,
                name,
                dueDay: row.due_day as number,
                closingDay: row.closing_day as number | null,
                closingRuleType: (row.closing_rule_type as ClosingRuleType) || 'fixed_day',
                closingOrdinal: row.closing_ordinal as number | null,
                closingWeekday: row.closing_weekday as number | null,
                dueOffsetDays: row.due_offset_days as number | null,
                colorHex: (row.color_hex as string) || '#10B981',
                network: (row.network as CardNetwork) || inferNetwork(name),
              };
            }),
        );
      }
      if (instRes.data) {
        setInstallments(
          instRes.data.map((row) => {
            const plan = row.expense_plans as unknown as { description: string; total_installments: number } | null;
            return {
              id: row.id as string,
              paymentMethodId: row.payment_method_id as string,
              description: plan?.description ?? 'Gasto',
              installmentNumber: row.installment_number as number,
              totalInstallments: plan?.total_installments ?? 1,
              amount: Number(row.amount),
              isPaid: Boolean(row.is_paid),
            };
          }),
        );
      }
      setLoading(false);
    }).catch((err) => {
      if (!cancelled) {
        console.error('[kuota] Error loading CardsView:', err);
        setLoading(false);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [year, month, isDemo]);

  const sortedCards = useMemo(() => sortCardsByDueDate(methods, year, month), [methods, year, month]);

  const detailItems = useMemo(
    () => (detailMethod ? installments.filter((i) => i.paymentMethodId === detailMethod.id) : []),
    [installments, detailMethod],
  );

  const openCreateModal = () => {
    setEditingMethod(null);
    setFormName('');
    setFormRuleType('fixed_day');
    setFormDueDay(1);
    setFormClosingDay('');
    setFormOrdinal(3);
    setFormWeekday(4);
    setFormOffsetDays(13);
    setFormColor(accent.hex);
    setFormNetwork('visa');
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (method: PaymentMethodRecord) => {
    setEditingMethod(method);
    setFormName(method.name);
    setFormRuleType(method.closingRuleType);
    setFormDueDay(method.dueDay);
    setFormClosingDay(method.closingDay ? String(method.closingDay) : '');
    setFormOrdinal(method.closingOrdinal ?? 3);
    setFormWeekday(method.closingWeekday ?? 4);
    setFormOffsetDays(method.dueOffsetDays ?? 13);
    setFormColor(method.colorHex);
    setFormNetwork(method.network);
    setFormError(null);
    setModalOpen(true);
  };

  const handleSaveCard = async (e: FormEvent) => {
    e.preventDefault();
    const cleanName = formName.trim();
    if (!cleanName) {
      setFormError('Ingresá un nombre para la tarjeta.');
      return;
    }

    const closing = formRuleType === 'fixed_day' && formClosingDay.trim() ? Number(formClosingDay) : null;
    if (closing !== null && (closing < 1 || closing > 31)) {
      setFormError('El día de cierre debe estar entre 1 y 31.');
      return;
    }

    const payloadFields = {
      name: cleanName,
      dueDay: formDueDay,
      closingDay: closing,
      closingRuleType: formRuleType,
      closingOrdinal: formRuleType === 'nth_weekday' ? formOrdinal : null,
      closingWeekday: formRuleType === 'nth_weekday' ? formWeekday : null,
      dueOffsetDays: formRuleType === 'nth_weekday' ? formOffsetDays : null,
      colorHex: formColor,
      network: formNetwork,
    };

    if (isDemo || !supabase) {
      if (editingMethod) {
        setMethods((prev) =>
          prev.map((m) => (m.id === editingMethod.id ? { ...m, ...payloadFields } : m)),
        );
      } else {
        setMethods((prev) => [...prev, { id: `pm-${Date.now()}`, ...payloadFields }]);
      }
      setModalOpen(false);
      return;
    }

    const { data: userData } = await supabase.auth.getUser();
    const userId = userData.user?.id;
    if (!userId) {
      setFormError('Sesión no encontrada.');
      return;
    }

    const dbRow = {
      name: cleanName,
      due_day: formDueDay,
      closing_day: closing,
      closing_rule_type: formRuleType,
      closing_ordinal: payloadFields.closingOrdinal,
      closing_weekday: payloadFields.closingWeekday,
      due_offset_days: payloadFields.dueOffsetDays,
      color_hex: formColor,
      network: formNetwork,
    };

    if (editingMethod) {
      const { error } = await supabase.from('payment_methods').update(dbRow).eq('id', editingMethod.id);
      if (error) {
        setFormError(getSupabaseErrorMessage(error));
        return;
      }
      setMethods((prev) =>
        prev.map((m) => (m.id === editingMethod.id ? { ...m, ...payloadFields } : m)),
      );
    } else {
      const { data, error } = await supabase
        .from('payment_methods')
        .insert({ user_id: userId, ...dbRow })
        .select('id')
        .single();
      if (error || !data) {
        setFormError(getSupabaseErrorMessage(error, 'No se pudo guardar.'));
        return;
      }
      setMethods((prev) => [...prev, { id: data.id as string, ...payloadFields }]);
    }
    setModalOpen(false);
    onCardsChanged?.();
  };

  const handleDeleteCardById = async (card: PaymentMethodRecord) => {
    if (isDemo || !supabase) {
      setMethods((prev) => prev.filter((m) => m.id !== card.id));
      onCardsChanged?.();
      return;
    }

    const { error } = await supabase.from('payment_methods').delete().eq('id', card.id);
    if (error) {
      const { error: archiveErr } = await supabase
        .from('payment_methods')
        .update({ is_active: false })
        .eq('id', card.id);
      if (archiveErr) {
        const message = getSupabaseErrorMessage(archiveErr);
        setFormError(message);
        window.alert(`No se pudo eliminar ni archivar la tarjeta: ${message}`);
        return;
      }
    }
    setMethods((prev) => prev.filter((m) => m.id !== card.id));
    onCardsChanged?.();
  };

  const handleDeleteCard = async () => {
    if (!editingMethod) return;
    await handleDeleteCardById(editingMethod);
    setModalOpen(false);
    setConfirmDeleteCard(false);
  };

  if (loading) {
    return (
      <div className="rounded-2xl border border-[#262D3D] bg-[#191E29] p-8 text-center text-sm text-[#94A3B8]">
        Cargando tarjetas...
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-[#F1F5F9]">Tarjetas y billeteras</h2>
          <p className="text-xs text-[#64748B]">Ordenadas por vencimiento del mes. Tocá una tarjeta para ver su detalle.</p>
        </div>
        <button
          type="button"
          onClick={openCreateModal}
          style={{ backgroundColor: accent.hex }}
          className="inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold text-[#0B1215] transition hover:opacity-90"
        >
          <Plus className="h-4 w-4" />
          Nueva tarjeta
        </button>
      </div>

      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {sortedCards.map((card) => {
          const cardItems = installments.filter((i) => i.paymentMethodId === card.id);
          const totals = summarizeCardInstallments(cardItems);
          const progress = totals.totalAmount > 0 ? Math.min(100, Math.round((totals.paidAmount / totals.totalAmount) * 100)) : 100;
          const resolved = resolveCardDatesForMonth(card, year, month);

          return (
            <div
              key={card.id}
              onClick={() => setDetailMethod(card)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => e.key === 'Enter' && setDetailMethod(card)}
              style={{
                backgroundImage: `linear-gradient(135deg, ${card.colorHex}26 0%, #161B26 55%, #11151E 100%)`,
              }}
              className="group relative flex aspect-[1.6/1] cursor-pointer flex-col justify-between overflow-hidden rounded-2xl border border-[#2C3446] p-5 shadow-lg shadow-black/30 transition hover:-translate-y-0.5 hover:border-white/25"
            >
              <div className="flex items-center justify-between">
                <NetworkBadge network={card.network} />
                {isDemo || !card.userId || !currentUserId || card.userId === currentUserId ? (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      aria-label={`Editar ${card.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        openEditModal(card);
                      }}
                      className="rounded-lg bg-black/25 p-1.5 text-[#94A3B8] opacity-75 transition hover:bg-black/50 hover:text-white group-hover:opacity-100"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Eliminar ${card.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (window.confirm(`¿Eliminar la tarjeta "${card.name}"?`)) {
                          handleDeleteCardById(card);
                        }
                      }}
                      className="rounded-lg bg-black/25 p-1.5 text-rose-400/80 opacity-75 transition hover:bg-rose-500/20 hover:text-rose-300 group-hover:opacity-100"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : (
                  <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-medium text-[#CBD5E1]">
                    Compartida
                  </span>
                )}
              </div>

              <div className="space-y-2">
                <div className="flex items-center gap-2.5">
                  <div className="h-5 w-7 rounded border border-amber-300/40 bg-gradient-to-br from-amber-200/35 to-amber-500/20" />
                  <span className="text-sm font-semibold tracking-wide text-[#F1F5F9]">{card.name}</span>
                </div>
                <div className="flex items-baseline justify-between">
                  <span className={`text-xl font-bold tracking-tight ${totals.remainingAmount > 0 ? 'text-white' : 'text-emerald-400'}`}>
                    {totals.remainingAmount > 0 ? formatARS(totals.remainingAmount) : 'Pagado'}
                  </span>
                  <span className="text-[11px] text-[#94A3B8]">
                    Total {formatARS(totals.totalAmount)}
                  </span>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="h-1 w-full overflow-hidden rounded-full bg-white/10">
                  <div
                    className="h-full rounded-full transition-all"
                    style={{
                      width: `${progress}%`,
                      backgroundColor: totals.remainingAmount > 0 ? card.colorHex : '#10B981',
                    }}
                  />
                </div>
                <div className="flex items-center justify-between text-[11px] text-[#94A3B8]">
                  <span>
                    Vence {formatShortDate(resolved.dueDate)}
                    {resolved.closingDate ? ` · Cierra ${formatShortDate(resolved.closingDate)}` : ''}
                  </span>
                  <span>{cardItems.length} mov.</span>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Separate Modal for Card Details */}
      {detailMethod && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
          onClick={() => setDetailMethod(null)}
        >
          <div
            className="w-full max-w-xl overflow-hidden rounded-2xl border border-[#2C3446] bg-[#171B24] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#232938] px-5 py-4">
              <div className="flex items-center gap-3">
                <NetworkBadge network={detailMethod.network} />
                <div>
                  <h3 className="text-sm font-semibold text-[#F1F5F9]">{detailMethod.name}</h3>
                  <p className="text-[11px] text-[#94A3B8]">
                    {detailMethod.closingRuleType === 'nth_weekday' && detailMethod.closingOrdinal && detailMethod.closingWeekday !== null
                      ? `Cierra ${ORDINAL_LABELS[detailMethod.closingOrdinal]} ${WEEKDAY_NAMES[detailMethod.closingWeekday]} · Vence +${detailMethod.dueOffsetDays ?? 13} días`
                      : `Vence día ${detailMethod.dueDay}${detailMethod.closingDay ? ` · Cierra día ${detailMethod.closingDay}` : ''}`}
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Cerrar detalle"
                onClick={() => setDetailMethod(null)}
                className="rounded-lg p-1.5 text-[#94A3B8] hover:bg-[#232938] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="max-h-[65vh] overflow-y-auto">
              {detailItems.length === 0 ? (
                <p className="px-5 py-8 text-center text-xs text-[#64748B]">
                  Sin movimientos cargados este mes.
                </p>
              ) : (
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#232938] bg-[#131720] text-[11px] uppercase tracking-wider text-[#64748B]">
                    <tr>
                      <th className="px-5 py-3 font-medium">Descripción</th>
                      <th className="px-5 py-3 font-medium">Cuota</th>
                      <th className="px-5 py-3 text-right font-medium">Monto</th>
                      <th className="px-5 py-3 text-right font-medium">Estado</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#232938]">
                    {detailItems.map((item) => (
                      <tr key={item.id} className="hover:bg-[#1E2432]/50">
                        <td className="px-5 py-3 font-medium text-[#E2E8F0]">{item.description}</td>
                        <td className="px-5 py-3 font-mono text-[#94A3B8]">
                          {item.installmentNumber}/{item.totalInstallments}
                        </td>
                        <td className={`px-5 py-3 text-right font-mono font-medium ${item.amount < 0 ? 'text-emerald-400' : 'text-[#F1F5F9]'}`}>
                          {formatARS(item.amount)}
                        </td>
                        <td className="px-5 py-3 text-right">
                          <span
                            className={`inline-block rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                              item.isPaid
                                ? 'bg-emerald-500/15 text-emerald-400'
                                : 'bg-amber-500/15 text-amber-400'
                            }`}
                          >
                            {item.isPaid ? 'Pagado' : 'Pendiente'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal for Create / Edit Card */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleSaveCard}
            className="w-full max-w-sm space-y-4 rounded-2xl border border-[#262D3D] bg-[#171B24] p-5"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#F1F5F9]">
                {editingMethod ? 'Editar tarjeta' : 'Nueva tarjeta'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="text-[#94A3B8] hover:text-[#F1F5F9]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <label className="block space-y-1 text-[#CBD5E1]">
                <span>Nombre</span>
                <input
                  type="text"
                  required
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="Ej. bna visa"
                  className="w-full rounded-lg border border-[#2E3648] bg-[#11151D] px-3 py-2 text-sm text-[#F1F5F9]"
                />
              </label>

              <label className="block space-y-1 text-[#CBD5E1]">
                <span>Red / Emisor</span>
                <select
                  value={formNetwork}
                  onChange={(e) => setFormNetwork(e.target.value as CardNetwork)}
                  className="w-full rounded-lg border border-[#2E3648] bg-[#11151D] px-3 py-2 text-sm text-[#F1F5F9]"
                >
                  <option value="visa">Visa</option>
                  <option value="mastercard">Mastercard</option>
                  <option value="maestro">Maestro</option>
                  <option value="amex">American Express</option>
                  <option value="mp">Mercado Pago</option>
                  <option value="carrefour">Carrefour</option>
                  <option value="other">Otra</option>
                </select>
              </label>

              <label className="block space-y-1 text-[#CBD5E1]">
                <span>Regla de cierre y vencimiento</span>
                <select
                  value={formRuleType}
                  onChange={(e) => setFormRuleType(e.target.value as ClosingRuleType)}
                  className="w-full rounded-lg border border-[#2E3648] bg-[#11151D] px-3 py-2 text-sm text-[#F1F5F9]"
                >
                  <option value="fixed_day">Día fijo del mes</option>
                  <option value="nth_weekday">Por día de semana + días (ej. BNA)</option>
                </select>
              </label>

              {formRuleType === 'fixed_day' ? (
                <div className="grid grid-cols-2 gap-3">
                  <label className="block space-y-1 text-[#CBD5E1]">
                    <span>Día de vencimiento</span>
                    <input
                      type="number"
                      min={1}
                      max={31}
                      required
                      value={formDueDay}
                      onChange={(e) => setFormDueDay(Number(e.target.value) || 1)}
                      className="w-full rounded-lg border border-[#2E3648] bg-[#11151D] px-3 py-2 text-sm text-[#F1F5F9]"
                    />
                  </label>
                  <label className="block space-y-1 text-[#CBD5E1]">
                    <span>Día de cierre (opc.)</span>
                    <input
                      type="number"
                      min={1}
                      max={31}
                      value={formClosingDay}
                      onChange={(e) => setFormClosingDay(e.target.value)}
                      placeholder="Ej. 24"
                      className="w-full rounded-lg border border-[#2E3648] bg-[#11151D] px-3 py-2 text-sm text-[#F1F5F9]"
                    />
                  </label>
                </div>
              ) : (
                <div className="space-y-3 rounded-xl border border-[#2A3142] bg-[#131720] p-3">
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block space-y-1 text-[#CBD5E1]">
                      <span>Cierre (ordinal)</span>
                      <select
                        value={formOrdinal}
                        onChange={(e) => setFormOrdinal(Number(e.target.value))}
                        className="w-full rounded-lg border border-[#2E3648] bg-[#11151D] px-2.5 py-1.5 text-xs text-[#F1F5F9]"
                      >
                        <option value={1}>1er</option>
                        <option value={2}>2do</option>
                        <option value={3}>3er</option>
                        <option value={4}>4to</option>
                        <option value={-2}>Penúltimo</option>
                        <option value={-1}>Último</option>
                      </select>
                    </label>
                    <label className="block space-y-1 text-[#CBD5E1]">
                      <span>Día</span>
                      <select
                        value={formWeekday}
                        onChange={(e) => setFormWeekday(Number(e.target.value))}
                        className="w-full rounded-lg border border-[#2E3648] bg-[#11151D] px-2.5 py-1.5 text-xs text-[#F1F5F9]"
                      >
                        {WEEKDAY_NAMES.map((name, idx) => (
                          <option key={name} value={idx}>
                            {name}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <label className="block space-y-1 text-[#CBD5E1]">
                    <span>Días corridos hasta vencimiento</span>
                    <input
                      type="number"
                      min={1}
                      max={31}
                      value={formOffsetDays}
                      onChange={(e) => setFormOffsetDays(Number(e.target.value) || 13)}
                      className="w-full rounded-lg border border-[#2E3648] bg-[#11151D] px-3 py-1.5 text-xs text-[#F1F5F9]"
                    />
                  </label>
                </div>
              )}

              <label className="block space-y-1 text-[#CBD5E1]">
                <span>Color identificador</span>
                <input
                  type="color"
                  value={formColor}
                  onChange={(e) => setFormColor(e.target.value)}
                  className="h-9 w-full cursor-pointer rounded-lg border border-[#2E3648] bg-[#11151D] p-1"
                />
              </label>
            </div>

            {formError && <p className="text-xs text-rose-400">{formError}</p>}

            <div className="flex gap-2">
              {editingMethod && !confirmDeleteCard && (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteCard(true)}
                  className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs font-medium text-rose-300 hover:bg-rose-500/20"
                >
                  Eliminar
                </button>
              )}
              {editingMethod && confirmDeleteCard && (
                <button
                  type="button"
                  onClick={handleDeleteCard}
                  className="rounded-lg bg-rose-600 px-3 py-2 text-xs font-semibold text-white hover:bg-rose-500"
                >
                  Confirmar baja
                </button>
              )}
              <button
                type="submit"
                style={{ backgroundColor: accent.hex }}
                className="flex-1 rounded-lg py-2 text-xs font-semibold text-[#0B1215] hover:opacity-90"
              >
                Guardar
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
