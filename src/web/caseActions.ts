"use server";
/** Controllers for saved cases, the complaint draft and deleting the account (FR-41 to FR-46, FR-79). */
import { redirect } from "next/navigation";
import { getDb } from "@/data/db";
import type { Draft } from "@/domain/complaint";
import { AccessRefused } from "@/services/access";
import { deleteAccount } from "@/services/accountService";
import { deleteCase, draftForCase, draftForCheck, saveCase, SIGN_IN_TO_SAVE } from "@/services/caseService";
import { OFFER_FORM_FIELDS, readOfferForm, type OfferFormInput } from "@/services/offerForm";
import { hashOwnerKey } from "@/services/uploadService";
import { clearSessionCookie, currentActor } from "./session";
import { currentUploadOwner } from "./uploadOwner";

const text = (form: FormData, name: string) => { const v = form.get(name); return typeof v === "string" ? v : ""; };

/** The offer that was checked, sent again by the result's own hidden boxes. */
function offerOf(form: FormData) {
  const values: OfferFormInput = {};
  for (const f of OFFER_FORM_FIELDS) values[f] = text(form, f);
  return { read: readOfferForm(values), uploadIds: form.getAll("uploadId").filter((v): v is string => typeof v === "string").slice(0, 3) };
}
const CHECK_AGAIN = "The details of the offer could not be read again. Press \"Check this offer\" again, then try once more.";

// FR-44 ------------------------------------------------------------------------------------------------

export type SaveState = { done: boolean; ok: boolean; caseId: string | null; already: boolean; pictures: number; message: string | null };

export async function saveCaseAction(_prev: SaveState, form: FormData): Promise<SaveState> {
  const fail = (message: string): SaveState => ({ done: true, ok: false, caseId: null, already: false, pictures: 0, message });
  const { read, uploadIds } = offerOf(form);
  if (!read.ok) return fail(CHECK_AGAIN);
  const { owner } = await currentUploadOwner();
  const { account, actor } = await currentActor(); // who is signed in is read again on the server (FR-10)
  if (!account) return fail(SIGN_IN_TO_SAVE);
  const res = await saveCase(await getDb(), actor, account, read.offer, owner, uploadIds, new Date());
  if (!res.ok) return fail(res.message);
  return { done: true, ok: true, caseId: res.caseId, already: res.already, pictures: res.pictures, message: res.already ? "This offer was already saved as a case today. It was not saved a second time." : "Saved as a case." };
}

// FR-41, FR-42 -----------------------------------------------------------------------------------------

export type DraftState = { done: boolean; draft: Draft | null; message: string | null };

export async function draftAction(_prev: DraftState, form: FormData): Promise<DraftState> {
  const { read, uploadIds } = offerOf(form);
  if (!read.ok) return { done: true, draft: null, message: CHECK_AGAIN };
  const { owner, actor } = await currentUploadOwner();
  return { done: true, draft: await draftForCheck(await getDb(), actor, read.offer, owner, uploadIds, new Date()), message: null };
}

export async function caseDraftAction(_prev: DraftState, form: FormData): Promise<DraftState> {
  const { account, actor } = await currentActor();
  const draft = await draftForCase(await getDb(), actor, account, text(form, "caseId"), new Date());
  return draft ? { done: true, draft, message: null } : { done: true, draft: null, message: "This case was not found among your cases." };
}

// FR-46 ------------------------------------------------------------------------------------------------

export async function deleteCaseAction(form: FormData): Promise<void> {
  const { account, actor } = await currentActor();
  if (!account) redirect("/sign-in?need=1");
  let ok = false;
  try { ok = await deleteCase(await getDb(), actor, account, text(form, "caseId")); } catch (e) { if (!(e instanceof AccessRefused)) throw e; }
  redirect(ok ? "/cases?deleted=1" : "/cases?not-found=1");
}

// FR-79 ------------------------------------------------------------------------------------------------

export type DeleteAccountState = { message: string | null };

export async function deleteAccountAction(_prev: DeleteAccountState, form: FormData): Promise<DeleteAccountState> {
  const { account, actor } = await currentActor();
  if (!account) redirect("/sign-in?need=1");
  const { owner } = await currentUploadOwner();
  const res = await deleteAccount(await getDb(), actor, account, text(form, "password"), owner.key ? hashOwnerKey(owner.key) : null);
  if (!res.ok) return { message: res.message };
  await clearSessionCookie();
  redirect("/sign-in?account-deleted=1");
}
