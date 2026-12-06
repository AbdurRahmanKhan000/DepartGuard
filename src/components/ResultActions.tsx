"use client";
import Link from "next/link";
import { useActionState, useEffect } from "react";
import { OFFER_FORM_FIELDS, type OfferFormInput } from "@/services/offerForm";
import type { AttachedUpload } from "@/services/uploadService";
import { draftAction, saveCaseAction, type DraftState, type SaveState } from "@/web/caseActions";
import { DraftBox } from "./DraftBox";

export const KEPT_OFFER = "dg_kept_offer";
const NO_SAVE: SaveState = { done: false, ok: false, caseId: null, already: false, pictures: 0, message: null };
const NO_DRAFT: DraftState = { done: false, draft: null, message: null };

/** The offer that was checked, as hidden boxes, so that the server can work from the very same details. */
function OfferBoxes({ values, uploads }: { values: OfferFormInput; uploads: AttachedUpload[] }) {
  return (
    <>
      {OFFER_FORM_FIELDS.map((f) => <input key={f} type="hidden" name={f} value={values[f] ?? ""} />)}
      {uploads.map((u) => <input key={u.publicId} type="hidden" name="uploadId" value={u.publicId} />)}
    </>
  );
}

/**
 * What can be done with a result (FR-40 to FR-44): save it as a case, get the evidence pack, get the
 * complaint draft. Each is made only when asked for; none of it is part of the check.
 */
export function ResultActions({ values, uploads, signedIn, onSaved }: { values: OfferFormInput; uploads: AttachedUpload[]; signedIn: boolean; /** called once a case was saved: its pictures are no longer among the unsaved ones */ onSaved?: () => void }) {
  const [saved, save, saving] = useActionState(saveCaseAction, NO_SAVE);
  const savedOk = saved.done && saved.ok;
  useEffect(() => { if (savedOk) onSaved?.(); /* once, when the answer comes */ // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedOk]);
  const [drafted, draft, drafting] = useActionState(draftAction, NO_DRAFT);

  /** FR-44: the offer is kept in this browser while the person signs in, so that it does not have to be typed again. */
  function keepOffer() {
    try { window.sessionStorage.setItem(KEPT_OFFER, JSON.stringify({ values, uploads })); } catch { /* the sign-in page says what to do when it could not be kept */ }
  }

  return (
    <section className="card mt-4 space-y-5" aria-labelledby="actions-heading" data-testid="result-actions">
      <h3 id="actions-heading" className="text-lg font-bold">Keep and use this result</h3>

      <div data-testid="save-part">
        <h4 className="font-bold">Save as a case</h4>
        {signedIn ? (
          <form action={save} className="mt-1 space-y-2">
            <OfferBoxes values={values} uploads={uploads} />
            <p className="hint">The offer, this result and {uploads.length > 0 ? `your ${uploads.length === 1 ? "picture" : `${uploads.length} pictures`}` : "its dates"} are kept under your account until you delete the case. Only you can see it.</p>
            {!(saved.done && saved.ok) && <button type="submit" className="btn" disabled={saving} data-testid="save-case">{saving ? "Saving…" : "Save this as a case"}</button>}
            {saved.done && (
              <p role={saved.ok ? "status" : "alert"} className={saved.ok ? "rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 font-semibold" : "error"} data-testid="save-message" data-already={saved.already ? "yes" : "no"}>
                {saved.message}{" "}
                {saved.ok && uploads.length > 0 && <span data-testid="save-pictures" data-kept={saved.pictures}>{saved.pictures === uploads.length ? (uploads.length === 1 ? "Your picture is kept with it." : `Your ${uploads.length} pictures are kept with it.`) : `${saved.pictures} of your ${uploads.length} pictures ${saved.pictures === 1 ? "was" : "were"} added to the case now. A case holds 3 pictures at most; a picture that was removed or is already in a case is not added.`}{" "}</span>}
                {saved.ok && saved.caseId && <Link className="underline" href={`/cases/${saved.caseId}`} data-testid="open-saved-case">Open the case</Link>}
                {saved.ok && <>{" "}<Link className="underline" href="/cases">My cases</Link></>}
              </p>
            )}
          </form>
        ) : (
          <div className="mt-1 space-y-2">
            <p className="hint">A case keeps the offer, this result and your pictures under an account, so that you can come back to them. Without an account nothing is kept.</p>
            <Link href="/sign-in?save=1" className="btn" onClick={keepOffer} data-testid="sign-in-to-save">Sign in to save this as a case</Link>
            <p className="hint">The details you entered stay in this browser while you sign in. After signing in, press &quot;Check this offer&quot; again, then &quot;Save this as a case&quot;.</p>
          </div>
        )}
      </div>

      <div className="border-t border-slate-200 pt-4" data-testid="pack-part">
        <h4 className="font-bold">Evidence pack</h4>
        <p className="hint">One PDF with the offer as you entered it, {uploads.length > 0 ? "your pictures, " : ""}the official records used, the result with its reasons, and the dates. It is a record of this check, not an official document.</p>
        <form action="/api/evidence-pack" method="post" className="mt-2">
          <OfferBoxes values={values} uploads={uploads} />
          <button type="submit" className="btn btn-plain" data-testid="get-pack">Download the evidence pack (PDF)</button>
        </form>
      </div>

      <div className="border-t border-slate-200 pt-4" data-testid="draft-part">
        <h4 className="font-bold">Complaint draft</h4>
        <p className="hint">A draft letter made from this result, for you to correct and send yourself. Which office it is addressed to depends on what the check found. DepartGuard sends nothing to anyone.</p>
        <form action={draft} className="mt-2">
          <OfferBoxes values={values} uploads={uploads} />
          <button type="submit" className="btn btn-plain" disabled={drafting} data-testid="get-draft">{drafting ? "Making the draft…" : drafted.done ? "Make the draft again" : "Make a complaint draft"}</button>
        </form>
        {drafted.message && <p role="alert" className="error" data-testid="draft-error">{drafted.message}</p>}
        {drafted.draft && <div className="mt-3"><DraftBox key={drafted.draft.text ?? drafted.draft.explanation ?? ""} draft={drafted.draft} /></div>}
      </div>
    </section>
  );
}
