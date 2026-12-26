import { useEffect, useState } from "react";
/**
 * Highlights the first result whenever the results change, so Enter always picks something.
 * Results arrive a moment after typing; cmdk drops its highlight when the old rows leave.
 */
export function useFirst(ids: string[]) {
  const [value, onValueChange] = useState(""), key = ids.join();
  useEffect(() => onValueChange(ids[0] ?? ""), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return { value, onValueChange };
}
