import { getDb } from "@/data/db";
import { listDistricts } from "@/services/accountService";
import { OfferChecker } from "@/components/OfferChecker";
import { uploadSettings } from "@/services/uploadService";
import { currentAccount } from "@/web/session";

export const dynamic = "force-dynamic";

export default async function HomePage({ searchParams }: { searchParams: Promise<{ welcome?: string }> }) {
  const db = await getDb();
  const [districts, account, params, limits] = await Promise.all([listDistricts(db), currentAccount(), searchParams, uploadSettings(db)]);
  return (
    <div>
      {params.welcome && account && (
        <p role="status" className="mb-4 rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-3 text-emerald-900">Your account has been created and you are signed in as {account.signInName}.</p>
      )}
      <h1 className="text-2xl font-bold sm:text-3xl">Check an overseas job offer</h1>
      <p className="mt-2 max-w-3xl text-slate-700">
        Enter what you know about the offer. DepartGuard checks the agent against the Bureau of Emigration&apos;s list of licensed overseas employment promoters, the permission number against its list of approved foreign jobs, the money against the legal fees, and the words of the offer against a stored list of warning phrases, and tells you what it finds and why. You can type the details, or upload a picture of the offer and check what was read from it. You do not need an account.
      </p>
      <OfferChecker districts={districts.map((d) => ({ name: d.name, province: d.province }))} defaultDistrict={account?.districtName ?? ""} maxUploadBytes={limits["upload.max_bytes"]} maxSidePx={limits["upload.max_side_px"]} signedIn={!!account} />
    </div>
  );
}
