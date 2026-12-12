# PayFlow — Requirements Document

This document describes what PayFlow does today, as a reference for product, engineering and QA. It
is derived from the current codebase (not a pre-implementation spec), and should be kept in sync as
the application changes. For setup/run instructions see `README.md`; for end-user instructions see
the in-app guide at `/help`.

## 1. Purpose

PayFlow is a multi-tenant back-office system for staffing and consulting companies. It covers the
full cycle of placing an employee with a client, collecting and approving their timesheets, billing
the client, and tracking payment against that invoice — with a self-service portal for both
employees and client approvers.

## 2. Actors / Roles

| Role | Kind of account | Summary |
|---|---|---|
| **Admin** | Staff | Full access to every feature, including organization settings, staff logins and subscription billing. |
| **Manager** | Staff | Employees, clients, placements, and timesheet approval. No invoicing/payments, no settings. |
| **Accountant** | Staff | Invoices, payments, and accounting/reporting. Read-only on employees/clients. No timesheet approval, no settings. |
| **Employee** | Portal user | Views their own profile, submits their own timesheets, sees their own notifications. No access to other employees' data. |
| **Client** | Portal user | Views only their own company's consultants, timesheets, invoices and payment history. Optionally approves timesheets online. |

Permissions are enforced centrally (`src/lib/auth.ts`, `can(role, permission)`), not per-page, so a
new page automatically inherits the same role restrictions as the rest of the app.

Every business record belongs to exactly one `Organization` (tenant); every database query and
server action is scoped by the signed-in user's `organizationId`. Organizations cannot see or affect
each other's data under any circumstance.

## 3. Functional Requirements

### 3.1 Authentication & Accounts

- FR-1.1 Users sign in with email + password on a single sign-in page with **Admin** and **Employee**
  tabs; the correct tab must be selected for the account type being signed into.
- FR-1.2 If the same email address is used for accounts in more than one organization, the user must
  additionally supply that organization's **company code** to disambiguate.
- FR-1.3 Staff and employee accounts are never self-registered by the account holder (except the
  very first Admin, via **Create an account** / `/signup`, which creates a new organization).
  Employee and client-portal logins are created by an administrator, who chooses to deliver
  credentials either as a **set-password email link** (default, expires after 7 days) or as a
  **temporary password** (emailed or shown once for the admin to share manually; the user must
  change it on first sign-in).
- FR-1.4 **Forgot password** sends a reset link (valid 24 hours) to the email on file; if the email
  matches accounts in multiple organizations and no company code was given, a reset link is sent for
  each one.
- FR-1.5 A locked-out or deactivated account (`isActive = false`) cannot sign in.
- FR-1.6 Known gap: the sign-in page has no **Client** tab, even though client invite/reset emails
  link to `/login?portal=client`. A client's very first session (via the invite link's automatic
  sign-in) works, but a later sign-in attempt on the plain sign-in page currently has no way to
  select the Client tab and will be rejected. See §6.

### 3.2 Organization Settings (Admin only)

- FR-2.1 Admins maintain the organization's profile: name, contact details, tax ID, logo, and
  banking details shown on invoices.
- FR-2.2 Admins configure invoice numbering (prefix + next number) and the default payment-terms
  period (days).
- FR-2.3 Admins configure the overdue-reminder schedule as a list of day offsets relative to an
  invoice's due date (negative = before due, 0 = on due date, positive = days overdue), and can
  disable reminders organization-wide.
- FR-2.4 Admins maintain lookup lists: **Departments** and **Job titles**, used on employee records.
- FR-2.5 Admins manage staff logins (Admin / Manager / Accountant): invite, change role, deactivate /
  reactivate, reset to a temporary password. Employee and client logins are managed from their own
  profile pages instead, not from Settings.

### 3.3 Employee Management

- FR-3.1 Staff with `employees.manage` can create and edit employee records: personal details,
  contact info, employment details (job title, department, employment type, classification, work
  authorization, category, reporting manager, date of joining), pay details (pay type, default pay
  rate, partial bank details), and status (Active / Inactive / Terminated).
