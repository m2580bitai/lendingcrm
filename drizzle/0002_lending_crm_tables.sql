DROP TABLE entry_details;
--> statement-breakpoint
DROP TABLE entries;
--> statement-breakpoint
CREATE TABLE leads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '',
  loan_type TEXT NOT NULL DEFAULT 'Personal',
  amount INTEGER NOT NULL DEFAULT 0,
  tenure_months INTEGER NOT NULL DEFAULT 12,
  interest_rate REAL NOT NULL DEFAULT 12,
  stage TEXT NOT NULL DEFAULT 'new',
  source TEXT NOT NULL DEFAULT 'Walk-in',
  assignee TEXT NOT NULL DEFAULT '',
  credit_score INTEGER,
  monthly_income INTEGER,
  follow_up_date TEXT,
  disbursed_date TEXT,
  notes TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE activities (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  lead_id INTEGER NOT NULL,
  kind TEXT NOT NULL DEFAULT 'note',
  note TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  lead_id INTEGER,
  title TEXT NOT NULL,
  due_date TEXT NOT NULL,
  done INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  lead_id INTEGER NOT NULL,
  installment_no INTEGER NOT NULL DEFAULT 1,
  due_date TEXT NOT NULL,
  amount INTEGER NOT NULL,
  paid_amount INTEGER,
  paid_date TEXT,
  created_at INTEGER NOT NULL
);
