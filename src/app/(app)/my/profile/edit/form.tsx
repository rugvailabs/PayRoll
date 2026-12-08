"use client";

import { useActionState } from "react";
import { Alert, Field, FormSection, LinkButton, SelectField, TextField, Card } from "@/components/ui";
import { SubmitButton } from "@/components/ui/client";
import { CATEGORIES, ETHNICITIES, GENDERS, MARITAL, EMPLOYMENT_TYPES, US_STATES, VETERAN, WORK_AUTH } from "@/lib/options";
import { updateMyProfileAction, type ProfileFormState } from "../actions";

type Opt = { value: string; label: string };

export function MyProfileEditForm({
  defaults,
  jobTitles,
  departments,
  managers,
}: {
  defaults: Record<string, string>;
  jobTitles: Opt[];
  departments: Opt[];
  managers: Opt[];
}) {
  const [state, action] = useActionState<ProfileFormState, FormData>(updateMyProfileAction, undefined);
  const fe = state?.fieldErrors ?? {};
  const d = (k: string) => state?.values?.[k] ?? defaults[k] ?? "";

  return (
    <form action={action} noValidate>
      {state?.error && (
        <div className="mb-4">
          <Alert tone="error">{state.error}</Alert>
        </div>
      )}
      {state?.ok && (
        <div className="mb-4">
          <Alert tone="success">{state.ok}</Alert>
        </div>
      )}
      <Card>
        <FormSection title="Personal details" description="Basic identity information.">
          <TextField label="First name" name="firstName" required defaultValue={d("firstName")} error={fe.firstName} />
          <TextField label="Middle name" name="middleName" defaultValue={d("middleName")} />
          <TextField label="Last name" name="lastName" required defaultValue={d("lastName")} error={fe.lastName} />
          <TextField label="Short name" name="shortName" defaultValue={d("shortName")} hint="Preferred / display name" />
          <TextField label="Date of birth" name="dateOfBirth" type="date" defaultValue={d("dateOfBirth")} />
          <SelectField label="Gender" name="gender" options={GENDERS} defaultValue={d("gender")} />
          <TextField
            label="SSN (last 4 digits)"
            name="ssnLast4"
            inputMode="numeric"
            maxLength={4}
            defaultValue={d("ssnLast4")}
            error={fe.ssnLast4}
            hint="Only the last 4 digits are stored."
          />
          <SelectField label="Ethnicity" name="ethnicity" options={ETHNICITIES} defaultValue={d("ethnicity")} />
          <SelectField label="Marital status" name="maritalStatus" options={MARITAL} defaultValue={d("maritalStatus")} />
          <SelectField label="Veteran status" name="veteranStatus" options={VETERAN} defaultValue={d("veteranStatus")} />
        </FormSection>

        <FormSection title="Contact" description="Where we reach you and send notifications.">
          <TextField label="Email address" name="email" type="email" required defaultValue={d("email")} error={fe.email} />
          <TextField label="Alternate email" name="alternateEmail" type="email" defaultValue={d("alternateEmail")} error={fe.alternateEmail} />
          <TextField label="Contact number" name="phone" type="tel" defaultValue={d("phone")} />
          <TextField label="Street address" name="addressLine" defaultValue={d("addressLine")} className="sm:col-span-2" />
          <TextField label="City" name="city" defaultValue={d("city")} />
          <SelectField label="State" name="state" options={US_STATES} defaultValue={d("state")} />
          <TextField label="ZIP" name="zip" defaultValue={d("zip")} />
        </FormSection>

        <FormSection title="Employment" description="Job, reporting and classification.">
          <SelectField label="Job title" name="jobTitleId" options={jobTitles} defaultValue={d("jobTitleId")} />
          <SelectField label="Department" name="departmentId" options={departments} defaultValue={d("departmentId")} />
          <SelectField label="Employment type" name="employmentType" options={EMPLOYMENT_TYPES} placeholder={false} defaultValue={d("employmentType")} />
          <SelectField label="Reporting manager" name="reportingManagerId" options={managers} defaultValue={d("reportingManagerId")} error={fe.reportingManagerId} />
          <TextField label="Date of joining" name="dateOfJoining" type="date" defaultValue={d("dateOfJoining")} />
          <SelectField label="Work authorization" name="workAuthorization" options={WORK_AUTH} defaultValue={d("workAuthorization")} />
          <SelectField label="Category" name="category" options={CATEGORIES} defaultValue={d("category")} />
          <Field label="Classification">
            <div className="flex h-9 items-center gap-4 text-sm">
              {[["BILLABLE", "Billable"], ["NON_BILLABLE", "Non-billable"]].map(([v, l]) => (
                <label key={v} className="flex items-center gap-1.5">
                  <input type="radio" name="classification" value={v} defaultChecked={d("classification") === v} className="accent-brand-600" />
                  {l}
                </label>
              ))}
            </div>
          </Field>
          <Field label="Profile type">
            <div className="flex h-9 items-center gap-4 text-sm">
              {[["WORKER", "Worker"], ["BACK_OFFICE", "Back-office staff"]].map(([v, l]) => (
                <label key={v} className="flex items-center gap-1.5">
                  <input type="radio" name="profileType" value={v} defaultChecked={d("profileType") === v} className="accent-brand-600" />
                  {l}
                </label>
              ))}
            </div>
          </Field>
          <TextField label="Payroll ID" name="payrollId" defaultValue={d("payrollId")} />
          <TextField label="Worker ID" name="workerId" defaultValue={d("workerId")} />
        </FormSection>

        <div className="sticky bottom-0 z-10 flex justify-end gap-2 rounded-b-xl border-t border-slate-200 bg-white/90 px-6 py-4 backdrop-blur">
          <LinkButton href="/my/profile" variant="secondary">Cancel</LinkButton>
          <SubmitButton pendingText="Saving…">Save changes</SubmitButton>
        </div>
      </Card>
    </form>
  );
}