- FR-3.2 An employee may optionally be given a portal login and, at the same time, a first placement
  (client, dates, bill/pay rates) from the same onboarding form.
- FR-3.3 Only the last 4 digits of an SSN and of a bank account number are ever stored.
- FR-3.4 An employee **cannot edit their own** admin-controlled fields (job title, department,
  employment type, classification, reporting manager, date of joining, work authorization, category,
  profile type, payroll ID, worker ID, pay rate, bank details, employee ID, status) — these render
  read-only on the employee's own profile page, with a "request a correction" path that notifies the
  administrator. This is enforced server-side as well as in the UI.
- FR-3.5 When an administrator edits an employee's profile, the affected employee is notified
  (in-app + email) of what changed, if they have a linked login.
- FR-3.6 Staff with `employees.view` only may view, not edit, employee records.

### 3.4 Client Management

- FR-4.1 Staff with `clients.manage` create and edit client companies: billing contact and email
  (plus optional CC list), payment terms, invoice frequency, and reminder settings.
- FR-4.2 Each client has a **Client portal approval** toggle: when on, the client's own portal users
  approve/reject submitted timesheets online; when off, only internal staff approve, and the client
  portal is read-only for timesheets.
- FR-4.3 Client-portal logins are created from the client record, the same invite/temporary-password
  mechanism as employees.
- FR-4.4 A client can be marked Inactive, which also disables its portal users' access.

### 3.5 Placements

- FR-5.1 A placement links one employee to one client with: start date (and optional end date),
  timesheet frequency (weekly/biweekly/semimonthly/monthly), bill rate and pay rate per hour (plus
  optional overtime rates), project name and PO number.
- FR-5.2 The system blocks creating a second **active** placement for the same employee, client and
  start date — this is checked server-side, not just in the UI.
- FR-5.3 If the pay rate entered is **higher than** the bill rate, the user is warned how much is
  lost per hour and must explicitly confirm before saving.
- FR-5.4 A placement can be ended (status → Ended); its timesheet history is retained.

### 3.6 Timesheets

- FR-6.1 A timesheet covers one placement's billing period (per its configured frequency) and moves
  through the statuses **Draft → Submitted → Approved**, or **Submitted → Rejected** (sent back to
  the employee for correction, who then resubmits).
- FR-6.2 For each day in the period, the employee (or staff, entering on their behalf) records a
  **type** — Worked, Paid leave, or Unpaid leave — and hours. Weekend days default to Worked-only and
  the type selector is disabled unless a leave type is already recorded on that day, since weekends
  are not normally scheduled.
- FR-6.3 Hours are accepted as a plain number (e.g. `8`, `7.5`) or `H:MM` (e.g. `7:30`); overtime is
  a separate field and only applies to Worked days; leave is taken in half-day or full-day
  increments.
- FR-6.4 No more than 24 hours total may be recorded against a single day, and hours may not be
  recorded outside the placement's active date range.
- FR-6.5 Live, client-side totals (Total, Billable, Regular, Overtime, Paid leave, Unpaid leave)
  update as the form is edited, before saving.
- FR-6.6 Submitting a timesheet with any billable (Worked or Overtime) hours **requires** at least
  one attached client-approved timesheet file (PDF, PNG or JPG, **max 3 MB**).
- FR-6.7 Rejecting a submitted timesheet **requires** a note explaining what to fix; this is enforced
  server-side and surfaced as a persistent inline error, not a transient toast.
- FR-6.8 Resubmitting a previously rejected timesheet produces a distinguishable notification/email
  ("resubmitted", noting it was previously sent back) rather than looking identical to a first-time
  submission.
- FR-6.9 Approving a timesheet does not overwrite its original **Submitted** timestamp if one already
  exists (e.g. re-approving after a reopen).
- FR-6.10 Staff may approve multiple submitted timesheets at once (bulk approve), and may reopen an
  approved timesheet back to Draft as long as it has not yet been invoiced.
