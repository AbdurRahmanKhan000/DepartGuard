import type { Metadata } from "next";
import { ImportUploader } from "@/components/ImportUploader";
import { todayInPakistan } from "@/domain/dates";
import { gate } from "@/web/adminGate";

export const metadata: Metadata = { title: "Upload Bureau pages" };
export const dynamic = "force-dynamic";

export default async function ImportPage() {
  const g = await gate("import.upload");
  if ("refused" in g) return g.refused;
  return (
    <div>
      <h1 className="text-2xl font-bold">Upload saved pages of the Bureau&apos;s lists</h1>
      <ol className="mt-3 max-w-3xl list-decimal space-y-1 pl-5 text-slate-700">
        <li>Open the Bureau&apos;s list of overseas employment promoters, or its list of foreign jobs, in your own browser and save each page with Ctrl+S as &quot;Webpage, HTML only&quot;.</li>
        <li>Choose all the saved files below. You can choose many at once, and pages of both lists together: each file is recognised by its table.</li>
        <li>Enter the date on which you saved the pages. Every check will show this date.</li>
      </ol>
      <ImportUploader today={todayInPakistan()} />
    </div>
  );
}
