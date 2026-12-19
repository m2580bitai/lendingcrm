// Standalone (no-server) data layer for the Lending CRM.
//
// This mirrors every action in ../../server/src/actions.ts — same fields,
// same EMI maths, same activity logging — but persists to the browser's
// localStorage instead of a database. Data therefore lives in one browser
// on one device: it is not shared between people or devices, and clearing
// site data deletes it. Use Export / Import in the app header to move or
// back up your data as JSON.

export const STAGES = [
  "new",
  "contacted",
  "docs",
  "underwriting",
  "approved",
  "disbursed",
  "rejected",
  "lost",
] as const;
export type Stage = (typeof STAGES)[number];

export type Lead = {
  id: number;
  name: string;
  phone: string;
  email: string;
  city: string;
  loanType: string;
  amount: number;
  tenureMonths: number;
  interestRate: number;
  stage: Stage;
  source: string;
  assignee: string;
  creditScore: number | null;
  monthlyIncome: number | null;
  followUpDate: string | null;
  disbursedDate: string | null;
  notes: string;
  createdAt: string;
  updatedAt: string;
};

export type Task = {
  id: number;
  leadId: number | null;
  title: string;
  dueDate: string;
  done: boolean;
};

export type Payment = {
  id: number;
  leadId: number;
  installmentNo: number;
  dueDate: string;
  amount: number;
  paidAmount: number | null;
  paidDate: string | null;
};

export type Activity = {
  id: number;
  leadId: number;
  kind: "note" | "call" | "stage" | "system";
  note: string;
  createdAt: string;
};

export type State = {
  leads: Lead[];
  tasks: Task[];
  payments: Payment[];
  activities: Activity[];
};

export type LeadFields = Omit<Lead, "id" | "disbursedDate" | "createdAt" | "updatedAt">;

export const EMPTY_STATE: State = { leads: [], tasks: [], payments: [], activities: [] };

const STORAGE_KEY = "lending-crm-v1";

export function todayISO(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function normalize(state: State): State {
  return {
    leads: [...state.leads].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    tasks: [...state.tasks].sort(
      (a, b) => a.dueDate.localeCompare(b.dueDate) || a.id - b.id,
    ),
    payments: [...state.payments].sort(
      (a, b) => a.dueDate.localeCompare(b.dueDate) || a.id - b.id,
    ),
    activities: [...state.activities].sort((a, b) => b.id - a.id).slice(0, 300),
  };
}

export function isValidState(value: unknown): value is State {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    Array.isArray(v.leads) &&
    Array.isArray(v.tasks) &&
    Array.isArray(v.payments) &&
    Array.isArray(v.activities)
  );
}

export function loadState(): State {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return EMPTY_STATE;
    const parsed: unknown = JSON.parse(raw);
    return isValidState(parsed) ? normalize(parsed) : EMPTY_STATE;
  } catch {
    return EMPTY_STATE;
  }
}

export function saveState(state: State): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Storage full or blocked (e.g. private mode): the app still works
    // for this session, it just will not persist across reloads.
  }
}

function nextId(rows: { id: number }[]): number {
  return rows.reduce((max, r) => Math.max(max, r.id), 0) + 1;
}

function logActivity(
  state: State,
  leadId: number,
  kind: Activity["kind"],
  note: string,
): State {
  const activity: Activity = {
    id: nextId(state.activities),
    leadId,
    kind,
    note,
    createdAt: new Date().toISOString(),
  };
  return { ...state, activities: [activity, ...state.activities] };
}

function emiAmount(principal: number, annualRatePct: number, months: number): number {
  if (principal <= 0 || months <= 0) return 0;
  const r = annualRatePct / 1200;
  if (r === 0) return Math.round(principal / months);
  const factor = Math.pow(1 + r, months);
  return Math.round((principal * r * factor) / (factor - 1));
}

function addMonths(dateISO: string, months: number): string {
  const [y = 1970, m = 1, d = 1] = dateISO.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + months, d));
  return dt.toISOString().slice(0, 10);
}

type Result<T> = { state: State; result: T };

