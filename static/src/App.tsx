// Standalone Lending CRM UI — adapted from ../../client/src/App.tsx.
// The only changes from the server-backed version: data comes from
// ./store.ts (localStorage) instead of server actions, and the header
// gains Export / Import / sample-data helpers for the no-server build.
import { useMemo, useRef, useState, type FormEvent } from "react";
import {
  EMPTY_STATE,
  isValidState,
  loadState,
  ops,
  saveState,
  type Lead,
  type Payment,
  type Stage,
  type State,
} from "./store";

const STAGES: { key: Stage; label: string }[] = [
  { key: "new", label: "New lead" },
  { key: "contacted", label: "Contacted" },
  { key: "docs", label: "Docs pending" },
  { key: "underwriting", label: "Underwriting" },
  { key: "approved", label: "Approved" },
  { key: "disbursed", label: "Disbursed" },
  { key: "rejected", label: "Rejected" },
  { key: "lost", label: "Lost" },
];
const stageLabel = (s: Stage) => STAGES.find((x) => x.key === s)?.label ?? s;
const NEXT_STAGE: Partial<Record<Stage, Stage>> = {
  new: "contacted",
  contacted: "docs",
  docs: "underwriting",
  underwriting: "approved",
  approved: "disbursed",
};
const TERMINAL: Stage[] = ["disbursed", "rejected", "lost"];
const LOAN_TYPES = ["Personal", "Home", "Business", "Auto", "Gold", "Education", "LAP", "Working capital"];
const SOURCES = ["Walk-in", "Referral", "Website", "DSA", "Bank partner", "Campaign", "Cold call", "Other"];

function todayISO(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
function fmtINR(n: number): string {
  return "₹" + Math.round(n).toLocaleString("en-IN");
}
function fmtCompact(n: number): string {
  if (Math.abs(n) >= 1e7) return `₹${(n / 1e7).toFixed(2).replace(/\.?0+$/, "")}Cr`;
  if (Math.abs(n) >= 1e5) return `₹${(n / 1e5).toFixed(2).replace(/\.?0+$/, "")}L`;
  return fmtINR(n);
}
function fmtDate(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(`${iso.slice(0, 10)}T00:00:00`);
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}
function emiOf(lead: Pick<Lead, "amount" | "interestRate" | "tenureMonths">): number {
  if (lead.amount <= 0 || lead.tenureMonths <= 0) return 0;
  const r = lead.interestRate / 1200;
  if (r === 0) return Math.round(lead.amount / lead.tenureMonths);
  const f = Math.pow(1 + r, lead.tenureMonths);
  return Math.round((lead.amount * r * f) / (f - 1));
}
function initials(name: string): string {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p.charAt(0).toUpperCase())
    .join("");
}

function StageBadge({ stage }: { stage: Stage }) {
  const tone =
    stage === "disbursed"
      ? "bg-[var(--accent)] text-[var(--on-accent)]"
      : stage === "approved"
        ? "bg-emerald-100 text-emerald-900 dark:bg-emerald-900/50 dark:text-emerald-100"
        : stage === "rejected" || stage === "lost"
          ? "bg-red-100 text-red-900 dark:bg-red-900/40 dark:text-red-100"
          : stage === "underwriting" || stage === "docs"
            ? "bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-100"
            : "bg-[var(--surface-2)] text-[var(--dim)]";
  return (
    <span className={`inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-xs font-semibold ${tone}`}>
      {stageLabel(stage)}
    </span>
  );
}

const inputCls =
  "w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-base text-[var(--text)] outline-none focus:border-[var(--accent)]";
const labelCls = "block text-sm font-medium text-[var(--dim)] mb-1";
const btnPrimary =
  "inline-flex items-center justify-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-[var(--on-accent)] disabled:opacity-50";
const btnGhost =
  "inline-flex items-center justify-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm font-medium text-[var(--text)] disabled:opacity-50";

type LeadFormValues = {
  name: string; phone: string; email: string; city: string; loanType: string;
  amount: string; tenureMonths: string; interestRate: string; stage: Stage;
  source: string; assignee: string; creditScore: string; monthlyIncome: string;
  followUpDate: string; notes: string;
};

function leadToForm(lead: Lead | null): LeadFormValues {
  if (!lead)
    return {
      name: "", phone: "", email: "", city: "", loanType: "Personal", amount: "",
      tenureMonths: "12", interestRate: "12", stage: "new", source: "Walk-in",
      assignee: "", creditScore: "", monthlyIncome: "", followUpDate: "", notes: "",
    };
  return {
    name: lead.name, phone: lead.phone, email: lead.email, city: lead.city,
    loanType: lead.loanType, amount: String(lead.amount || ""),
    tenureMonths: String(lead.tenureMonths), interestRate: String(lead.interestRate),
    stage: lead.stage, source: lead.source, assignee: lead.assignee,
    creditScore: lead.creditScore == null ? "" : String(lead.creditScore),
    monthlyIncome: lead.monthlyIncome == null ? "" : String(lead.monthlyIncome),
    followUpDate: lead.followUpDate ?? "", notes: lead.notes,
  };
}