- FR-6.11 An employee may withdraw their own still-pending (Submitted) timesheet back to Draft to
  make further changes before anyone reviews it.
- FR-6.12 Removing an attached file asks for confirmation naming the file before deleting it.

### 3.7 Invoicing

- FR-7.1 Staff with `invoices.manage` raise an invoice from one or more approved, not-yet-invoiced
  timesheets for a single client; line amounts are bill rate × hours (overtime at its own rate).
- FR-7.2 An invoice moves through **Draft → Sent → (Partial/Paid/Settled) → Void**; sending emails
  the client the invoice PDF.
- FR-7.3 An invoice's due date can be changed, and it can be put **on hold** to pause automatic
  overdue reminders without voiding it (e.g. while a dispute is resolved).
- FR-7.4 A timesheet already on an invoice can be **revoked** back off it (e.g. a client disputes the
  hours), with an optional note to the employee.
- FR-7.5 Voiding an invoice requires confirmation and is only available to users who can void (same
  permission gate as managing invoices).

### 3.8 Payments & Adjustments

- FR-8.1 Staff with `payments.manage` record a payment against an open invoice: amount, date, method
  (ACH/Wire/Check/Card/Other), and an optional reference.
- FR-8.2 If the amount doesn't exactly match the remaining balance, the difference must be explained
  with one or more **deductions** (e.g. a fee that settles the balance without cash being received)
  or **additional amounts** (e.g. a reimbursement, never counted toward invoice revenue) — never
  left unexplained. Each deduction/addition line requires both an amount and a reason; this is
  validated client-side with an inline message immediately on attempting to record the payment (not
  only after confirming), and re-validated server-side regardless.
- FR-8.3 A payment amount, deduction amount, and additional amount must each be a positive number
  (deduction/addition reasons may describe either a positive or a situational adjustment, but the
  amount itself is always entered as positive and the type — deduction vs. addition — determines its
  effect).
- FR-8.4 Recording a payment is confirmed before it's committed ("Record this payment?").
- FR-8.5 A recorded payment can be **reversed** (voided) or **corrected** (reversed and replaced with
  a new one). Both require a typed reason **and** a one-time verification code emailed to the acting
  user, and neither edits the original record in place — the original stays visible, struck through,
  with its reversal reason, alongside whatever replaced it.
- FR-8.6 A duplicate submission of the same payment (same invoice, amount, date) is detected and
  reported back rather than recorded twice.
- FR-8.7 A payment receipt can optionally be emailed to the client when recording a payment, and can
  be resent at any time afterward.

### 3.9 Accounting / Receivables

- FR-9.1 Staff with `payments.manage` see receivables aging (current / 1–30 / 31–60 / 61–90 / 90+
  days) by client and by candidate, and a full transaction history including reversed/corrected
  payments.
- FR-9.2 Aging data and the invoice/payment lists can be exported (Excel / PDF ZIP where applicable).

### 3.10 Notifications & Email

- FR-10.1 In-app notifications (bell icon, with unread badge) and email are both sent for key events:
  account created/invited, timesheet due reminder, timesheet submitted/resubmitted (to
  admins/managers), timesheet approved/rejected (to the employee), profile edited by an admin (to the
  employee), invoice sent, payment reminders and overdue summaries, and payment received.
- FR-10.2 Without SMTP configured, outbound email is **logged** to the in-app **Email Outbox**
  (visible to staff) instead of being delivered, so the exact content of every email sent is always
  inspectable.
- FR-10.3 Overdue-reminder emails run on the schedule configured in Settings (§3.2) and are sent at
  most once per offset per invoice.

### 3.11 Client Portal

- FR-11.1 A client-portal user sees only their own company's data: active consultants (without pay
  rates), timesheets (with attached files), invoices (with PDF download), running balance, and
  payment history including any deductions/additional amounts recorded against their payments.
