"use client";

import { useState } from "react";
import { buttonClass } from "@/components/ui";
import { formatMoney } from "@/lib/format";

/** Lets the client pay the full balance, or edit the amount to pay something else (short or over). */
export function PayForm({ token, balance }: { token: string; balance: number }) {
  const [amount, setAmount] = useState((balance / 100).toFixed(2));
  const cents = Math.round((parseFloat(amount) || 0) * 100);

  return (
    <form action={`/api/pay/${token}/checkout`} method="post" className="space-y-3">
      <label className="block text-sm font-medium text-slate-700" htmlFor="pay-amount">
        Amount to pay
      </label>
      <div className="relative">
        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400">$</span>
        <input
          id="pay-amount"
          name="amount"
          type="number"
          inputMode="decimal"
          step="0.01"
          min="0.01"
          required
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          className="control w-full pl-7"
        />
      </div>
      <p className="text-xs text-slate-500">Balance due is {formatMoney(balance)}. You can pay less or more than this if needed.</p>
      <button type="submit" disabled={!(cents > 0)} className={`${buttonClass("primary", "lg")} w-full`}>
        Pay {cents > 0 ? formatMoney(cents) : ""} now by card
      </button>
    </form>
  );
}
