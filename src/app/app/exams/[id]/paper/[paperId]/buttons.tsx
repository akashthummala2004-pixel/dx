"use client";

import { useFormStatus } from "react-dom";

/** Save (keeps editing) and Submit (locks the sheet) share one form via the `intent` field. */
export function MarksButtons({ teacher }: { teacher: boolean }) {
  const { pending } = useFormStatus();
  return (
    <div className="mt-4 flex flex-wrap items-center gap-2">
      <button name="intent" value="save" disabled={pending} className="btn-secondary">{pending ? "Saving…" : "Save draft"}</button>
      <button name="intent" value="submit" disabled={pending} className="btn-primary"
        onClick={(e) => { if (teacher && !window.confirm("Submit and lock these marks? You won't be able to change them without the principal.")) e.preventDefault(); }}>
        {teacher ? "Submit marks" : "Save & mark submitted"}
      </button>
    </div>
  );
}