export const ops = {
  createLead(state: State, fields: LeadFields): Result<{ id: number }> {
    const now = new Date().toISOString();
    const lead: Lead = {
      ...fields,
      id: nextId(state.leads),
      disbursedDate: fields.stage === "disbursed" ? todayISO() : null,
      createdAt: now,
      updatedAt: now,
    };
    const next = logActivity(
      { ...state, leads: [lead, ...state.leads] },
      lead.id,
      "system",
      `Lead created at stage “${fields.stage}”.`,
    );
    return { state: normalize(next), result: { id: lead.id } };
  },

  updateLead(state: State, args: { id: number } & LeadFields): Result<{ ok: true }> {
    const { id, ...fields } = args;
    const existing = state.leads.find((l) => l.id === id);
    if (!existing) throw new Error("That lead no longer exists.");
    const updated: Lead = {
      ...existing,
      ...fields,
      disbursedDate:
        fields.stage === "disbursed"
          ? (existing.disbursedDate ?? todayISO())
          : existing.disbursedDate,
      updatedAt: new Date().toISOString(),
    };
    let next: State = {
      ...state,
      leads: state.leads.map((l) => (l.id === id ? updated : l)),
    };
    if (existing.stage !== fields.stage) {
      next = logActivity(
        next,
        id,
        "stage",
        `Stage moved from ${existing.stage} to ${fields.stage}.`,
      );
    }
    return { state: normalize(next), result: { ok: true } };
  },

  deleteLead(state: State, args: { id: number }): Result<{ ok: true }> {
    return {
      state: normalize({
        leads: state.leads.filter((l) => l.id !== args.id),
        tasks: state.tasks.filter((t) => t.leadId !== args.id),
        payments: state.payments.filter((p) => p.leadId !== args.id),
        activities: state.activities.filter((a) => a.leadId !== args.id),
      }),
      result: { ok: true },
    };
  },

  moveStage(state: State, args: { id: number; stage: Stage }): Result<{ ok: true }> {
    const existing = state.leads.find((l) => l.id === args.id);
    if (!existing) throw new Error("That lead no longer exists.");
    const updated: Lead = {
      ...existing,
      stage: args.stage,
      disbursedDate:
        args.stage === "disbursed"
          ? (existing.disbursedDate ?? todayISO())
          : existing.disbursedDate,
      updatedAt: new Date().toISOString(),
    };
    const next = logActivity(
      { ...state, leads: state.leads.map((l) => (l.id === args.id ? updated : l)) },
      args.id,
      "stage",
      `Stage moved from ${existing.stage} to ${args.stage}.`,
    );
    return { state: normalize(next), result: { ok: true } };
  },

  addActivity(
    state: State,
    args: { leadId: number; kind: "note" | "call"; note: string },
  ): Result<{ ok: true }> {
    let next = logActivity(state, args.leadId, args.kind, args.note);
    next = {
      ...next,
      leads: next.leads.map((l) =>
        l.id === args.leadId ? { ...l, updatedAt: new Date().toISOString() } : l,
      ),
    };
    return { state: normalize(next), result: { ok: true } };
  },

  addTask(
    state: State,
    args: { title: string; dueDate: string; leadId: number | null },
  ): Result<{ id: number }> {
    const task: Task = { ...args, id: nextId(state.tasks), done: false };
    return {
      state: normalize({ ...state, tasks: [...state.tasks, task] }),
      result: { id: task.id },
    };
  },

  toggleTask(state: State, args: { id: number; done: boolean }): Result<{ ok: true }> {
    return {
      state: normalize({
        ...state,
        tasks: state.tasks.map((t) => (t.id === args.id ? { ...t, done: args.done } : t)),
      }),
      result: { ok: true },
    };
  },

  deleteTask(state: State, args: { id: number }): Result<{ ok: true }> {
    return {
      state: normalize({ ...state, tasks: state.tasks.filter((t) => t.id !== args.id) }),
      result: { ok: true },
    };
  },

  generateSchedule(
    state: State,
    args: { leadId: number; firstDueDate: string },
  ): Result<{ installments: number; emi: number }> {
    const lead = state.leads.find((l) => l.id === args.leadId);
    if (!lead) throw new Error("That lead no longer exists.");
    if (lead.amount <= 0) {
      throw new Error("Set a loan amount before generating the EMI schedule.");
    }
    const existing = state.payments.filter((p) => p.leadId === args.leadId);
    if (existing.some((p) => p.paidDate)) {
      throw new Error(
        "Some installments are already paid, so the schedule can't be regenerated.",
      );
    }
    const emi = emiAmount(lead.amount, lead.interestRate, lead.tenureMonths);
    let id = nextId(state.payments);
    const rows: Payment[] = Array.from({ length: lead.tenureMonths }, (_, i) => ({
      id: id++,
      leadId: lead.id,
      installmentNo: i + 1,
      dueDate: addMonths(args.firstDueDate, i),
      amount: emi,
      paidAmount: null,
      paidDate: null,
    }));
    const next = logActivity(
      {
        ...state,
        payments: [...state.payments.filter((p) => p.leadId !== lead.id), ...rows],
      },
      lead.id,
      "system",
      `EMI schedule generated: ${lead.tenureMonths} installments of ₹${emi.toLocaleString("en-IN")}.`,
    );
    return {
      state: normalize(next),
      result: { installments: lead.tenureMonths, emi },
    };
  },

  addPayment(
    state: State,
    args: { leadId: number; dueDate: string; amount: number },
  ): Result<{ id: number }> {
    const existing = state.payments.filter((p) => p.leadId === args.leadId);
    const payment: Payment = {
      ...args,
      id: nextId(state.payments),
      installmentNo: existing.length + 1,
      paidAmount: null,
      paidDate: null,
    };
    return {
      state: normalize({ ...state, payments: [...state.payments, payment] }),
      result: { id: payment.id },
    };
  },

  markPayment(state: State, args: { id: number; paid: boolean }): Result<{ ok: true }> {
    const payment = state.payments.find((p) => p.id === args.id);
    if (!payment) throw new Error("That installment no longer exists.");
    let next: State = {
      ...state,
      payments: state.payments.map((p) =>
        p.id === args.id
          ? args.paid
            ? { ...p, paidAmount: p.amount, paidDate: todayISO() }
            : { ...p, paidAmount: null, paidDate: null }
          : p,
      ),
    };
    if (args.paid) {
      next = logActivity(
        next,
        payment.leadId,
        "system",
        `EMI #${payment.installmentNo} of ₹${payment.amount.toLocaleString("en-IN")} marked paid.`,
      );
    }
    return { state: normalize(next), result: { ok: true } };
  },

  deletePayment(state: State, args: { id: number }): Result<{ ok: true }> {
    return {
      state: normalize({
        ...state,
        payments: state.payments.filter((p) => p.id !== args.id),
      }),
      result: { ok: true },
    };
  },
};
