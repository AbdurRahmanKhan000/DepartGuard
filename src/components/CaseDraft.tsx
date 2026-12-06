"use client";
import { useActionState } from "react";
import { caseDraftAction, type DraftState } from "@/web/caseActions";
import { DraftBox } from "./DraftBox";

/** The complaint draft of a saved case (FR-41 to FR-43), made from the stored result when asked for. */
export function CaseDraft({ caseId }: { caseId: string }) {
  const [state, action, pending] = useActionState(caseDraftAction, { done: false, draft: null, message: null } as DraftState);
  return (
    <div data-testid="draft-part">
      <form action={action}>
        <input type="hidden" name="caseId" value={caseId} />
        <button type="submit" className="btn btn-plain" disabled={pending} data-testid="get-draft">{pending ? "Making the draft…" : state.done ? "Make the draft again" : "Make a complaint draft"}</button>
      </form>
      {state.message && <p role="alert" className="error" data-testid="draft-error">{state.message}</p>}
      {state.draft && <div className="mt-3"><DraftBox key={state.draft.text ?? state.draft.explanation ?? ""} draft={state.draft} /></div>}
    </div>
  );
}
