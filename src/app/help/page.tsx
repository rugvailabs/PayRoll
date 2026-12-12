import type { Metadata } from "next";
import Link from "next/link";
import { APP_NAME } from "@/lib/brand";

export const metadata: Metadata = { title: "User Guide" };

type NavItem = { id: string; label: string };
const NAV: NavItem[] = [
  { id: "getting-started", label: "Signing in" },
  { id: "employees", label: "For employees" },
  { id: "staff", label: "For admins & staff" },
  { id: "clients", label: "For clients" },
  { id: "notifications", label: "Notifications & email" },
  { id: "security", label: "Security & data" },
];

function Section({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-24 border-b border-slate-100 py-10 first:pt-0 last:border-0">
      <h2 className="text-xl font-semibold tracking-tight text-slate-900">{title}</h2>
      <div className="mt-4 space-y-5 text-[15px] leading-relaxed text-slate-600">{children}</div>
    </section>
  );
}

function SubHeading({ children }: { children: React.ReactNode }) {
  return <h3 className="pt-1 text-[15px] font-semibold text-slate-900">{children}</h3>;
}

function Steps({ items }: { items: React.ReactNode[] }) {
  return (
    <ol className="list-decimal space-y-1.5 pl-5 marker:font-medium marker:text-slate-400">
      {items.map((it, i) => (
        <li key={i}>{it}</li>
      ))}
    </ol>
  );
}

function List({ items }: { items: React.ReactNode[] }) {
  return (
    <ul className="list-disc space-y-1.5 pl-5 marker:text-slate-300">
      {items.map((it, i) => (
        <li key={i}>{it}</li>
      ))}
    </ul>
  );
}

function Note({ tone = "info", children }: { tone?: "info" | "warning"; children: React.ReactNode }) {
  const cls =
    tone === "warning"
      ? "border-amber-200 bg-amber-50 text-amber-900"
      : "border-brand-100 bg-brand-50 text-brand-900";
  return <p className={`rounded-lg border px-4 py-3 text-sm ${cls}`}>{children}</p>;
}