function LeadForm({
  initial,
  saving,
  error,
  onSubmit,
  onCancel,
}: {
  initial: Lead | null;
  saving: boolean;
  error: string;
  onSubmit: (values: LeadFormValues) => void;
  onCancel: () => void;
}) {
  const [v, setV] = useState<LeadFormValues>(() => leadToForm(initial));
  const [nameError, setNameError] = useState("");
  const set = (k: keyof LeadFormValues) => (e: { target: { value: string } }) =>
    setV((prev) => ({ ...prev, [k]: e.target.value }));
  const previewEmi = emiOf({
    amount: Number(v.amount) || 0,
    interestRate: Number(v.interestRate) || 0,
    tenureMonths: Number(v.tenureMonths) || 0,
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!v.name.trim()) {
      setNameError("Enter the customer's name.");
      return;
    }
    onSubmit(v);
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div>
        <label className={labelCls} htmlFor="lead-name">Customer name *</label>
        <input id="lead-name" className={inputCls} value={v.name} onChange={set("name")} placeholder="e.g. Priya Sharma" />
        {nameError && <p className="mt-1 text-sm text-[var(--brick)]">{nameError}</p>}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className={labelCls} htmlFor="lead-phone">Phone</label>
          <input id="lead-phone" type="tel" className={inputCls} value={v.phone} onChange={set("phone")} placeholder="98XXXXXXXX" />
        </div>
        <div>
          <label className={labelCls} htmlFor="lead-city">City</label>
          <input id="lead-city" className={inputCls} value={v.city} onChange={set("city")} placeholder="Delhi" />
        </div>
      </div>
      <div>
        <label className={labelCls} htmlFor="lead-email">Email</label>
        <input id="lead-email" type="email" className={inputCls} value={v.email} onChange={set("email")} placeholder="name@example.com" />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className={labelCls} htmlFor="lead-type">Loan type</label>
          <select id="lead-type" className={inputCls} value={v.loanType} onChange={set("loanType")}>
            {LOAN_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </div>
        <div>
          <label className={labelCls} htmlFor="lead-amount">Amount (₹)</label>
          <input id="lead-amount" className={`${inputCls} money`} value={v.amount} onChange={set("amount")} placeholder="500000" />
        </div>
        <div>
          <label className={labelCls} htmlFor="lead-tenure">Tenure (months)</label>
          <input id="lead-tenure" className={`${inputCls} money`} value={v.tenureMonths} onChange={set("tenureMonths")} />
        </div>
        <div>
          <label className={labelCls} htmlFor="lead-rate">Interest rate (% p.a.)</label>
          <input id="lead-rate" step="0.1" className={`${inputCls} money`} value={v.interestRate} onChange={set("interestRate")} />
        </div>
      </div>
      {previewEmi > 0 && (
        <p className="rounded-lg bg-[var(--surface-2)] px-3 py-2 text-sm">
          EMI works out to <span className="money font-semibold">{fmtINR(previewEmi)}/month</span>
          {v.monthlyIncome && Number(v.monthlyIncome) > 0
            ? ` — ${Math.round((previewEmi / Number(v.monthlyIncome)) * 100)}% of monthly income (FOIR)`
            : ""}
        </p>
      )}
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className={labelCls} htmlFor="lead-stage">Stage</label>
          <select id="lead-stage" className={inputCls} value={v.stage} onChange={(e) => setV((p) => ({ ...p, stage: e.target.value as Stage }))}>
            {STAGES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
          </select>
        </div>
        <div>
          <label className={labelCls} htmlFor="lead-source">Source</label>
          <select id="lead-source" className={inputCls} value={v.source} onChange={set("source")}>
            {SOURCES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
        <div>
          <label className={labelCls} htmlFor="lead-assignee">Assigned to</label>
          <input id="lead-assignee" className={inputCls} value={v.assignee} onChange={set("assignee")} placeholder="Officer name" />
        </div>
        <div>
          <label className={labelCls} htmlFor="lead-followup">Next follow-up</label>
          <input id="lead-followup" type="date" className={inputCls} value={v.followUpDate} onChange={set("followUpDate")} />
        </div>
        <div>
          <label className={labelCls} htmlFor="lead-credit">Credit score</label>
          <input id="lead-credit" className={`${inputCls} money`} value={v.creditScore} onChange={set("creditScore")} placeholder="300–900" />
        </div>
        <div>
          <label className={labelCls} htmlFor="lead-income">Monthly income (₹)</label>
          <input id="lead-income" className={`${inputCls} money`} value={v.monthlyIncome} onChange={set("monthlyIncome")} placeholder="80000" />
        </div>
      </div>
      <div>
        <label className={labelCls} htmlFor="lead-notes">Notes</label>
        <textarea id="lead-notes" className={inputCls} rows={3} value={v.notes} onChange={set("notes")} placeholder="Employer, collateral, documents received…" />
      </div>
      {error && <p role="alert" className="text-sm text-[var(--brick)]">{error}</p>}
      <div className="flex gap-2 pb-2">
        <button type="submit" className={`${btnPrimary} flex-1`} disabled={saving}>
          {saving ? "Saving…" : initial ? "Save changes" : "Add lead"}
        </button>
        <button type="button" className={btnGhost} onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

export function App() {
  const [data, setData] = useState<State>(() => loadState());
  const dataRef = useRef(data);
  const importRef = useRef<HTMLInputElement | null>(null);
  const [tab, setTab] = useState<"dashboard" | "pipeline" | "leads" | "collections">("dashboard");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [formLead, setFormLead] = useState<Lead | "new" | null>(null);
  const [formError, setFormError] = useState("");
  const [notice, setNotice] = useState("");
  const [search, setSearch] = useState("");
  const [stageFilter, setStageFilter] = useState<Stage | "all">("all");
  const [typeFilter, setTypeFilter] = useState("all");
  const [pipelineStage, setPipelineStage] = useState<Stage>("new");
  const [collectionFilter, setCollectionFilter] = useState<"overdue" | "upcoming" | "paid" | "all">("overdue");
  const [taskTitle, setTaskTitle] = useState("");
  const [taskDate, setTaskDate] = useState(todayISO());
  const [taskError, setTaskError] = useState("");

  const state = { data, isPending: false, error: null as Error | null, refetch: () => {} };
  const onErr = (e: Error) => setNotice(e.message);

  function apply<T>(run: (current: State) => { state: State; result: T }): T {
    const { state: next, result } = run(dataRef.current);
    dataRef.current = next;
    setData(next);
    saveState(next);
    return result;
  }

  // Tiny stand-in for the server version's mutations: runs the matching
  // localStorage operation synchronously, same success/error handling.
  function localMutation<Args, Result>(
    run: (current: State, args: Args) => { state: State; result: Result },
    opts: {
      onSuccess?: (result: Result, args: Args) => void;
      onError?: (e: Error) => void;
    } = {},
  ) {
    return {
      isPending: false,
      mutate: (args: Args, callbacks?: { onSuccess?: () => void }) => {
        try {
          const result = apply((current) => run(current, args));
          opts.onSuccess?.(result, args);
          callbacks?.onSuccess?.();
        } catch (e) {
          (opts.onError ?? onErr)(e instanceof Error ? e : new Error(String(e)));
        }
      },
    };
  }

  const saveLead = localMutation<LeadFormValues, { id: number } | { ok: true }>(
    (current, v) => {
      const payload = {
        name: v.name.trim(),
        phone: v.phone.trim(),
        email: v.email.trim(),
        city: v.city.trim(),
        loanType: v.loanType,
        amount: Math.max(0, Math.round(Number(v.amount) || 0)),
        tenureMonths: Math.min(360, Math.max(1, Math.round(Number(v.tenureMonths) || 12))),
        interestRate: Math.min(60, Math.max(0, Number(v.interestRate) || 0)),
        stage: v.stage,
        source: v.source,
        assignee: v.assignee.trim(),
        creditScore: v.creditScore ? Math.round(Number(v.creditScore)) : null,
        monthlyIncome: v.monthlyIncome ? Math.round(Number(v.monthlyIncome)) : null,
        followUpDate: v.followUpDate || null,
        notes: v.notes,
      };
      if (formLead && formLead !== "new") return ops.updateLead(current, { id: formLead.id, ...payload });
      return ops.createLead(current, payload);
    },
    {
      onSuccess: () => {
        setFormLead(null);
        setFormError("");
        setNotice("Lead saved.");
      },
      onError: (e) => setFormError(e.message),
    },
  );

  const moveStage = localMutation(
    (current, args: { id: number; stage: Stage }) => ops.moveStage(current, args),
    { onSuccess: (_d, args) => setNotice(`Moved to ${stageLabel(args.stage)}.`), onError: onErr },
  );
  const deleteLead = localMutation(
    (current, id: number) => ops.deleteLead(current, { id }),
    {
      onSuccess: () => {
        setSelectedId(null);
        setNotice("Lead deleted.");
      },
      onError: onErr,
    },
  );
  const addActivity = localMutation(
    (current, args: { leadId: number; kind: "note" | "call"; note: string }) =>
      ops.addActivity(current, args),
    { onError: onErr },
  );
  const addTask = localMutation(
    (current, args: { title: string; dueDate: string; leadId: number | null }) =>
      ops.addTask(current, args),
    { onError: (e) => setTaskError(e.message) },
  );
  const toggleTask = localMutation(
    (current, args: { id: number; done: boolean }) => ops.toggleTask(current, args),
    { onError: onErr },
  );
  const deleteTask = localMutation(
    (current, id: number) => ops.deleteTask(current, { id }),
    { onError: onErr },
  );
  const generateSchedule = localMutation(
    (current, args: { leadId: number; firstDueDate: string }) =>
      ops.generateSchedule(current, args),
    {
      onSuccess: (d) => setNotice(`EMI schedule ready: ${d.installments} × ${fmtINR(d.emi)}.`),
      onError: onErr,
    },
  );
  const markPayment = localMutation(
    (current, args: { id: number; paid: boolean }) => ops.markPayment(current, args),
    { onError: onErr },
  );
  const deletePayment = localMutation(
    (current, id: number) => ops.deletePayment(current, { id }),
    { onError: onErr },
  );

  function exportData() {
    const blob = new Blob([JSON.stringify(dataRef.current, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `lending-crm-backup-${todayISO()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setNotice("Backup downloaded. Keep it safe — it contains your CRM data.");
  }

  function importData(file: File) {
    file
      .text()
      .then((text) => {
        const parsed: unknown = JSON.parse(text);
        if (!isValidState(parsed)) throw new Error("That file is not a Lending CRM backup.");
        dataRef.current = parsed;
        setData(parsed);
        saveState(parsed);
        setSelectedId(null);
        setNotice(`Imported ${parsed.leads.length} leads from backup.`);
      })
      .catch((e: Error) => setNotice(e.message));
  }

  function loadSampleData() {
    const today = todayISO();
    const shift = (days: number) => {
      const d = new Date(`${today}T00:00:00`);
      d.setDate(d.getDate() + days);
      return d.toISOString().slice(0, 10);
    };
    let current: State = EMPTY_STATE;
    const mk = (fields: Parameters<typeof ops.createLead>[1]) => {
      const r = ops.createLead(current, fields);
      current = r.state;
      return r.result.id;
    };
    const base = {
      phone: "", email: "", city: "Delhi", loanType: "Personal", amount: 500000,
      tenureMonths: 24, interestRate: 13.5, stage: "new" as Stage, source: "Referral",
      assignee: "", creditScore: null, monthlyIncome: null, followUpDate: null, notes: "",
    };
    mk({ ...base, name: "Priya Sharma (sample)", phone: "98110 00001", amount: 750000, creditScore: 782, monthlyIncome: 95000, followUpDate: today, stage: "underwriting" });
    mk({ ...base, name: "Rahul Verma (sample)", phone: "98110 00002", loanType: "Business", amount: 1500000, tenureMonths: 36, interestRate: 15, creditScore: 731, monthlyIncome: 140000, stage: "docs", followUpDate: shift(1) });
    const disbursedId = mk({ ...base, name: "Anita Gupta (sample)", phone: "98110 00003", loanType: "Home", amount: 3200000, tenureMonths: 120, interestRate: 9.1, creditScore: 805, monthlyIncome: 180000, stage: "disbursed" });
    current = ops.generateSchedule(current, { leadId: disbursedId, firstDueDate: shift(-40) }).state;
    const first = current.payments.find((p) => p.leadId === disbursedId && p.installmentNo === 1);
    if (first) current = ops.markPayment(current, { id: first.id, paid: true }).state;
    current = ops.addTask(current, { title: "Call Priya about income proof (sample)", dueDate: today, leadId: null }).state;
    dataRef.current = current;
    setData(current);
    saveState(current);
    setNotice("Sample data loaded — delete the sample leads any time.");
  }

  const today = todayISO();

  const stats = useMemo(() => {
    const leads = data?.leads ?? [];
    const payments = data?.payments ?? [];
    const active = leads.filter((l) => !TERMINAL.includes(l.stage));
    const disbursed = leads.filter((l) => l.stage === "disbursed");
    const overdue = payments.filter((p) => !p.paidDate && p.dueDate < today);
    const dueThisMonth = payments.filter(
      (p) => !p.paidDate && p.dueDate.slice(0, 7) === today.slice(0, 7),
    );
    const collected = payments.filter((p) => p.paidDate);
    return {
      leads,
      pipelineValue: active.reduce((s, l) => s + l.amount, 0),
      activeCount: active.length,
      disbursedValue: disbursed.reduce((s, l) => s + l.amount, 0),
      disbursedCount: disbursed.length,
      overdueValue: overdue.reduce((s, p) => s + p.amount, 0),
      overdueCount: overdue.length,
      dueMonthValue: dueThisMonth.reduce((s, p) => s + p.amount, 0),
      collectedValue: collected.reduce((s, p) => s + (p.paidAmount ?? p.amount), 0),
      followUpsDue: leads.filter(
        (l) => l.followUpDate && l.followUpDate <= today && !TERMINAL.includes(l.stage),
      ),
      approvalRate:
        leads.length === 0
          ? 0
          : Math.round(
              (leads.filter((l) => l.stage === "approved" || l.stage === "disbursed").length /
                leads.length) *
                100,
            ),
    };
  }, [data, today]);

  const leadById = useMemo(() => new Map((data?.leads ?? []).map((l) => [l.id, l])), [data]);
  const selected = selectedId != null ? (leadById.get(selectedId) ?? null) : null;

  const filteredLeads = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data?.leads ?? []).filter((l) => {
      if (stageFilter !== "all" && l.stage !== stageFilter) return false;
      if (typeFilter !== "all" && l.loanType !== typeFilter) return false;
      if (!q) return true;
      return [l.name, l.phone, l.email, l.city, l.assignee, l.loanType]
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
  }, [data, search, stageFilter, typeFilter]);

  const collectionRows = useMemo(() => {
    const rows = (data?.payments ?? []).map((p) => ({ payment: p, lead: leadById.get(p.leadId) }));
    return rows.filter(({ payment: p }) => {
      if (collectionFilter === "overdue") return !p.paidDate && p.dueDate < today;
      if (collectionFilter === "upcoming") return !p.paidDate && p.dueDate >= today;
      if (collectionFilter === "paid") return !!p.paidDate;
      return true;
    });
  }, [data, leadById, collectionFilter, today]);

  function LeadCard({ lead, showAdvance }: { lead: Lead; showAdvance?: boolean }) {
    const next = NEXT_STAGE[lead.stage];
    const overdueFollowUp =
      lead.followUpDate && lead.followUpDate < today && !TERMINAL.includes(lead.stage);
    return (
      <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3">
        <button
          type="button"
          className="flex w-full items-start gap-3 text-left"
          onClick={() => setSelectedId(lead.id)}
          aria-label={`Open ${lead.name}`}
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--surface-2)] text-sm font-bold text-[var(--accent)]">
            {initials(lead.name)}
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex items-center justify-between gap-2">
              <span className="truncate font-semibold">{lead.name}</span>
              <StageBadge stage={lead.stage} />
            </span>
            <span className="mt-0.5 block text-sm text-[var(--dim)]">
              {lead.loanType} loan{lead.city ? ` · ${lead.city}` : ""}
              {lead.assignee ? ` · ${lead.assignee}` : ""}
            </span>
            <span className="mt-1 flex flex-wrap items-baseline gap-x-3 text-sm">
              <span className="money font-semibold">{fmtCompact(lead.amount)}</span>
              <span className="text-[var(--dim)]">
                EMI <span className="money">{fmtINR(emiOf(lead))}</span> × {lead.tenureMonths}
              </span>
              {lead.creditScore != null && (
                <span className={lead.creditScore >= 750 ? "text-[var(--accent)]" : lead.creditScore >= 650 ? "text-[var(--brass)]" : "text-[var(--brick)]"}>
                  Score {lead.creditScore}
                </span>
              )}
            </span>
            {lead.followUpDate && !TERMINAL.includes(lead.stage) && (
              <span className={`mt-1 block text-xs ${overdueFollowUp ? "font-semibold text-[var(--brick)]" : "text-[var(--dim)]"}`}>
                Follow-up {fmtDate(lead.followUpDate)}{overdueFollowUp ? " — overdue" : ""}
              </span>
            )}
          </span>
        </button>
        {showAdvance && next && (
          <button
            type="button"
            className={`${btnGhost} mt-2 w-full`}
            disabled={moveStage.isPending}
            onClick={() => moveStage.mutate({ id: lead.id, stage: next })}
            aria-label={`Move ${lead.name} to ${stageLabel(next)}`}
          >
            Move to {stageLabel(next)} →
          </button>
        )}
      </div>
    );
  }

  function PaymentRow({ payment, lead }: { payment: Payment; lead: Lead | undefined }) {
    const overdue = !payment.paidDate && payment.dueDate < today;
    return (
      <div className="flex items-center gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3">
        <div className="min-w-0 flex-1">
          <button
            type="button"
            className="text-left font-semibold"
            onClick={() => lead && setSelectedId(lead.id)}
            aria-label={`Open ${lead?.name ?? "lead"}`}
          >
            {lead?.name ?? "Deleted lead"}
          </button>
          <p className="text-sm text-[var(--dim)]">
            EMI #{payment.installmentNo} · due {fmtDate(payment.dueDate)}
            {payment.paidDate ? ` · paid ${fmtDate(payment.paidDate)}` : overdue ? " · overdue" : ""}
          </p>
        </div>
        <span className={`money font-semibold ${overdue ? "text-[var(--brick)]" : ""}`}>
          {fmtINR(payment.amount)}
        </span>
        {payment.paidDate ? (
          <button
            type="button"
            className={btnGhost}
            disabled={markPayment.isPending}
            onClick={() => markPayment.mutate({ id: payment.id, paid: false })}
            aria-label={`Mark EMI ${payment.installmentNo} for ${lead?.name ?? ""} unpaid`}
          >
            Undo
          </button>
        ) : (
          <button
            type="button"
            className={btnPrimary}
            disabled={markPayment.isPending}
            onClick={() => markPayment.mutate({ id: payment.id, paid: true })}
            aria-label={`Mark EMI ${payment.installmentNo} for ${lead?.name ?? ""} paid`}
          >
            Mark paid
          </button>
        )}
      </div>
    );
  }

  const tabs = [
    { key: "dashboard", label: "Dashboard" },
    { key: "pipeline", label: "Pipeline" },
    { key: "leads", label: "Leads" },
    { key: "collections", label: "Collections" },
  ] as const;

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <header className="sticky top-0 z-20 border-b border-[var(--border)] bg-[var(--bg)]/95 pt-safe backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-2 px-4 py-3">
          <span className="order-1 text-sm text-[var(--dim)] sm:hidden">
            {stats.activeCount} active leads
            {stats.overdueCount > 0 ? ` · ${stats.overdueCount} overdue EMIs` : ""}
          </span>
          <nav
            aria-label="CRM sections"
            className="order-3 grid w-full grid-cols-4 gap-1 sm:order-1 sm:flex sm:w-auto sm:flex-1"
          >
            {tabs.map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => setTab(t.key)}
                aria-pressed={tab === t.key}
                className={`whitespace-nowrap rounded-full px-1 py-2 text-center text-[13px] font-semibold sm:shrink-0 sm:px-3.5 sm:text-sm ${
                  tab === t.key
                    ? "bg-[var(--accent)] text-[var(--on-accent)]"
                    : "text-[var(--dim)]"
                }`}
              >
                {t.label}
                {t.key === "collections" && stats.overdueCount > 0 && (
                  <span className="ml-1.5 rounded-full bg-[var(--brick)] px-1.5 py-0.5 text-xs font-bold text-white">
                    {stats.overdueCount}
                  </span>
                )}
              </button>
            ))}
          </nav>
          <span className="order-2 ml-auto flex shrink-0 gap-1.5 sm:ml-0">
            <button type="button" className={btnGhost} onClick={exportData} aria-label="Export CRM data as JSON backup">
              Export
            </button>
            <button
              type="button"
              className={btnGhost}
              onClick={() => importRef.current?.click()}
              aria-label="Import CRM data from a JSON backup"
            >
              Import
            </button>
            <input
              ref={importRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              aria-label="Choose backup file to import"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) importData(file);
                e.target.value = "";
              }}
            />
            <button
              type="button"
              className={btnPrimary}
              onClick={() => {
                setFormError("");
                setFormLead("new");
              }}
            >
              + Add lead
            </button>
          </span>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 pb-16 pt-4">
        {notice && (
          <div role="status" className="mb-3 flex items-center justify-between rounded-lg bg-[var(--surface-2)] px-3 py-2 text-sm">
            <span>{notice}</span>
            <button type="button" aria-label="Dismiss notice" className="px-2 font-bold" onClick={() => setNotice("")}>
              ×
            </button>
          </div>
        )}

        {state.isPending && <p className="py-16 text-center text-[var(--dim)]">Loading your CRM…</p>}
        {state.error && (
          <div className="py-16 text-center">
            <p className="text-[var(--brick)]">Couldn't load the CRM: {state.error.message}</p>
            <button type="button" className={`${btnGhost} mt-3`} onClick={() => state.refetch()}>
              Retry
            </button>
          </div>
        )}

        {data && tab === "dashboard" && (
          <div className="space-y-6">
            <section aria-label="Portfolio summary" className="grid grid-cols-3 gap-2 sm:gap-3">
              {[
                { label: "Pipeline value", value: fmtCompact(stats.pipelineValue), sub: `${stats.activeCount} active leads` },
                { label: "Disbursed", value: fmtCompact(stats.disbursedValue), sub: `${stats.disbursedCount} loan${stats.disbursedCount === 1 ? "" : "s"} live` },
                {
                  label: "Overdue EMIs",
                  value: fmtCompact(stats.overdueValue),
                  sub: `${stats.overdueCount} installments`,
                  danger: stats.overdueCount > 0,
                },
              ].map((c) => (
                <div key={c.label} className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 sm:p-4">
                  <p className="text-xs font-semibold uppercase tracking-wide text-[var(--dim)]">{c.label}</p>
                  <p className={`money mt-1 text-xl font-bold sm:text-3xl ${c.danger ? "text-[var(--brick)]" : ""}`}>
                    {c.value}
                  </p>
                  <p className="mt-0.5 text-xs text-[var(--dim)] sm:text-sm">{c.sub}</p>
                </div>
              ))}
            </section>

            {stats.leads.length === 0 ? (
              <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 text-center sm:p-10">
                <h1 className="text-2xl font-bold tracking-tight">Run your lending desk from one place</h1>
                <p className="mx-auto mt-2 max-w-md text-[var(--dim)]">
                  Capture loan leads, move them from first call to disbursal, generate EMI
                  schedules, and chase collections before they slip.
                </p>
                <div className="mx-auto mt-6 grid max-w-lg gap-3 text-left sm:grid-cols-3">
                  {[
                    ["1. Add a lead", "Name, loan type, amount, rate and tenure — EMI is worked out for you."],
                    ["2. Move the pipeline", "Docs, underwriting, approval, disbursal — one tap per stage."],
                    ["3. Collect EMIs", "Generate the schedule and mark installments paid as they land."],
                  ].map(([h, b]) => (
                    <div key={h} className="rounded-xl bg-[var(--surface-2)] p-3">
                      <p className="font-semibold">{h}</p>
                      <p className="mt-1 text-sm text-[var(--dim)]">{b}</p>
                    </div>
                  ))}
                </div>
                <button
                  type="button"
                  className={`${btnPrimary} mt-6 px-6 py-3 text-base`}
                  onClick={() => setFormLead("new")}
                >
                  + Add your first lead
                </button>
                <div>
                  <button type="button" className={`${btnGhost} mt-3`} onClick={loadSampleData}>
                    Or load sample data to explore
                  </button>
                  <p className="mx-auto mt-4 max-w-md text-sm text-[var(--dim)]">
                    This standalone version saves everything in this browser
                    (localStorage) — no account, no server. Use Export in the
                    header to back up or move your data.
                  </p>
                </div>
              </section>
            ) : (
              <>
                <div className="grid gap-6 lg:grid-cols-2">
                  <section aria-label="Pipeline funnel" className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
                    <div className="flex items-baseline justify-between">
                      <h2 className="font-bold">Pipeline funnel</h2>
                      <span className="text-sm text-[var(--dim)]">{stats.approvalRate}% reached approval</span>
                    </div>
                    <div className="mt-3 space-y-2.5">
                      {STAGES.filter((s) => s.key !== "rejected" && s.key !== "lost").map((s) => {
                        const rows = stats.leads.filter((l) => l.stage === s.key);
                        const max = Math.max(1, ...STAGES.map((x) => stats.leads.filter((l) => l.stage === x.key).length));
                        return (
                          <button
                            key={s.key}
                            type="button"
                            className="block w-full text-left"
                            aria-label={`Show ${s.label} leads in pipeline`}
                            onClick={() => {
                              setPipelineStage(s.key);
                              setTab("pipeline");
                            }}
                          >
                            <span className="flex justify-between text-sm">
                              <span>{s.label}</span>
                              <span className="text-[var(--dim)]">
                                {rows.length} · <span className="money">{fmtCompact(rows.reduce((a, l) => a + l.amount, 0))}</span>
                              </span>
                            </span>
                            <span className="mt-1 block h-2.5 overflow-hidden rounded-full bg-[var(--surface-2)]">
                              <span
                                className="block h-full rounded-full bg-[var(--accent)]"
                                style={{ width: `${Math.max(rows.length ? 6 : 0, (rows.length / max) * 100)}%` }}
                              />
                            </span>
                          </button>
                        );
                      })}
                    </div>
                    <p className="mt-3 text-sm text-[var(--dim)]">
                      Rejected {stats.leads.filter((l) => l.stage === "rejected").length} · Lost{" "}
                      {stats.leads.filter((l) => l.stage === "lost").length} · Due this month{" "}
                      <span className="money">{fmtINR(stats.dueMonthValue)}</span> · Collected so far{" "}
                      <span className="money">{fmtINR(stats.collectedValue)}</span>
                    </p>
                  </section>

                  <section aria-label="Follow-ups and tasks" className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
                    <h2 className="font-bold">Needs attention today</h2>
                    {stats.followUpsDue.length === 0 && (data.tasks.filter((t) => !t.done && t.dueDate <= today).length === 0) && (
                      <p className="mt-2 text-sm text-[var(--dim)]">
                        Nothing due. Follow-ups you set on leads and tasks you add will show up here.
                      </p>
                    )}
                    <div className="mt-3 space-y-2">
                      {stats.followUpsDue.slice(0, 5).map((l) => (
                        <button
                          key={l.id}
                          type="button"
                          onClick={() => setSelectedId(l.id)}
                          aria-label={`Follow up with ${l.name}`}
                          className="flex w-full items-center justify-between rounded-lg bg-[var(--surface-2)] px-3 py-2 text-left text-sm"
                        >
                          <span>
                            <span className="font-semibold">{l.name}</span> · {stageLabel(l.stage)}
                            {l.phone ? ` · ${l.phone}` : ""}
                          </span>
                          <span className={l.followUpDate && l.followUpDate < today ? "font-semibold text-[var(--brick)]" : "text-[var(--dim)]"}>
                            {fmtDate(l.followUpDate)}
                          </span>
                        </button>
                      ))}
                      {data.tasks
                        .filter((t) => !t.done)
                        .slice(0, 6)
                        .map((t) => (
                          <div key={t.id} className="flex items-center gap-2 rounded-lg bg-[var(--surface-2)] px-3 py-2 text-sm">
                            <input
                              type="checkbox"
                              checked={t.done}
                              aria-label={`Mark task done: ${t.title}`}
                              className="h-5 w-5 shrink-0 accent-[var(--accent)]"
                              onChange={(e) => toggleTask.mutate({ id: t.id, done: e.target.checked })}
                            />
                            <span className="min-w-0 flex-1">
                              {t.title}
                              {t.leadId && leadById.get(t.leadId) ? (
                                <span className="text-[var(--dim)]"> · {leadById.get(t.leadId)?.name}</span>
                              ) : null}
                            </span>
                            <span className={t.dueDate < today ? "font-semibold text-[var(--brick)]" : "text-[var(--dim)]"}>
                              {fmtDate(t.dueDate)}
                            </span>
                            <button
                              type="button"
                              aria-label={`Delete task: ${t.title}`}
                              className="px-1 text-[var(--dim)]"
                              onClick={() => deleteTask.mutate(t.id)}
                            >
                              ×
                            </button>
                          </div>
                        ))}
                    </div>
                    <form
                      className="mt-3 flex flex-wrap gap-2"
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (!taskTitle.trim()) {
                          setTaskError("Give the task a title.");
                          return;
                        }
                        setTaskError("");
                        addTask.mutate(
                          { title: taskTitle.trim(), dueDate: taskDate, leadId: null },
                          { onSuccess: () => setTaskTitle("") },
                        );
                      }}
                    >
                      <input
                        aria-label="New task title"
                        className={`${inputCls} min-w-40 flex-1`}
                        value={taskTitle}
                        onChange={(e) => setTaskTitle(e.target.value)}
                        placeholder="Add a task, e.g. Call DSA for leads"
                      />
                      <input
                        type="date"
                        aria-label="Task due date"
                        className={`${inputCls} w-auto`}
                        value={taskDate}
                        onChange={(e) => setTaskDate(e.target.value)}
                      />
                      <button type="submit" className={btnPrimary} disabled={addTask.isPending}>
                        Add task
                      </button>
                      {taskError && <p className="w-full text-sm text-[var(--brick)]">{taskError}</p>}
                    </form>
                  </section>
                </div>

                <section aria-label="Recent activity" className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
                  <h2 className="font-bold">Recent activity</h2>
                  {data.activities.length === 0 ? (
                    <p className="mt-2 text-sm text-[var(--dim)]">Stage moves, call logs and EMI payments will appear here.</p>
                  ) : (
                    <ul className="mt-3 space-y-2.5">
                      {data.activities.slice(0, 10).map((a) => (
                        <li key={a.id} className="flex gap-3 text-sm">
                          <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-[var(--accent)]" />
                          <span className="min-w-0">
                            <button
                              type="button"
                              className="font-semibold"
                              onClick={() => setSelectedId(a.leadId)}
                              aria-label={`Open ${leadById.get(a.leadId)?.name ?? "lead"}`}
                            >
                              {leadById.get(a.leadId)?.name ?? "Lead"}
                            </button>{" "}
                            <span className="text-[var(--dim)]">
                              {a.note} · {fmtDate(a.createdAt)}
                            </span>
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </>
            )}
          </div>
        )}

        {data && tab === "pipeline" && (
          <div>
            <div className="mb-3 flex gap-1.5 overflow-x-auto pb-1 lg:hidden" role="group" aria-label="Pipeline stage">
              {STAGES.map((s) => {
                const count = stats.leads.filter((l) => l.stage === s.key).length;
                return (
                  <button
                    key={s.key}
                    type="button"
                    aria-pressed={pipelineStage === s.key}
                    onClick={() => setPipelineStage(s.key)}
                    className={`shrink-0 rounded-full border px-3 py-1.5 text-sm font-medium ${
                      pipelineStage === s.key
                        ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                        : "border-[var(--border)] bg-[var(--surface)] text-[var(--dim)]"
                    }`}
                  >
                    {s.label} ({count})
                  </button>
                );
              })}
            </div>
            <div className="space-y-3 lg:hidden">
              {stats.leads.filter((l) => l.stage === pipelineStage).length === 0 && (
                <p className="rounded-xl border border-dashed border-[var(--border)] p-6 text-center text-[var(--dim)]">
                  No leads in {stageLabel(pipelineStage)} yet.
                </p>
              )}
              {stats.leads
                .filter((l) => l.stage === pipelineStage)
                .map((l) => <LeadCard key={l.id} lead={l} showAdvance />)}
            </div>
            <div className="hidden gap-3 overflow-x-auto pb-2 lg:flex">
              {STAGES.map((s) => {
                const rows = stats.leads.filter((l) => l.stage === s.key);
                return (
                  <section key={s.key} aria-label={`${s.label} column`} className="w-72 shrink-0">
                    <div className="mb-2 flex items-baseline justify-between px-1">
                      <h2 className="text-sm font-bold uppercase tracking-wide text-[var(--dim)]">
                        {s.label} · {rows.length}
                      </h2>
                      <span className="money text-sm text-[var(--dim)]">
                        {fmtCompact(rows.reduce((a, l) => a + l.amount, 0))}
                      </span>
                    </div>
                    <div className="space-y-2">
                      {rows.length === 0 && (
                        <p className="rounded-xl border border-dashed border-[var(--border)] p-4 text-center text-sm text-[var(--dim)]">
                          Empty
                        </p>
                      )}
                      {rows.map((l) => <LeadCard key={l.id} lead={l} showAdvance />)}
                    </div>
                  </section>
                );
              })}
            </div>
          </div>
        )}

        {data && tab === "leads" && (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2">
              <input
                type="search"
                aria-label="Search leads"
                className={`${inputCls} min-w-48 flex-1`}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search name, phone, city, officer…"
              />
              <select
                aria-label="Filter by stage"
                className={`${inputCls} w-auto`}
                value={stageFilter}
                onChange={(e) => setStageFilter(e.target.value as Stage | "all")}
              >
                <option value="all">All stages</option>
                {STAGES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
              </select>
              <select
                aria-label="Filter by loan type"
                className={`${inputCls} w-auto`}
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value)}
              >
                <option value="all">All loan types</option>
                {LOAN_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </div>
            <p className="text-sm text-[var(--dim)]">
              {filteredLeads.length} of {stats.leads.length} leads ·{" "}
              <span className="money">{fmtCompact(filteredLeads.reduce((a, l) => a + l.amount, 0))}</span> total
            </p>
            {filteredLeads.length === 0 ? (
              <p className="rounded-xl border border-dashed border-[var(--border)] p-8 text-center text-[var(--dim)]">
                {stats.leads.length === 0
                  ? "No leads yet. Add your first one to start the pipeline."
                  : "No leads match these filters."}
              </p>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {filteredLeads.map((l) => <LeadCard key={l.id} lead={l} />)}
              </div>
            )}
          </div>
        )}

        {data && tab === "collections" && (
          <div className="space-y-3">
            <section aria-label="Collections summary" className="grid grid-cols-3 gap-2 sm:gap-3">
              {[
                { label: "Overdue", value: fmtCompact(stats.overdueValue), danger: stats.overdueCount > 0 },
                { label: "Due this month", value: fmtCompact(stats.dueMonthValue) },
                { label: "Collected", value: fmtCompact(stats.collectedValue) },
              ].map((c) => (
                <div key={c.label} className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 sm:p-4">
                  <p className="text-xs font-semibold uppercase tracking-wide text-[var(--dim)]">{c.label}</p>
                  <p className={`money mt-1 text-xl font-bold sm:text-2xl ${c.danger ? "text-[var(--brick)]" : ""}`}>{c.value}</p>
                </div>
              ))}
            </section>
            <div className="flex gap-1.5 overflow-x-auto pb-1" role="group" aria-label="Collections filter">
              {(
                [
                  ["overdue", "Overdue"],
                  ["upcoming", "Upcoming"],
                  ["paid", "Paid"],
                  ["all", "All"],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={collectionFilter === key}
                  onClick={() => setCollectionFilter(key)}
                  className={`shrink-0 rounded-full border px-3 py-1.5 text-sm font-medium ${
                    collectionFilter === key
                      ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                      : "border-[var(--border)] bg-[var(--surface)] text-[var(--dim)]"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            {collectionRows.length === 0 ? (
              <p className="rounded-xl border border-dashed border-[var(--border)] p-8 text-center text-[var(--dim)]">
                {data.payments.length === 0
                  ? "No EMI schedules yet. Open a disbursed lead and generate its EMI schedule to start tracking collections."
                  : collectionFilter === "overdue"
                    ? "Nothing overdue. Collections are clean."
                    : "Nothing in this list."}
              </p>
            ) : (
              <div className="space-y-2">
                {collectionRows.map(({ payment, lead }) => (
                  <PaymentRow key={payment.id} payment={payment} lead={lead} />
                ))}
              </div>
            )}
          </div>
        )}
      </main>

      {formLead && (
        <div className="fixed inset-0 z-40 overflow-y-auto bg-black/50" role="dialog" aria-modal="true" aria-label={formLead === "new" ? "Add lead" : "Edit lead"}>
          <div className="mx-auto my-4 w-[min(94vw,560px)] rounded-2xl bg-[var(--surface)] p-5 pb-safe sm:my-10">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-lg font-bold">{formLead === "new" ? "Add lead" : `Edit ${formLead.name}`}</h2>
              <button type="button" aria-label="Close lead form" className="px-2 text-xl" onClick={() => setFormLead(null)}>
                ×
              </button>
            </div>
            <LeadForm
              key={formLead === "new" ? "new" : formLead.id}
              initial={formLead === "new" ? null : formLead}
              saving={saveLead.isPending}
              error={formError}
              onSubmit={(v) => saveLead.mutate(v)}
              onCancel={() => setFormLead(null)}
            />
          </div>
        </div>
      )}

      {selected && data && (
        <LeadDetail
          key={selected.id}
          lead={selected}
          payments={data.payments.filter((p) => p.leadId === selected.id)}
          activities={data.activities.filter((a) => a.leadId === selected.id)}
          tasks={data.tasks.filter((t) => t.leadId === selected.id)}
          today={today}
          onClose={() => setSelectedId(null)}
          onEdit={() => {
            setFormError("");
            setFormLead(selected);
          }}
          onMove={(stage) => moveStage.mutate({ id: selected.id, stage })}
          onDelete={() => deleteLead.mutate(selected.id)}
          onAddActivity={(kind, note) => addActivity.mutate({ leadId: selected.id, kind, note })}
          onGenerate={(firstDueDate) => generateSchedule.mutate({ leadId: selected.id, firstDueDate })}
          onMarkPayment={(id, paid) => markPayment.mutate({ id, paid })}
          onDeletePayment={(id) => deletePayment.mutate(id)}
          onAddTask={(title, dueDate) => addTask.mutate({ title, dueDate, leadId: selected.id })}
          onToggleTask={(id, done) => toggleTask.mutate({ id, done })}
          busy={moveStage.isPending || generateSchedule.isPending || markPayment.isPending}
        />
      )}
    </div>
  );
}

function LeadDetail({
  lead,
  payments,
  activities,
  tasks,
  today,
  onClose,
  onEdit,
  onMove,
  onDelete,
  onAddActivity,
  onGenerate,
  onMarkPayment,
  onDeletePayment,
  onAddTask,
  onToggleTask,
  busy,
}: {
  lead: Lead;
  payments: Payment[];
  activities: State["activities"];
  tasks: State["tasks"];
  today: string;
  onClose: () => void;
  onEdit: () => void;
  onMove: (stage: Stage) => void;
  onDelete: () => void;
  onAddActivity: (kind: "note" | "call", note: string) => void;
  onGenerate: (firstDueDate: string) => void;
  onMarkPayment: (id: number, paid: boolean) => void;
  onDeletePayment: (id: number) => void;
  onAddTask: (title: string, dueDate: string) => void;
  onToggleTask: (id: number, done: boolean) => void;
  busy: boolean;
}) {
  const [note, setNote] = useState("");
  const [noteKind, setNoteKind] = useState<"note" | "call">("note");
  const [noteError, setNoteError] = useState("");
  const [firstDue, setFirstDue] = useState(today);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [taskTitle, setTaskTitle] = useState("");
  const [taskDate, setTaskDate] = useState(today);
  const next = NEXT_STAGE[lead.stage];
  const emi = emiOf(lead);
  const paidCount = payments.filter((p) => p.paidDate).length;
  const outstanding = payments.filter((p) => !p.paidDate).reduce((s, p) => s + p.amount, 0);

  const facts: [string, string][] = [
    ["Loan", `${lead.loanType} · ${fmtINR(lead.amount)}`],
    ["EMI", emi ? `${fmtINR(emi)} × ${lead.tenureMonths} months` : "—"],
    ["Rate / tenure", `${lead.interestRate}% p.a. · ${lead.tenureMonths} months`],
    ["Credit score", lead.creditScore == null ? "Not checked" : String(lead.creditScore)],
    ["Monthly income", lead.monthlyIncome == null ? "—" : fmtINR(lead.monthlyIncome)],
    ["FOIR", lead.monthlyIncome && emi ? `${Math.round((emi / lead.monthlyIncome) * 100)}% of income` : "—"],
    ["Source", lead.source],
    ["Assigned to", lead.assignee || "Unassigned"],
    ["City", lead.city || "—"],
    ["Next follow-up", fmtDate(lead.followUpDate)],
    ["Disbursed on", fmtDate(lead.disbursedDate)],
    ["Lead since", fmtDate(lead.createdAt)],
  ];

  return (
    <div className="fixed inset-0 z-40 bg-black/50" role="dialog" aria-modal="true" aria-label={`Lead ${lead.name}`}>
      <div className="absolute inset-y-0 right-0 flex w-[min(100vw,520px)] flex-col bg-[var(--surface)] shadow-xl">
        <div className="flex items-start gap-3 border-b border-[var(--border)] p-4 pt-safe">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--surface-2)] font-bold text-[var(--accent)]">
            {initials(lead.name)}
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-lg font-bold">{lead.name}</h2>
            <p className="text-sm text-[var(--dim)]">
              {lead.phone || "No phone"}
              {lead.email ? ` · ${lead.email}` : ""}
            </p>
            <div className="mt-1.5 flex flex-wrap items-center gap-2">
              <StageBadge stage={lead.stage} />
              <span className="money text-sm font-semibold">{fmtCompact(lead.amount)}</span>
              <span className="text-sm text-[var(--dim)]">{lead.loanType} loan</span>
            </div>
          </div>
          <button type="button" aria-label="Close lead details" className="px-2 text-2xl leading-none" onClick={onClose}>
            ×
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-4 pb-safe">
          <div className="flex flex-wrap gap-2">
            {lead.phone && (
              <a className={btnPrimary} href={`tel:${lead.phone}`} aria-label={`Call ${lead.name}`}>
                Call
              </a>
            )}
            {lead.email && (
              <a className={btnGhost} href={`mailto:${lead.email}`} aria-label={`Email ${lead.name}`}>
                Email
              </a>
            )}
            <button type="button" className={btnGhost} onClick={onEdit}>
              Edit details
            </button>
            {next && (
              <button
                type="button"
                className={btnPrimary}
                disabled={busy}
                onClick={() => onMove(next)}
                aria-label={`Move ${lead.name} to ${stageLabel(next)}`}
              >
                Move to {stageLabel(next)} →
              </button>
            )}
          </div>

          <div>
            <label className={labelCls} htmlFor="detail-stage">Pipeline stage</label>
            <select
              id="detail-stage"
              className={inputCls}
              value={lead.stage}
              disabled={busy}
              onChange={(e) => onMove(e.target.value as Stage)}
            >
              {STAGES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
            </select>
          </div>

          <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
            {facts.map(([k, v]) => (
              <div key={k}>
                <dt className="text-xs font-semibold uppercase tracking-wide text-[var(--dim)]">{k}</dt>
                <dd className="mt-0.5 text-sm font-medium">{v}</dd>
              </div>
            ))}
          </dl>
          {lead.notes && (
            <div className="rounded-lg bg-[var(--surface-2)] p-3 text-sm">
              <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-[var(--dim)]">Notes</p>
              <p className="whitespace-pre-wrap">{lead.notes}</p>
            </div>
          )}

          <section aria-label="EMI schedule">
            <h3 className="font-bold">EMI schedule</h3>
            {payments.length > 0 ? (
              <>
                <p className="mt-1 text-sm text-[var(--dim)]">
                  {paidCount} of {payments.length} paid · <span className="money">{fmtINR(outstanding)}</span> outstanding
                </p>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-[var(--surface-2)]">
                  <div
                    className="h-full rounded-full bg-[var(--accent)]"
                    style={{ width: `${payments.length ? (paidCount / payments.length) * 100 : 0}%` }}
                  />
                </div>
                <ul className="mt-3 space-y-1.5">
                  {payments.slice(0, 24).map((p) => {
                    const overdue = !p.paidDate && p.dueDate < today;
                    return (
                      <li
                        key={p.id}
                        className="flex items-center gap-2 rounded-lg border border-[var(--border)] px-3 py-2 text-sm"
                      >
                        <span className="w-14 shrink-0 text-[var(--dim)]">EMI #{p.installmentNo}</span>
                        <span className={`flex-1 ${overdue ? "font-semibold text-[var(--brick)]" : ""}`}>
                          {fmtDate(p.dueDate)}
                          {p.paidDate ? ` · paid ${fmtDate(p.paidDate)}` : overdue ? " · overdue" : ""}
                        </span>
                        <span className="money font-semibold">{fmtINR(p.amount)}</span>
                        {p.paidDate ? (
                          <button
                            type="button"
                            className={btnGhost}
                            onClick={() => onMarkPayment(p.id, false)}
                            aria-label={`Mark EMI ${p.installmentNo} unpaid`}
                          >
                            Undo
                          </button>
                        ) : (
                          <button
                            type="button"
                            className={btnPrimary}
                            onClick={() => onMarkPayment(p.id, true)}
                            aria-label={`Mark EMI ${p.installmentNo} paid`}
                          >
                            Paid
                          </button>
                        )}
                        <button
                          type="button"
                          className="px-1 text-[var(--dim)]"
                          onClick={() => onDeletePayment(p.id)}
                          aria-label={`Delete EMI ${p.installmentNo}`}
                        >
                          ×
                        </button>
                      </li>
                    );
                  })}
                </ul>
                {payments.length > 24 && (
                  <p className="mt-2 text-sm text-[var(--dim)]">
                    Showing first 24 of {payments.length} installments — the rest are in Collections.
                  </p>
                )}
              </>
            ) : (
              <div className="mt-2 rounded-lg bg-[var(--surface-2)] p-3">
                <p className="text-sm text-[var(--dim)]">
                  No schedule yet. Generate {lead.tenureMonths} monthly installments of{" "}
                  <span className="money font-semibold text-[var(--text)]">{fmtINR(emi)}</span> from the
                  loan amount, rate and tenure.
                </p>
                <div className="mt-3 flex flex-wrap items-end gap-2">
                  <div>
                    <label className={labelCls} htmlFor="first-due">First EMI due</label>
                    <input
                      id="first-due"
                      type="date"
                      className={inputCls}
                      value={firstDue}
                      onChange={(e) => setFirstDue(e.target.value)}
                    />
                  </div>
                  <button
                    type="button"
                    className={btnPrimary}
                    disabled={busy || !firstDue || lead.amount <= 0}
                    onClick={() => onGenerate(firstDue)}
                  >
                    Generate EMI schedule
                  </button>
                </div>
                {lead.amount <= 0 && (
                  <p className="mt-2 text-sm text-[var(--brick)]">Set a loan amount first (Edit details).</p>
                )}
              </div>
            )}
          </section>

          <section aria-label="Lead tasks">
            <h3 className="font-bold">Tasks</h3>
            <div className="mt-2 space-y-1.5">
              {tasks.map((t) => (
                <label key={t.id} className="flex items-center gap-2 rounded-lg bg-[var(--surface-2)] px-3 py-2 text-sm">
                  <input
                    type="checkbox"
                    checked={t.done}
                    aria-label={`Mark task done: ${t.title}`}
                    className="h-5 w-5 accent-[var(--accent)]"
                    onChange={(e) => onToggleTask(t.id, e.target.checked)}
                  />
                  <span className={`flex-1 ${t.done ? "text-[var(--dim)] line-through" : ""}`}>{t.title}</span>
                  <span className={!t.done && t.dueDate < today ? "font-semibold text-[var(--brick)]" : "text-[var(--dim)]"}>
                    {fmtDate(t.dueDate)}
                  </span>
                </label>
              ))}
              {tasks.length === 0 && <p className="text-sm text-[var(--dim)]">No tasks for this lead yet.</p>}
            </div>
            <form
              className="mt-2 flex flex-wrap gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (!taskTitle.trim()) return;
                onAddTask(taskTitle.trim(), taskDate);
                setTaskTitle("");
              }}
            >
              <input
                aria-label="Task for this lead"
                className={`${inputCls} min-w-36 flex-1`}
                value={taskTitle}
                onChange={(e) => setTaskTitle(e.target.value)}
                placeholder="e.g. Collect bank statements"
              />
              <input
                type="date"
                aria-label="Lead task due date"
                className={`${inputCls} w-auto`}
                value={taskDate}
                onChange={(e) => setTaskDate(e.target.value)}
              />
              <button type="submit" className={btnGhost}>Add task</button>
            </form>
          </section>

          <section aria-label="Activity timeline">
            <h3 className="font-bold">Timeline</h3>
            <form
              className="mt-2 space-y-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (!note.trim()) {
                  setNoteError("Write the note or call outcome first.");
                  return;
                }
                setNoteError("");
                onAddActivity(noteKind, note.trim());
                setNote("");
              }}
            >
              <div className="flex gap-2">
                <select
                  aria-label="Entry type"
                  className={`${inputCls} w-auto`}
                  value={noteKind}
                  onChange={(e) => setNoteKind(e.target.value as "note" | "call")}
                >
                  <option value="note">Note</option>
                  <option value="call">Call log</option>
                </select>
                <input
                  aria-label="Note or call outcome"
                  className={`${inputCls} flex-1`}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="e.g. Spoke — sending salary slips today"
                />
                <button type="submit" className={btnPrimary}>Log</button>
              </div>
              {noteError && <p className="text-sm text-[var(--brick)]">{noteError}</p>}
            </form>
            <ul className="mt-3 space-y-2.5">
              {activities.map((a) => (
                <li key={a.id} className="flex gap-3 text-sm">
                  <span
                    className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${
                      a.kind === "call" ? "bg-[var(--brass)]" : a.kind === "stage" ? "bg-[var(--brick)]" : "bg-[var(--accent)]"
                    }`}
                  />
                  <span>
                    <span className="font-medium capitalize">{a.kind}</span>{" "}
                    <span className="text-[var(--dim)]">
                      {a.note} · {fmtDate(a.createdAt)}
                    </span>
                  </span>
                </li>
              ))}
              {activities.length === 0 && <li className="text-sm text-[var(--dim)]">No activity yet.</li>}
            </ul>
          </section>

          <section aria-label="Danger zone" className="border-t border-[var(--border)] pt-4">
            {confirmDelete ? (
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span>Delete {lead.name} and all its EMIs, tasks and history?</span>
                <button
                  type="button"
                  className="rounded-lg bg-[var(--brick)] px-3 py-2 font-semibold text-white"
                  onClick={onDelete}
                >
                  Yes, delete
                </button>
                <button type="button" className={btnGhost} onClick={() => setConfirmDelete(false)}>
                  Keep lead
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="text-sm font-medium text-[var(--brick)]"
                onClick={() => setConfirmDelete(true)}
              >
                Delete this lead
              </button>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