- FR-11.2 If the client's **portal approval** setting is on, the portal user reviews and
  approves/rejects submitted timesheets directly, with the same rejection-requires-a-note rule as
  internal staff; if off, timesheets are view-only for them.

### 3.12 Subscription Billing (SaaS, Admin only)

- FR-12.1 A new organization gets a 14-day free trial; Stripe (USD) or Razorpay (INR) handles
  recurring billing afterward, charged per active employee per month.
- FR-12.2 If a payment fails, admins see a warning for a 7-day grace period; after that the
  organization is **locked** — admins still see the Billing page, everyone else sees an
  access-paused page — until payment succeeds.
- FR-12.3 Existing/demo organizations may be marked **Complimentary**, bypassing billing entirely.
- FR-12.4 With no payment gateway configured, a **Start trial (dev only)** path is available in
  non-production environments; trial/renewal messaging correctly avoids claiming a card was charged
  when no payment method is actually on file under this dev bypass.

## 4. Non-Functional Requirements

- NFR-1 **Multi-tenancy**: every record carries an `organizationId`; no query may omit that scope.
  This is the primary isolation boundary between customers.
- NFR-2 **Least privilege**: role permissions are centrally defined and checked on the server, not
  only hidden in the UI; admin-only employee fields are enforced server-side even if a client
  request tries to submit a change to them.
- NFR-3 **Sensitive data minimization**: SSNs and bank account numbers are stored as last-4 only;
  nothing further is retained.
- NFR-4 **Step-up verification**: destructive/financial corrections (reversing or correcting a
  payment) require a freshly emailed one-time code in addition to a typed reason, and are never
  silent — the prior record remains visible.
- NFR-5 **Attachments**: timesheet attachments are capped at 3 MB (PDF/PNG/JPG) to control storage
  cost; this limit is enforced both client- and server-side.
- NFR-6 **Auditability**: logins, approvals, payment actions and other sensitive events are recorded
  to an audit log and/or the email outbox so behavior can be reconstructed after the fact.
- NFR-7 **No silent failures on required input**: user-facing validation errors (e.g. a missing
  rejection reason, a missing payment-adjustment reason) must be shown as persistent, readable
  messages — not a toast that can disappear before being read, and not a generic browser tooltip in
  place of an explanation specific to the field.
- NFR-8 Performance/availability targets (uptime SLAs, response-time budgets, concurrent-user limits)
  are **not currently formally specified** and should be added here once defined by the business.

## 5. Data Model Overview

See `prisma/schema.prisma` for the authoritative, field-level definition. Top-level entities:

`Organization` → `User` (staff/employee/client login), `Employee`, `Client`, `Placement`
(employee × client with rates), `Timesheet` → `TimesheetEntry` (per day) + `Attachment`, `Invoice` →
`InvoiceLine`, `Payment` → `PaymentAdjustment` (deduction/additional), `VerificationCode` (payment
step-up OTP), `Notification`, `EmailLog`, `AuditLog`, `Department`, `JobTitle`.

Money is stored as integer cents; hours/durations as integer minutes — never floats — to avoid
rounding drift.

## 6. Known Issues / Open Items

- **Client sign-in tab missing** (see FR-1.6): the sign-in page only offers Admin and Employee tabs.
  Client-portal users can only reach the app via their original invite/reset email link; a return
  visit to the plain sign-in page currently has no way to authenticate as a client. Needs either a
  third tab added to the sign-in page or a dedicated client sign-in route.
- The README (`README.md`) references a **Payroll** module (pay runs, pay statements, gross-pay
  calculation) that does not exist in the current codebase — it appears to have been superseded by
  the Accounting (receivables/aging/transactions) feature described in §3.9. The README should be
  reconciled with current functionality.

## 7. Out of Scope (current version)

- Payroll tax withholding, deductions, or any payroll-provider integration.
- Time-clock / punch-based time tracking (timesheets are entered per day, not clocked in/out).
- Mobile native apps (the app is responsive web only).
- Multi-currency invoicing (organization currency is a single field, default USD).
