import { defineAction, z, type ActionsModule, type Ctx } from "@hatch/space-sdk";
import { asc, desc, eq } from "drizzle-orm";
import * as schema from "./schema";

const stageEnum = z.enum(schema.STAGES);
const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a YYYY-MM-DD date");

const leadFields = {
  name: z.string().trim().min(1, "Name is required").max(120),
  phone: z.string().trim().max(20).default(""),
  email: z.string().trim().max(160).default(""),
  city: z.string().trim().max(80).default(""),
  loanType: z.string().trim().min(1).max(40).default("Personal"),
  amount: z.number().int().min(0).max(1_000_000_000).default(0),
  tenureMonths: z.number().int().min(1).max(360).default(12),
  interestRate: z.number().min(0).max(60).default(12),
  stage: stageEnum.default("new"),
  source: z.string().trim().min(1).max(40).default("Walk-in"),
  assignee: z.string().trim().max(80).default(""),
  creditScore: z.number().int().min(300).max(900).nullable().default(null),
  monthlyIncome: z.number().int().min(0).max(100_000_000).nullable().default(null),
  followUpDate: dateStr.nullable().default(null),
  notes: z.string().max(2000).default(""),
};

const leadOut = z.object({
  id: z.number(),
  name: z.string(),
  phone: z.string(),
  email: z.string(),
  city: z.string(),
  loanType: z.string(),
  amount: z.number(),
  tenureMonths: z.number(),
  interestRate: z.number(),
  stage: stageEnum,
  source: z.string(),
  assignee: z.string(),
  creditScore: z.number().nullable(),
  monthlyIncome: z.number().nullable(),
  followUpDate: z.string().nullable(),
  disbursedDate: z.string().nullable(),
  notes: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

const okResponse = z.object({ ok: z.literal(true) });

function todayISO(): string {
  return new Date().toISOString().slice(0, 10);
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

async function logActivity(
  ctx: Ctx,
  leadId: number,
  kind: "note" | "call" | "stage" | "system",
  note: string,
) {
  await ctx.db<typeof schema>().insert(schema.activities).values({ leadId, kind, note });
}

export const Actions = {
  getState: defineAction({
    description:
      "Returns every lead, task, EMI payment and recent activity in the lending CRM.",
    request: z.object({}),
    response: z.object({
      leads: z.array(leadOut),
      tasks: z.array(
        z.object({
          id: z.number(),
          leadId: z.number().nullable(),
          title: z.string(),
          dueDate: z.string(),
          done: z.boolean(),
        }),
      ),
      payments: z.array(
        z.object({
          id: z.number(),
          leadId: z.number(),
          installmentNo: z.number(),
          dueDate: z.string(),
          amount: z.number(),
          paidAmount: z.number().nullable(),
          paidDate: z.string().nullable(),
        }),
      ),
      activities: z.array(
        z.object({
          id: z.number(),
          leadId: z.number(),
          kind: z.enum(["note", "call", "stage", "system"]),
          note: z.string(),
          createdAt: z.string(),
        }),
      ),
    }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const [leadRows, taskRows, paymentRows, activityRows] = await Promise.all([
        db.select().from(schema.leads).orderBy(desc(schema.leads.updatedAt)),
        db.select().from(schema.tasks).orderBy(asc(schema.tasks.dueDate), asc(schema.tasks.id)),
        db.select().from(schema.payments).orderBy(asc(schema.payments.dueDate), asc(schema.payments.id)),
        db.select().from(schema.activities).orderBy(desc(schema.activities.id)).limit(300),
      ]);
      return {
        leads: leadRows.map((r) => ({
          ...r,
          createdAt: r.createdAt.toISOString(),
          updatedAt: r.updatedAt.toISOString(),
        })),
        tasks: taskRows.map((r) => ({
          id: r.id,
          leadId: r.leadId,
          title: r.title,
          dueDate: r.dueDate,
          done: r.done,
        })),
        payments: paymentRows.map((r) => ({
          id: r.id,
          leadId: r.leadId,
          installmentNo: r.installmentNo,
          dueDate: r.dueDate,
          amount: r.amount,
          paidAmount: r.paidAmount,
          paidDate: r.paidDate,
        })),
        activities: activityRows.map((r) => ({
          id: r.id,
          leadId: r.leadId,
          kind: r.kind,
          note: r.note,
          createdAt: r.createdAt.toISOString(),
        })),
      };
    },
  }),

  createLead: defineAction({
    description: "Adds a new loan lead to the CRM pipeline.",
    request: z.object(leadFields),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [inserted] = await db
        .insert(schema.leads)
        .values({
          ...args,
          disbursedDate: args.stage === "disbursed" ? todayISO() : null,
        })
        .returning();
      if (!inserted) throw new Error("Could not add the lead.");
      await logActivity(ctx, inserted.id, "system", `Lead created at stage “${args.stage}”.`);
      ctx.invalidateQueries();
      return { id: inserted.id };
    },
  }),

  updateLead: defineAction({
    description: "Updates a lead's contact, loan and assignment details.",
    request: z.object({ id: z.number().int().positive(), ...leadFields }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      const { id, ...fields } = args;
      const [existing] = await db.select().from(schema.leads).where(eq(schema.leads.id, id));
      if (!existing) throw new Error("That lead no longer exists.");
      await db
        .update(schema.leads)
        .set({
          ...fields,
          disbursedDate:
            fields.stage === "disbursed" ? (existing.disbursedDate ?? todayISO()) : existing.disbursedDate,
          updatedAt: new Date(),
        })
        .where(eq(schema.leads.id, id));
      if (existing.stage !== fields.stage) {
        await logActivity(ctx, id, "stage", `Stage moved from ${existing.stage} to ${fields.stage}.`);
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  deleteLead: defineAction({
    description: "Deletes a lead together with its activities, tasks and EMI payments.",
    request: z.object({ id: z.number().int().positive() }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      await db.batch([
        db.delete(schema.activities).where(eq(schema.activities.leadId, args.id)),
        db.delete(schema.tasks).where(eq(schema.tasks.leadId, args.id)),
        db.delete(schema.payments).where(eq(schema.payments.leadId, args.id)),
        db.delete(schema.leads).where(eq(schema.leads.id, args.id)),
      ]);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  moveStage: defineAction({
    description: "Moves a lead to another pipeline stage and logs the change.",
    request: z.object({ id: z.number().int().positive(), stage: stageEnum }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      const [existing] = await db.select().from(schema.leads).where(eq(schema.leads.id, args.id));
      if (!existing) throw new Error("That lead no longer exists.");
      await db
        .update(schema.leads)
        .set({
          stage: args.stage,
          disbursedDate:
            args.stage === "disbursed" ? (existing.disbursedDate ?? todayISO()) : existing.disbursedDate,
          updatedAt: new Date(),
        })
        .where(eq(schema.leads.id, args.id));
      await logActivity(ctx, args.id, "stage", `Stage moved from ${existing.stage} to ${args.stage}.`);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  addActivity: defineAction({
    description: "Adds a note or call log entry to a lead's timeline.",
    request: z.object({
      leadId: z.number().int().positive(),
      kind: z.enum(["note", "call"]).default("note"),
      note: z.string().trim().min(1, "Write something first").max(1000),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      await logActivity(ctx, args.leadId, args.kind, args.note);
      await ctx
        .db<typeof schema>()
        .update(schema.leads)
        .set({ updatedAt: new Date() })
        .where(eq(schema.leads.id, args.leadId));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  addTask: defineAction({
    description: "Adds a follow-up task, optionally linked to a lead.",
    request: z.object({
      title: z.string().trim().min(1, "Task title is required").max(200),
      dueDate: dateStr,
      leadId: z.number().int().positive().nullable().default(null),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const [inserted] = await ctx
        .db<typeof schema>()
        .insert(schema.tasks)
        .values(args)
        .returning();
      if (!inserted) throw new Error("Could not add the task.");
      ctx.invalidateQueries();
      return { id: inserted.id };
    },
  }),

  toggleTask: defineAction({
    description: "Marks a follow-up task done or not done.",
    request: z.object({ id: z.number().int().positive(), done: z.boolean() }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      await ctx
        .db<typeof schema>()
        .update(schema.tasks)
        .set({ done: args.done })
        .where(eq(schema.tasks.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  deleteTask: defineAction({
    description: "Deletes a follow-up task.",
    request: z.object({ id: z.number().int().positive() }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      await ctx.db<typeof schema>().delete(schema.tasks).where(eq(schema.tasks.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  generateSchedule: defineAction({
    description:
      "Generates the monthly EMI schedule for a lead from its amount, rate and tenure, starting on the given first due date.",
    request: z.object({
      leadId: z.number().int().positive(),
      firstDueDate: dateStr,
    }),
    response: z.object({ installments: z.number(), emi: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [lead] = await db.select().from(schema.leads).where(eq(schema.leads.id, args.leadId));
      if (!lead) throw new Error("That lead no longer exists.");
      if (lead.amount <= 0) throw new Error("Set a loan amount before generating the EMI schedule.");
      const existing = await db
        .select()
        .from(schema.payments)
        .where(eq(schema.payments.leadId, args.leadId));
      if (existing.some((p) => p.paidDate)) {
        throw new Error("Some installments are already paid, so the schedule can't be regenerated.");
      }
      const emi = emiAmount(lead.amount, lead.interestRate, lead.tenureMonths);
      const rows = Array.from({ length: lead.tenureMonths }, (_, i) => ({
        leadId: lead.id,
        installmentNo: i + 1,
        dueDate: addMonths(args.firstDueDate, i),
        amount: emi,
      }));
      await db.delete(schema.payments).where(eq(schema.payments.leadId, lead.id));
      // Insert in chunks so very long tenures stay within statement limits.
      for (let i = 0; i < rows.length; i += 50) {
        await db.insert(schema.payments).values(rows.slice(i, i + 50));
      }
      await logActivity(
        ctx,
        lead.id,
        "system",
        `EMI schedule generated: ${lead.tenureMonths} installments of ₹${emi.toLocaleString("en-IN")}.`,
      );
      ctx.invalidateQueries();
      return { installments: lead.tenureMonths, emi };
    },
  }),

  addPayment: defineAction({
    description: "Adds a single EMI / collection entry for a lead.",
    request: z.object({
      leadId: z.number().int().positive(),
      dueDate: dateStr,
      amount: z.number().int().min(1).max(1_000_000_000),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const existing = await db
        .select()
        .from(schema.payments)
        .where(eq(schema.payments.leadId, args.leadId));
      const [inserted] = await db
        .insert(schema.payments)
        .values({ ...args, installmentNo: existing.length + 1 })
        .returning();
      if (!inserted) throw new Error("Could not add the payment.");
      ctx.invalidateQueries();
      return { id: inserted.id };
    },
  }),

  markPayment: defineAction({
    description: "Marks an EMI installment paid (or back to unpaid).",
    request: z.object({ id: z.number().int().positive(), paid: z.boolean() }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      const [payment] = await db.select().from(schema.payments).where(eq(schema.payments.id, args.id));
      if (!payment) throw new Error("That installment no longer exists.");
      await db
        .update(schema.payments)
        .set(
          args.paid
            ? { paidAmount: payment.amount, paidDate: todayISO() }
            : { paidAmount: null, paidDate: null },
        )
        .where(eq(schema.payments.id, args.id));
      if (args.paid) {
        await logActivity(
          ctx,
          payment.leadId,
          "system",
          `EMI #${payment.installmentNo} of ₹${payment.amount.toLocaleString("en-IN")} marked paid.`,
        );
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  deletePayment: defineAction({
    description: "Deletes a single EMI installment entry.",
    request: z.object({ id: z.number().int().positive() }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      await ctx.db<typeof schema>().delete(schema.payments).where(eq(schema.payments.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),
} satisfies ActionsModule;
