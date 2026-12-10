"use client";

/** Quick-select a full calendar year for the from/to month-range fields in the same form, then submits. */
export function YearSelect({ years, selected }: { years: number[]; selected: string }) {
  return (
    <select
      defaultValue={selected}
      aria-label="Year"
      className="control max-w-32"
      onChange={(e) => {
        const form = e.currentTarget.closest("form");
        if (!form) return;
        const year = e.currentTarget.value;
        const fromInput = form.querySelector<HTMLInputElement>('input[name="from"]');
        const toInput = form.querySelector<HTMLInputElement>('input[name="to"]');
        if (fromInput) fromInput.value = year ? `${year}-01` : "";
        if (toInput) toInput.value = year ? `${year}-12` : "";
        form.requestSubmit();
      }}
    >
      <option value="">Any year</option>
      {years.map((y) => (
        <option key={y} value={y}>{y}</option>
      ))}
    </select>
  );
}
