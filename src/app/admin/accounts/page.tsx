import type { Metadata } from "next";
import { RoleManager } from "@/components/RoleManager";
import { gate } from "@/web/adminGate";

export const metadata: Metadata = { title: "Roles" };
export const dynamic = "force-dynamic";

export default async function AccountsPage() {
  const g = await gate("roles.change");
  if ("refused" in g) return g.refused;
  return (
    <div>
      <h1 className="text-2xl font-bold">Give or take away a role</h1>
      <p className="mt-2 max-w-2xl text-slate-700">Every new account has the worker / family role. Here an admin can give an account the moderator, analyst or admin role, or take it away again. You see only the account&apos;s sign-in name, role and status.</p>
      <RoleManager />
    </div>
  );
}
