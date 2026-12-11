"use client";

import Link from "next/link";
import { useActionState } from "react";
import { Alert, DescList, FormSection, LinkButton, SelectField, TextField, Card } from "@/components/ui";
import { SubmitButton } from "@/components/ui/client";
import { CATEGORIES, ETHNICITIES, GENDERS, MARITAL, US_STATES, VETERAN, employmentTypeLabel, workAuthLabel } from "@/lib/options";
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

        <FormSection title="Employment" description="Set by your admin — request a correction if anything here is wrong.">
          <div className="sm:col-span-2">
            <DescList
              items={[
                { label: "Job title", value: jobTitles.find((o) => o.value === d("jobTitleId"))?.label },
                { label: "Department", value: departments.find((o) => o.value === d("departmentId"))?.label },
                { label: "Employment type", value: employmentTypeLabel(d("employmentType")) },
                { label: "Reporting manager", value: managers.find((o) => o.value === d("reportingManagerId"))?.label },
                { label: "Date of joining", value: d("dateOfJoining") },
                { label: "Work authorization", value: workAuthLabel(d("workAuthorization")) },
                { label: "Category", value: CATEGORIES.find((o) => o.value === d("category"))?.label },
                { label: "Classification", value: d("classification") === "BILLABLE" ? "Billable" : "Non-billable" },
                { label: "Profile type", value: d("profileType") === "BACK_OFFICE" ? "Back-office staff" : "Worker" },
                { label: "Payroll ID", value: d("payrollId") },
                { label: "Worker ID", value: d("workerId") },
              ]}
            />
            <p className="mt-4 text-sm text-slate-500">
              Need one of these changed? <Link href="/my/profile" className="font-medium text-brand-600 hover:underline">Request a correction</Link> from your admin.
            </p>
          </div>
        </FormSection>

        <div className="sticky bottom-0 z-10 flex justify-end gap-2 rounded-b-xl border-t border-slate-200 bg-white/90 px-6 py-4 backdrop-blur">
          <LinkButton href="/my/profile" variant="secondary">Cancel</LinkButton>
          <SubmitButton pendingText="Saving…">Save changes</SubmitButton>
        </div>
      </Card>
    </form>
  );
}
