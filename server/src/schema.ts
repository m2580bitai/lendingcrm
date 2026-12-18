import { integer, real, sqliteTable, text } from "drizzle-orm/sqlite-core";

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

export const leads = sqliteTable("leads", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  phone: text("phone").notNull().default(""),
  email: text("email").notNull().default(""),
  city: text("city").notNull().default(""),
  loanType: text("loan_type").notNull().default("Personal"),
  amount: integer("amount").notNull().default(0),
  tenureMonths: integer("tenure_months").notNull().default(12),
  interestRate: real("interest_rate").notNull().default(12),
  stage: text("stage", { enum: STAGES }).notNull().default("new"),
  source: text("source").notNull().default("Walk-in"),
  assignee: text("assignee").notNull().default(""),
  creditScore: integer("credit_score"),
  monthlyIncome: integer("monthly_income"),
  followUpDate: text("follow_up_date"),
  disbursedDate: text("disbursed_date"),
  notes: text("notes").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const activities = sqliteTable("activities", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  leadId: integer("lead_id").notNull(),
  kind: text("kind", { enum: ["note", "call", "stage", "system"] })
    .notNull()
    .default("note"),
  note: text("note").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const tasks = sqliteTable("tasks", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  leadId: integer("lead_id"),
  title: text("title").notNull(),
  dueDate: text("due_date").notNull(),
  done: integer("done", { mode: "boolean" }).notNull().default(false),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const payments = sqliteTable("payments", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  leadId: integer("lead_id").notNull(),
  installmentNo: integer("installment_no").notNull().default(1),
  dueDate: text("due_date").notNull(),
  amount: integer("amount").notNull(),
  paidAmount: integer("paid_amount"),
  paidDate: text("paid_date"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});