export default function HelpPage() {
  return (
    <div className="min-h-screen bg-white">
      <header className="sticky top-0 z-10 border-b border-slate-100 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <Link href="/login" className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-brand-500 to-brand-700 text-sm font-bold text-white">
              {APP_NAME.charAt(0)}
            </span>
            <span className="font-semibold tracking-tight text-slate-900">{APP_NAME}</span>
            <span className="ml-1 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-500">User guide</span>
          </Link>
          <Link href="/login" className="text-sm font-medium text-brand-600 hover:underline">
            Back to sign in
          </Link>
        </div>
      </header>

      <div className="mx-auto max-w-6xl px-6 py-10">
        <div className="max-w-2xl">
          <h1 className="text-[28px] font-semibold tracking-tight text-slate-900">PayFlow user guide</h1>
          <p className="mt-2 text-[15px] leading-relaxed text-slate-500">
            How to sign in and get your work done in PayFlow — for employees submitting timesheets, admins and staff
            running the back office, and client approvers reviewing hours and invoices.
          </p>
        </div>

        <div className="mt-10 grid gap-10 lg:grid-cols-[200px_1fr]">
          <nav className="hidden lg:block">
            <div className="sticky top-24 space-y-1 border-l border-slate-100 pl-4 text-sm">
              {NAV.map((n) => (
                <a key={n.id} href={`#${n.id}`} className="block py-1 text-slate-500 hover:text-brand-600">
                  {n.label}
                </a>
              ))}
            </div>
          </nav>

          {/* Mobile TOC */}
          <nav className="-mx-6 flex gap-2 overflow-x-auto border-b border-slate-100 px-6 pb-4 lg:hidden">
            {NAV.map((n) => (
              <a
                key={n.id}
                href={`#${n.id}`}
                className="shrink-0 rounded-full border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:border-brand-300 hover:text-brand-600"
              >
                {n.label}
              </a>
            ))}
          </nav>

          <div className="min-w-0">
            <Section id="getting-started" title="Signing in">
              <p>
                PayFlow has three kinds of accounts — <b>admin/staff</b>, <b>employee</b>, and <b>client</b> — and
                everyone signs in on the same page, with a tab at the top to pick which kind of account you have.
              </p>

              <SubHeading>Admin, Manager or Accountant (staff)</SubHeading>
              <p>
                Use the <b>Admin</b> tab with your work email and password. If your organization&apos;s administrator
                invited you, check your email for a &ldquo;Your account is ready&rdquo; message and use the link there
                to set your password the first time.
              </p>

              <SubHeading>Employee</SubHeading>
              <p>
                Use the <b>Employee</b> tab. Employees don&apos;t sign up themselves — your administrator creates your
                login and emails you an invite with a link to set your password. If you haven&apos;t received one,
                ask your administrator to resend it.
              </p>

              <SubHeading>Client (approver at a client company)</SubHeading>
              <p>
                Your staffing agency&apos;s administrator sets up your client-portal login and emails you an invite,
                the same way as for employees. Use the link in that email to set your password and sign in.
              </p>

              <SubHeading>Forgot your password, or more than one company?</SubHeading>
              <List
                items={[
                  <>
                    Click <b>Forgot password?</b> on the sign-in page and enter your email — a reset link is sent to
                    you.
                  </>,
                  <>
                    If the same email address is used for accounts at more than one company, you&apos;ll be asked for
                    a <b>company code</b> to tell them apart. You can find this on your invite email, or leave it
                    blank to reset the password for every matching account at once.
                  </>,
                  "The first time you sign in with a temporary password, you'll be asked to set a new one before continuing.",
                ]}
              />
            </Section>

            <Section id="employees" title="For employees">
              <SubHeading>Your profile</SubHeading>
              <p>
                <b>My Profile</b> shows your personal details and employment information. Pay rate, bank details,
                employee ID, status, and anything under Employment (job title, department, employment type,
                classification, reporting manager, payroll/worker ID) are admin-only — you&apos;ll see them, but can&apos;t
                edit them directly. If something is wrong, use the <b>Request a correction</b> link on your profile
                page to notify your administrator.
              </p>
              <p>You can edit your own contact details, address, and emergency information directly.</p>

              <SubHeading>Submitting a timesheet</SubHeading>
              <Steps
                items={[
                  <>Go to <b>My Timesheets</b> and open the period you need to fill in, or start a new one.</>,
                  <>
                    For each day, set the <b>Type</b> — Worked, Paid leave, or Unpaid leave — and enter hours.
                    Weekends default to Worked-only and are greyed out unless leave was already recorded on them,
                    since they&apos;re not normally scheduled work days.
                  </>,
                  "Enter hours as a number of hours (e.g. 8 or 7.5) or as hours:minutes (e.g. 7:30). Overtime has its own column and only applies to Worked days.",
                  <>
                    Attach the client-approved timesheet (PDF, PNG or JPG, up to <b>3&nbsp;MB</b>). This is required
                    before you can submit any timesheet with billable (Worked or Overtime) hours on it.
                  </>,
                  "Totals at the top of the page update live as you type, so you can check Total, Billable, Regular, Overtime, Paid leave and Unpaid leave before submitting.",
                  "Click Submit. Your timesheet goes to your approver and you can no longer edit it unless it's sent back to you.",
                ]}
              />

              <SubHeading>After you submit</SubHeading>
              <List
                items={[
                  <>
                    <b>Approved</b> — nothing more to do. You&apos;ll get a notification and email.
                  </>,
                  <>
                    <b>Rejected / sent back</b> — your approver left a note explaining what to fix. Make the change
                    and resubmit; your approver is notified this is a resubmission, not a brand-new timesheet.
                  </>,
                  <>
                    Submitted by mistake, or need to change something before anyone reviews it? Use{" "}
                    <b>Withdraw &amp; edit</b> on the timesheet to pull it back to draft yourself.
                  </>,
                ]}
              />
            </Section>

            <Section id="staff" title="For admins, managers & accountants">
              <p>
                What you can see and do depends on your role. Admins have full access; Managers handle people,
                clients, placements and timesheet approvals; Accountants handle invoices, payments and reports.
              </p>

              <SubHeading>Employees, clients & placements</SubHeading>
              <List
                items={[
                  <><b>Employees</b> — add and edit employee records, create their login, and resend invites if they lose their welcome email.</>,
                  <><b>Clients</b> — add the companies you staff for, with billing contacts and payment terms.</>,
                  <>
                    <b>Placements</b> — link an employee to a client with a bill rate (what the client pays) and pay
                    rate (what the employee earns). If the pay rate is higher than the bill rate, you&apos;ll be
                    warned how much is lost per hour before saving. You can&apos;t create two active placements for
                    the same employee, client and start date by accident — PayFlow blocks the duplicate.
                  </>,
                ]}
              />

              <SubHeading>Reviewing timesheets</SubHeading>
              <List
                items={[
                  "Open a submitted timesheet to check hours against the attached client-approved sheet.",
                  <>
                    <b>Approve</b>, or <b>Reject</b> with a note explaining what the employee needs to fix — a reason
                    is required when rejecting.
                  </>,
                  "Approve several at once from the timesheet list with bulk approve.",
                  "Already-approved timesheets can be reopened to draft if something needs correcting, as long as they haven't been invoiced yet.",
                ]}
              />

              <SubHeading>Invoicing & payments</SubHeading>
              <List
                items={[
                  "Raise an invoice from one or more approved timesheets for a client, then send it by email.",
                  <>
                    Record a payment against an invoice with the amount, date and method. If the payment doesn&apos;t
                    exactly match the balance, add a <b>deduction</b> (e.g. a fee that settles the balance without
                    cash changing hands) or an <b>additional amount</b> (e.g. a reimbursement) to explain the
                    difference — both require an amount and a reason.
                  </>,
                  <>
                    Made a mistake on a recorded payment? Use <b>Reverse</b> or <b>Correct</b> — both require a
                    reason and a one-time verification code emailed to you, and never silently edit the original
                    record; the old entry stays visible, struck through, alongside the correction.
                  </>,
                  "Put an invoice on hold to pause automatic overdue reminders, change its due date, or void it if it should never have been sent.",
                  "The Accounting page gives you receivables aging and a full transaction history across clients.",
                ]}
              />

              <SubHeading>Settings</SubHeading>
              <List
                items={[
                  "General & alerts — your organization's profile, bank details for invoices, invoice numbering, and overdue-payment reminder emails.",
                  "Departments & job titles — the lookup lists used across employee records.",
                  "Staff — add Manager/Accountant/Admin logins and manage who has access (employee and client logins are managed from their own profile pages instead).",
                ]}
              />
              <p>Admins also manage the organization&apos;s subscription from the <b>Billing</b> page.</p>
            </Section>

            <Section id="clients" title="For clients">
              <p>
                Your client portal gives you visibility into the consultants placed with your company, their
                timesheets, your invoices, and your payment history — all scoped to your company only.
              </p>
              <List
                items={[
                  "Your dashboard highlights timesheets waiting on you (if your company reviews them directly) and any overdue balance.",
                  "Review a submitted timesheet's hours against the attached client-approved sheet, and approve it if your company has portal approval enabled — otherwise your staffing agency's own team approves it, and you can still view it here.",
                  "Open any invoice to see its line items, status, and full payment history, and download a PDF copy.",
                  "Your payments page shows a running balance and everything recorded against it, including any deductions or additional amounts your agency added.",
                ]}
              />
            </Section>

            <Section id="notifications" title="Notifications & email">
              <p>
                PayFlow tells you about things that need your attention two ways: an in-app notification (the bell
                icon in the top bar) and an email to your account address. You&apos;ll be notified for things like a
                timesheet being submitted, rejected, resubmitted or approved, a profile edit made on your behalf by
                an admin, and overdue invoice reminders.
              </p>
              <Note>
                Staff accounts can also see every email the system has sent from the <b>Email Outbox</b> page — handy
                for confirming a notification actually went out, or re-reading one.
              </Note>
            </Section>

            <Section id="security" title="Security & data">
              <List
                items={[
                  "Each organization's data is completely isolated from every other organization using PayFlow.",
                  "Attachments (client-approved timesheets) are limited to 3 MB, in PDF, PNG or JPG format.",
                  "Reversing or correcting a recorded payment always requires a reason and a one-time email code — nothing is changed silently.",
                  "Only your administrator can grant or change staff system roles, and only admins can edit the admin-only fields on an employee's profile.",
                ]}
              />
              <Note tone="warning">
                Never share your password or one-time verification codes with anyone, including someone claiming to
                be from PayFlow support.
              </Note>
            </Section>
          </div>
        </div>
      </div>
    </div>
  );
}
