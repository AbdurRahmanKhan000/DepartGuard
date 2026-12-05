/** Server-side gate for the admin screens (FR-10). The role is read from the database on every request. */
import { redirect } from "next/navigation";
import { can, FUNCTION_LABELS, type SystemFunction } from "@/services/access";
import type { Account } from "@/services/accountService";
import { currentActor } from "./session";

export async function gate(fn: SystemFunction): Promise<{ account: Account } | { refused: React.ReactNode }> {
  const { account, actor } = await currentActor();
  if (!account) redirect("/sign-in?need=1");
  if (!can(actor, fn)) {
    return {
      refused: (
        <div className="card max-w-xl" data-testid="refused">
          <h1 className="text-2xl font-bold">This page is for admins only</h1>
          <p className="mt-2">Your account does not have the role needed to {FUNCTION_LABELS[fn].toLowerCase()}. Nothing was changed.</p>
        </div>
      ),
    };
  }
  return { account };
}
