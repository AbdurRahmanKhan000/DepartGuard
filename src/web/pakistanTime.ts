/** A moment as a date and clock time in Pakistan, for screens: "6 December 2026, 5:03 pm". Pakistan keeps one time all year, five hours ahead of UTC. */
import { formatDate } from "@/domain/dates";

export function pakistanTime(iso: string): string {
  const p = new Date(new Date(iso).getTime() + 5 * 3600_000);
  const h = p.getUTCHours(), m = String(p.getUTCMinutes()).padStart(2, "0");
  return `${formatDate(p.toISOString().slice(0, 10))}, ${h % 12 === 0 ? 12 : h % 12}:${m} ${h < 12 ? "am" : "pm"}`;
}
