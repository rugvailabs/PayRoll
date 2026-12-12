# PayFlow — Requirements Overview

Prepared for client review. This document summarizes what PayFlow does: how people use it, what each
part of the system is responsible for, and what's intentionally left out of the current version.

## What PayFlow is

PayFlow is a back-office system built for staffing and consulting companies. It covers the full
cycle of placing a consultant with a client, collecting and approving their hours, billing the
client for that work, and keeping track of what's been paid and what's still outstanding.

Each company that uses PayFlow has its own private workspace. Nothing in one company's workspace is
ever visible to another.

## Who uses it

PayFlow has three kinds of users, each seeing only what's relevant to them:

**Administrator** — runs the back office. Sets up the company profile, adds employees and clients,
creates placements, reviews and approves timesheets, raises invoices, records payments, and manages
who else has access.

**Employee** — the person doing the work. Submits their own timesheets each pay period, tracks
whether they've been approved or sent back for correction, and keeps their contact details current.
Sensitive fields like pay rate and employment status are visible to them but can only be changed by
an administrator, to prevent accidental or unauthorized edits.

**Client** — the company being billed. Their contacts can see the consultants placed with them,
review timesheets (and approve them directly, if that's turned on for their account), download
invoices, and check their payment history and outstanding balance.

## Getting people set up

An administrator adds each employee and client to the system with their contact and employment
details. Setting up a login for someone is a separate, optional step — a person can exist as a
record (for example, a client company's billing contact) without having their own sign-in.

When someone is given a login, they receive an email either with a link to set their own password or
with a temporary one to use on their first sign-in. Administrators and employees sign in through
their own tabs on the sign-in page; a client approver signs in using the link sent in their
account-setup email. Anyone who forgets their password can request a reset link by email.

## Placements

A placement connects one employee to one client for a specific engagement: a start date, how often
timesheets are due (weekly, biweekly, semimonthly, or monthly), the rate the client is billed per
hour, and the rate the employee is paid per hour. If a pay rate is accidentally set higher than the
bill rate, the system flags it before the record is saved, so a loss-making placement is never
created by mistake. The system also prevents the same employee from being placed at the same client
on the same start date twice.

## Timesheets

Each timesheet covers one placement's billing period. An employee records their hours day by day —
marking each day as worked, paid leave, or unpaid leave — and attaches a copy of the client-approved
timesheet before submitting. A submitted timesheet is reviewed by an administrator (or by the client
directly, if that company has online approval turned on), who either approves it or sends it back
with a note explaining what needs to change. A sent-back timesheet can be corrected and resubmitted,
and everyone involved is notified of the difference between a first-time submission and a
resubmission, so nothing gets missed.

Weekend days are treated as non-working by default, and totals for the period update immediately as
hours are entered, so there's never a need to save the form just to see where things stand.

## Invoicing

Approved timesheets are gathered into an invoice for the relevant client, with line items calculated
from the agreed rates. Once sent, an invoice can be put on hold (pausing reminder emails while a
dispute is worked out), have its due date adjusted, or be voided if it was raised in error. If a
client disputes a specific timesheet after it's already been invoiced, that timesheet can be pulled
back off the invoice for correction.

## Payments

Administrators record payments against an invoice as they come in — the amount, the date, and the
method used. If a payment doesn't exactly match what's owed, the difference is explained with either
a deduction (for example, a fee that settles part of the balance without being cash received) or an
additional amount (for example, a reimbursement), each with its own reason on file. If a payment
needs to be corrected after the fact, the original record is never simply edited or deleted — it's
marked as reversed and kept visible, with the replacement payment linked to it, so there's always a
clear trail of what changed and why. Reversing or correcting a payment requires a one-time
verification code sent by email, as an extra safeguard against mistakes.

## Reporting

Administrators can see outstanding balances broken down by how overdue they are, by client and by
employee, along with a full history of every transaction — including anything that was later
reversed or corrected. This data can be exported for use outside the system.

## Notifications

People are kept informed by both an in-app notification and an email whenever something needs their
attention: a timesheet submitted, rejected, or resubmitted; a timesheet approved; a profile changed
by an administrator; an invoice sent; or a payment reminder. Every email the system sends can also be
reviewed afterward by an administrator, so there's never any doubt about what was communicated.

## Subscription

New companies start with a free trial period before billing begins, charged per active employee each
month. If a payment doesn't go through, there's a grace period to update payment details before
access is paused; administrators are kept informed throughout.

## Security and data handling

Every company's data is kept completely separate from every other company using the system. Only the
last four digits of sensitive numbers — Social Security numbers and bank account numbers — are ever
stored. Timesheet attachments are limited to 3 MB and must be a PDF, PNG, or JPG. Actions with
financial consequences, like correcting a payment, always require a stated reason and a one-time
verification code, and never happen silently.

## What's not included in this version

- Payroll processing, tax withholding, or integration with a payroll provider.
- Clock-in/clock-out time tracking (hours are entered per day, not punched in real time).
- A dedicated mobile app (the system works in a web browser on any device).
- Support for billing in more than one currency per company.

---

*This overview reflects PayFlow as it stands today and will be updated as new capabilities are
added.*
