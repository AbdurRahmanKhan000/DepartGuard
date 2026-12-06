"use client";
import { useActionState, useEffect, useRef, useState } from "react";
import { UPLOAD_KINDS, UPLOAD_KIND_LABELS, type UploadKind } from "@/domain/image";
import { PAYMENT_ROUTES } from "@/domain/types";
import { applyRead, readMessage } from "@/reader/apply";
import { OFFER_FORM_FIELDS, type OfferFormInput } from "@/services/offerForm";
import type { AttachedUpload } from "@/services/uploadService";
import { checkOfferAction, type CheckState } from "@/web/actions";
import { CheckResultView } from "./CheckResultView";
import { KEPT_OFFER, ResultActions } from "./ResultActions";

type Props = { districts: { name: string; province: string }[]; defaultDistrict: string; maxUploadBytes: number; maxSidePx: number; signedIn?: boolean };

const EMPTY: CheckState = { values: {}, errors: {}, result: null, tookMs: null, uploads: [], readFields: [] };
const MAX_PICTURES = 3;
const MANUAL = "Fill in the form yourself. What you have typed is still there.";

/** What the form holds between two answers of the server: values put in from a picture, and the pictures that go with the check. */
type Draft = { base: CheckState; values: OfferFormInput; uploads: AttachedUpload[]; readFields: string[]; round: number };
type UploadNote = { tone: "good" | "bad"; text: string; outcome: string };
/** One of the person's own stored pictures that is not part of a saved case, as the server lists it. */
type StoredPicture = { publicId: string; kind: UploadKind; filled: boolean; confirmed: boolean; sizeBytes: number; uploaded: string; removed: string };
type StoredList = { uploads: StoredPicture[]; maxStored: number; shrinkAboveBytes: number };
const STORED_NAME = "Your stored pictures";

/**
 * FR-35, FR-40: a large picture is made smaller in the browser before it is sent: longest side at most
 * `maxSide` dots and, when the file is larger than `targetBytes`, saved again as a JPEG of lower quality
 * (and, if that is not enough, with fewer dots) until it is under that size. Three such pictures then fit
 * in one evidence pack. A small picture is sent exactly as it is. A file the browser cannot open as a
 * picture is sent as it is, so that the server can say what is wrong with it.
 */
async function makeSmaller(file: File, maxSide: number, maxBytes: number, targetBytes: number): Promise<Blob> {
  try {
    const bitmap = await createImageBitmap(file);
    const side = Math.max(bitmap.width, bitmap.height);
    const limit = Math.min(maxBytes, targetBytes);
    if (side <= maxSide && file.size <= limit) { bitmap.close(); return file; }
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) { bitmap.close(); return file; }
    let best: Blob | null = null;
    const scale = Math.min(1, maxSide / side);
    // Full size at falling quality first; then fewer dots.
    const steps: [number, number][] = [[1, 0.85], [1, 0.7], [1, 0.55], [0.8, 0.6], [0.64, 0.6], [0.5, 0.55], [0.4, 0.5], [0.3, 0.5]];
    for (const [shrink, quality] of steps) {
      canvas.width = Math.max(1, Math.floor(bitmap.width * scale * shrink));
      canvas.height = Math.max(1, Math.floor(bitmap.height * scale * shrink));
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
      if (!blob) break;
      if (!best || blob.size < best.size) best = blob;
      if (blob.size <= limit) break;
    }
    bitmap.close();
    return best ?? file;
  } catch {
    return file;
  }
}

export function OfferChecker({ districts, defaultDistrict, maxUploadBytes, maxSidePx, signedIn = false }: Props) {
  const [state, action, pending] = useActionState(checkOfferAction, EMPTY);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [kind, setKind] = useState<UploadKind>("advertisement");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<UploadNote | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const noteRef = useRef<HTMLParagraphElement>(null);
  const typeTouched = useRef(false);
  const stopRef = useRef<AbortController | null>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  const storedRef = useRef<HTMLDivElement>(null);
  // The person's own stored pictures, from the server: they are there after a reload and on a later visit.
  const [stored, setStored] = useState<StoredList | null>(null);
  const [askAll, setAskAll] = useState(false);
  async function loadStored(): Promise<void> {
    try {
      const res = await fetch("/api/offer-upload", { cache: "no-store" });
      const answer = (await res.json().catch(() => null)) as null | ({ ok: boolean } & Partial<StoredList>);
      if (answer?.ok && Array.isArray(answer.uploads)) setStored({ uploads: answer.uploads, maxStored: answer.maxStored ?? 6, shrinkAboveBytes: answer.shrinkAboveBytes ?? maxUploadBytes });
    } catch { /* the list stays as it was; reading and the form still work */ }
  }
  useEffect(() => { void loadStored(); /* once, when the page opens */ // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const errorRef = useRef<HTMLParagraphElement>(null);
  const confirmErrorRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (state.result) resultRef.current?.focus();
    else if (state.errors.form) errorRef.current?.focus();
    else if (state.errors.confirm) confirmErrorRef.current?.focus();
  }, [state]);
  useEffect(() => { if (note) noteRef.current?.focus(); }, [note]);
  // FR-44: an offer kept in this browser while its owner signed in to save it is put back into the form, once.
  const [restored, setRestored] = useState(false);
  useEffect(() => {
    try {
      const kept = window.sessionStorage.getItem(KEPT_OFFER);
      if (!kept) return;
      window.sessionStorage.removeItem(KEPT_OFFER);
      const { values, uploads } = JSON.parse(kept) as { values: OfferFormInput; uploads: AttachedUpload[] };
      if (!values || typeof values !== "object") return;
      setDraft({ base: state, values, uploads: Array.isArray(uploads) ? uploads.slice(0, MAX_PICTURES) : [], readFields: [], round: 1 });
      setRestored(true);
    } catch { /* nothing kept, or it could not be read: the form stays empty */ }
    // Runs once, when the page opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The draft holds only as long as the server has not answered again.
  const cur = draft && draft.base === state ? draft : { values: state.values, uploads: state.uploads, readFields: state.readFields, round: 0 };
  const v = cur.values;
  const provinces = [...new Set(districts.map((d) => d.province))];
  const needsConfirm = cur.uploads.some((u) => u.filled && !u.confirmed);
  const readSet = new Set(needsConfirm ? cur.readFields : []);
  const cls = (name: string) => (readSet.has(name) ? "field field-read" : "field");
  const mark = (name: string) => (readSet.has(name) ? <p className="read-note" data-testid="read-mark" data-for={name}>Read from your picture. Check it.</p> : null);

  /** What is in the boxes of the form at this moment. */
  function typedNow(): OfferFormInput {
    const out: OfferFormInput = {};
    if (!formRef.current) return { ...v };
    const data = new FormData(formRef.current);
    for (const f of OFFER_FORM_FIELDS) { const x = data.get(f); out[f] = typeof x === "string" ? x : ""; }
    return out;
  }

  async function readPicture() {
    const file = fileRef.current?.files?.[0];
    if (!file) { setNote({ tone: "bad", outcome: "no_file", text: "Choose a picture first." }); return; }
    setBusy(true);
    setNote(null);
    try {
      const blob = await makeSmaller(file, maxSidePx, maxUploadBytes, stored?.shrinkAboveBytes ?? maxUploadBytes);
      if (blob.size > maxUploadBytes) {
        setNote({ tone: "bad", outcome: "too_large", text: `This file is too large (${(blob.size / 1048576).toFixed(1)} MB). The limit is ${Math.round(maxUploadBytes / 1048576)} MB. Take a screenshot of it or choose a smaller picture, or fill in the form yourself.` });
        return;
      }
      const body = new FormData();
      body.set("picture", blob, "picture");
      body.set("kind", kind);
      stopRef.current = new AbortController();
      const res = await fetch("/api/offer-upload", { method: "POST", body, signal: stopRef.current.signal });
      const answer = (await res.json().catch(() => null)) as null | { ok: boolean; message?: string; problem?: string; outcome?: string; filled?: boolean; fields?: Record<string, string>; upload?: { publicId: string; kind: UploadKind } };
      if (!answer) { setNote({ tone: "bad", outcome: "fault", text: `The picture could not be taken in. ${MANUAL}` }); return; }
      if (!answer.ok || !answer.upload) {
        setNote({ tone: "bad", outcome: answer.problem ?? "refused", text: answer.message ?? `The picture could not be taken in. ${MANUAL}` });
        // At the limit: the list of stored pictures is brought up to date and into view, so that one can be removed.
        if (answer.problem === "too_many") { await loadStored(); window.setTimeout(() => storedRef.current?.scrollIntoView({ block: "nearest" }), 50); }
        return;
      }
      // A box the person has typed in is never overwritten; the district is never taken from a picture.
      const applied = applyRead(typedNow(), answer.filled && answer.fields ? answer.fields : {}, typeTouched.current);
      const values = applied.values;
      const filledNow: string[] = applied.filled;
      const uploads = [...cur.uploads, { publicId: answer.upload.publicId, kind: answer.upload.kind, filled: !!answer.filled, confirmed: false }];
      setDraft({ base: state, values, uploads, readFields: [...new Set([...cur.readFields, ...filledNow])], round: cur.round + 1 });
      setConfirmed(false);
      if (fileRef.current) fileRef.current.value = "";
      setNote(answer.filled
        ? { tone: "good", outcome: "filled", text: readMessage(applied.filled.length, applied.kept.length) }
        : { tone: "bad", outcome: answer.outcome ?? "not_read", text: answer.message ?? `The picture could not be read. ${MANUAL}` });
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") setNote({ tone: "bad", outcome: "stopped", text: `Reading was stopped. ${MANUAL}` });
      else setNote({ tone: "bad", outcome: "network", text: `The picture could not be sent. Check your connection and try again. ${MANUAL}` });
    } finally {
      stopRef.current = null;
      setBusy(false);
      void loadStored();
    }
  }

  /** A stored picture is put with this check, without being read again. */
  function usePicture(p: StoredPicture) {
    if (cur.uploads.some((u) => u.publicId === p.publicId) || cur.uploads.length >= MAX_PICTURES) return;
    setDraft({ base: state, values: typedNow(), uploads: [...cur.uploads, { publicId: p.publicId, kind: p.kind, filled: p.filled, confirmed: p.confirmed }], readFields: cur.readFields, round: cur.round });
    if (p.filled && !p.confirmed) setConfirmed(false);
    setNote({ tone: "good", outcome: "attached", text: `The picture now goes with this check${state.result ? ". Press \"Check this offer\" again, so that it goes with the result too" : ""}. It was not read again, and what is in the form was not changed.` });
  }
  /** A picture is taken off this check. It stays stored. */
  function takeOff(publicId: string) {
    setDraft({ base: state, values: typedNow(), uploads: cur.uploads.filter((u) => u.publicId !== publicId), readFields: cur.readFields, round: cur.round });
    setNote({ tone: "good", outcome: "taken_off", text: `The picture no longer goes with this check. It is still in the list "${STORED_NAME}".` });
  }
  async function removeAll() {
    setAskAll(false);
    let removed = -1;
    try {
      const res = await fetch("/api/offer-upload", { method: "DELETE" });
      const answer = (await res.json().catch(() => null)) as null | { ok: boolean; removed?: number };
      if (answer?.ok) removed = answer.removed ?? 0;
    } catch { /* said below */ }
    await loadStored();
    if (removed < 0) { setNote({ tone: "bad", outcome: "remove_failed", text: "The pictures could not be removed. Check your connection and try again." }); return; }
    setDraft({ base: state, values: typedNow(), uploads: [], readFields: cur.readFields, round: cur.round });
    setNote({ tone: "good", outcome: "removed_all", text: `${removed === 1 ? "1 stored picture was" : `${removed} stored pictures were`} removed. What is in the form was not changed.` });
  }

  async function removePicture(publicId: string) {
    try { await fetch(`/api/offer-upload/${publicId}`, { method: "DELETE" }); } catch { /* the picture is removed by the 24-hour rule in any case */ }
    await loadStored();
    setDraft({ base: state, values: typedNow(), uploads: cur.uploads.filter((u) => u.publicId !== publicId), readFields: cur.readFields, round: cur.round });
    setNote({ tone: "good", outcome: "removed", text: "The picture was removed for good. What is in the form was not changed." });
  }

  return (
    <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <form ref={formRef} key={`form-${cur.round}`} action={action} className="card space-y-5 self-start" aria-label="Offer details" noValidate>
        {restored && !state.result && <p role="status" className="rounded-lg border border-sky-300 bg-sky-50 px-3 py-2 font-semibold" data-testid="offer-restored">The offer you entered before signing in is back in the form. Press &quot;Check this offer&quot;{signedIn ? ", then \"Save this as a case\" under the result" : ""}.</p>}
        <fieldset className="space-y-3" data-testid="upload-part">
          <legend className="text-lg font-bold">Upload a picture of the offer</legend>
          <p className="hint">You do not have to. You can also fill in the form below yourself. A picture can save typing: what is written in it is put into the form for you to check.</p>
          <p className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-[0.9375rem]" data-testid="upload-privacy" id="upload-privacy">
            <span className="font-semibold">Before you upload:</span> the picture is sent to an outside AI service to be read. Hide or cut out your CNIC number and passport number first. The picture is removed from this system within 24 hours.
          </p>
          <fieldset>
            <legend className="label">What the picture shows</legend>
            <div className="flex flex-col gap-y-2 sm:flex-row sm:flex-wrap sm:gap-x-6">
              {UPLOAD_KINDS.map((k) => (
                <label key={k} className="flex items-center gap-2"><input type="radio" name="uploadKind" value={k} checked={kind === k} onChange={() => setKind(k)} className="h-5 w-5 shrink-0" /> {UPLOAD_KIND_LABELS[k]}</label>
              ))}
            </div>
          </fieldset>
          <div>
            <label className="label" htmlFor="offerPicture">Picture (JPEG, PNG or WebP, up to {Math.round(maxUploadBytes / 1048576)} MB)</label>
            <input ref={fileRef} className="field" id="offerPicture" type="file" accept="image/jpeg,image/png,image/webp" aria-describedby="upload-privacy" disabled={busy || cur.uploads.length >= MAX_PICTURES} />
          </div>
          <button type="button" className="btn btn-plain w-full sm:w-auto" onClick={readPicture} disabled={busy || cur.uploads.length >= MAX_PICTURES} data-testid="read-picture">{busy ? "Reading the picture…" : "Read this picture"}</button>
          {busy && (
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.9375rem]" role="status" data-testid="reading-now">
              <span>Reading can take some seconds. You can go on typing in the form below.</span>
              <button type="button" className="rounded px-2 py-2 font-semibold underline" onClick={() => stopRef.current?.abort()} data-testid="stop-reading">Stop reading and fill in the form myself</button>
            </p>
          )}
          {cur.uploads.length >= MAX_PICTURES && <p className="hint" data-testid="check-full">A check, and a saved case, can carry {MAX_PICTURES} pictures at most. Take one off this check to use another.</p>}
          {note && <p ref={noteRef} tabIndex={-1} role={note.tone === "bad" ? "alert" : "status"} className={`rounded-lg border px-3 py-2 outline-none ${note.tone === "bad" ? "border-amber-400 bg-amber-50" : "border-sky-300 bg-sky-50"}`} data-testid="upload-message" data-outcome={note.outcome}>{note.text}{note.outcome === "too_many" && <>{" "}<a className="font-semibold underline" href="#stored-pictures" data-testid="go-to-stored">Go to the list</a></>}</p>}
          {cur.uploads.length > 0 && (
            <ul className="space-y-2" aria-label="Pictures that go with this check" data-testid="upload-list">
              {cur.uploads.map((u, i) => (
                <li key={u.publicId} className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 px-3 py-2" data-testid="upload-item" data-filled={u.filled ? "yes" : "no"}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={`/api/offer-upload/${u.publicId}`} alt={`Your picture ${i + 1}: ${UPLOAD_KIND_LABELS[u.kind]}`} width={56} height={56} className="h-14 w-14 shrink-0 rounded border border-slate-300 object-cover" />
                  <span className="min-w-0 flex-1 text-sm"><span className="font-semibold">{UPLOAD_KIND_LABELS[u.kind]}</span><br />{u.filled ? "Read. Its details were put into the form." : "Not read. Fill in the form yourself."}</span>
                  <button type="button" className="rounded px-2 py-2 text-sm font-semibold text-slate-800 underline" onClick={() => removePicture(u.publicId)}>Remove<span className="sr-only"> picture {i + 1}</span></button>
                  <input type="hidden" name="uploadId" value={u.publicId} />
                </li>
              ))}
            </ul>
          )}
          {stored && stored.uploads.length > 0 && (
            <div ref={storedRef} id="stored-pictures" tabIndex={-1} role="group" aria-labelledby="stored-heading" className="scroll-mt-4 rounded-lg border border-slate-300 px-3 py-3 outline-none" data-testid="stored-part" data-count={stored.uploads.length} data-max={stored.maxStored}>
              <h3 id="stored-heading" className="font-bold">{STORED_NAME} ({stored.uploads.length} of {stored.maxStored})</h3>
              <p className="hint">Pictures you uploaded {signedIn ? "with your account or from this browser" : "from this browser"} that are not saved in a case. Only you can see them. Each is removed by itself 24 hours after it was uploaded. {stored.uploads.length >= stored.maxStored ? `${stored.maxStored} is the most that can be stored at one time: remove one to upload another.` : `At most ${stored.maxStored} can be stored at one time.`}</p>
              <ul className="mt-2 space-y-2" data-testid="stored-list">
                {stored.uploads.map((p, i) => {
                  const inCheck = cur.uploads.some((u) => u.publicId === p.publicId);
                  return (
                    <li key={p.publicId} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-slate-200 px-3 py-2" data-testid="stored-item" data-in-check={inCheck ? "yes" : "no"}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={`/api/offer-upload/${p.publicId}`} alt={`Stored picture ${i + 1}: ${UPLOAD_KIND_LABELS[p.kind]}`} width={56} height={56} loading="lazy" className="h-14 w-14 shrink-0 rounded border border-slate-300 object-cover" />
                      <span className="min-w-0 flex-1 basis-40 text-sm">
                        <span className="font-semibold">{UPLOAD_KIND_LABELS[p.kind]}</span><br />
                        Uploaded {p.uploaded}.<br />Will be removed {p.removed}.
                        {inCheck && <><br /><span className="font-semibold" data-testid="stored-in-check">Goes with this check.</span></>}
                      </span>
                      <span className="flex flex-wrap gap-x-1">
                        {inCheck
                          ? <button type="button" className="min-h-11 rounded px-2 py-2 text-sm font-semibold text-slate-800 underline" onClick={() => takeOff(p.publicId)} data-testid="stored-take-off">Take off this check<span className="sr-only">: stored picture {i + 1}</span></button>
                          : <button type="button" className="min-h-11 rounded px-2 py-2 text-sm font-semibold text-slate-800 underline disabled:text-slate-500 disabled:no-underline" onClick={() => usePicture(p)} disabled={cur.uploads.length >= MAX_PICTURES} data-testid="stored-use">Use with this check<span className="sr-only">: stored picture {i + 1}</span></button>}
                        <button type="button" className="min-h-11 rounded px-2 py-2 text-sm font-semibold text-slate-800 underline" onClick={() => removePicture(p.publicId)} data-testid="stored-remove">Remove for good<span className="sr-only">: stored picture {i + 1}</span></button>
                      </span>
                    </li>
                  );
                })}
              </ul>
              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                {askAll ? (
                  <span role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-1" data-testid="stored-ask-all">
                    <span className="font-semibold">Remove all {stored.uploads.length} stored pictures for good? Pictures saved in a case are not touched.</span>
                    <button type="button" className="min-h-11 rounded px-2 py-2 font-semibold underline" onClick={removeAll} data-testid="stored-remove-all-yes">Yes, remove all</button>
                    <button type="button" className="min-h-11 rounded px-2 py-2 font-semibold underline" onClick={() => setAskAll(false)} data-testid="stored-remove-all-no">No, keep them</button>
                  </span>
                ) : (
                  <button type="button" className="min-h-11 rounded px-2 py-2 font-semibold text-slate-800 underline" onClick={() => setAskAll(true)} data-testid="stored-remove-all">Remove all stored pictures</button>
                )}
              </div>
            </div>
          )}
          <input type="hidden" name="readFields" value={cur.readFields.join(",")} />
        </fieldset>

        {needsConfirm && (
          <p className="rounded-lg border-2 border-sky-500 bg-sky-50 px-3 py-2 font-semibold" data-testid="read-banner">Read from your picture — check every box. A reader can make mistakes. Correct anything that is wrong. Boxes you typed in yourself were not changed.</p>
        )}

        <fieldset className="space-y-4 border-t border-slate-200 pt-4">
          <legend className="text-lg font-bold">The agent</legend>
          <p className="hint" id="need-one">Give the agent&apos;s name or the licence number. One of the two is needed; give both if you have them. For an offer direct from the employer, with no agent, leave this part empty and choose &quot;Direct from the employer&quot; below.</p>
          {state.errors.form && <p ref={errorRef} tabIndex={-1} role="alert" className="error" data-testid="form-error">{state.errors.form}</p>}
          <div>
            <label className="label" htmlFor="agentName">Agent or agency name</label>
            <input className={cls("agentName")} id="agentName" name="agentName" dir="auto" defaultValue={v.agentName ?? ""} maxLength={200} autoComplete="off" aria-describedby="need-one" />
              {mark("agentName")}
          </div>
          <div>
            <label className="label" htmlFor="licenceNumber">Licence number</label>
            <input className={cls("licenceNumber")} id="licenceNumber" name="licenceNumber" defaultValue={v.licenceNumber ?? ""} maxLength={40} autoComplete="off" aria-describedby="licence-hint" />
              {mark("licenceNumber")}
            <p className="hint" id="licence-hint">A number and the letters of the Protector zone, for example 3555/RWP. Ask the agent for it.</p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="phone">Agent&apos;s phone number</label>
              <input className={cls("phone")} id="phone" name="phone" defaultValue={v.phone ?? ""} maxLength={40} inputMode="tel" autoComplete="off" />
              {mark("phone")}
            </div>
            <div>
              <label className="label" htmlFor="officeCity">City of the agent&apos;s office</label>
              <input className={cls("officeCity")} id="officeCity" name="officeCity" dir="auto" defaultValue={v.officeCity ?? ""} maxLength={80} autoComplete="off" />
              {mark("officeCity")}
            </div>
          </div>
        </fieldset>

        <fieldset className="space-y-4 border-t border-slate-200 pt-4">
          <legend className="text-lg font-bold">The job and the money</legend>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="destinationCountry">Country of the job</label>
              <input className={cls("destinationCountry")} id="destinationCountry" name="destinationCountry" dir="auto" defaultValue={v.destinationCountry ?? ""} maxLength={80} autoComplete="off" />
              {mark("destinationCountry")}
            </div>
            <div>
              <label className="label" htmlFor="jobTitle">Job title</label>
              <input className={cls("jobTitle")} id="jobTitle" name="jobTitle" dir="auto" defaultValue={v.jobTitle ?? ""} maxLength={120} autoComplete="off" />
              {mark("jobTitle")}
            </div>
            <div>
              <label className="label" htmlFor="promisedSalary">Promised salary (a month, in the money of the job)</label>
              <input className={cls("promisedSalary")} id="promisedSalary" name="promisedSalary" defaultValue={v.promisedSalary ?? ""} maxLength={30} inputMode="decimal" autoComplete="off" aria-invalid={!!state.errors.promisedSalary} aria-describedby={state.errors.promisedSalary ? "salary-error" : undefined} />
              {mark("promisedSalary")}
              {state.errors.promisedSalary && <p className="error" id="salary-error" role="alert">{state.errors.promisedSalary}</p>}
            </div>
            <div>
              <label className="label" htmlFor="amountAsked">Amount you are asked to pay (rupees)</label>
              <input className={cls("amountAsked")} id="amountAsked" name="amountAsked" defaultValue={v.amountAsked ?? ""} maxLength={30} inputMode="decimal" autoComplete="off" aria-invalid={!!state.errors.amountAsked} aria-describedby={state.errors.amountAsked ? "amount-error" : undefined} />
              {mark("amountAsked")}
              {state.errors.amountAsked && <p className="error" id="amount-error" role="alert">{state.errors.amountAsked}</p>}
            </div>
          </div>
          <div>
            <label className="label" htmlFor="paymentRoute">How you are asked to pay</label>
            {/* The key makes the box start again from the value that was sent: after a form is sent, the browser puts a choice box back to the choice it had when it was first shown. */}
            <select key={`route-${v.paymentRoute ?? ""}`} className={cls("paymentRoute")} id="paymentRoute" name="paymentRoute" defaultValue={v.paymentRoute ?? ""}>
              <option value="">Not given</option>
              {PAYMENT_ROUTES.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
            </select>
            {mark("paymentRoute")}
          </div>
        </fieldset>

        <fieldset className="space-y-4 border-t border-slate-200 pt-4">
          <legend className="text-lg font-bold">More about the offer</legend>
          <p className="hint">The permission number is the number the Bureau gives when it approves the jobs an agent is hiring for. Ask the agent for it before you pay anything.</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="permissionNumber">Permission number, if the agent gave one</label>
              <input className={cls("permissionNumber")} id="permissionNumber" name="permissionNumber" defaultValue={v.permissionNumber ?? ""} maxLength={30} inputMode="numeric" autoComplete="off" />
              {mark("permissionNumber")}
            </div>
            <div>
              <label className="label" htmlFor="district">Your district</label>
              <select key={`district-${v.district ?? defaultDistrict}`} className="field" id="district" name="district" defaultValue={v.district ?? defaultDistrict}>
                <option value="">Not given</option>
                {provinces.map((p) => (
                  <optgroup key={p} label={p}>
                    {districts.filter((d) => d.province === p).map((d) => <option key={`${p}-${d.name}`} value={d.name}>{d.name}</option>)}
                  </optgroup>
                ))}
              </select>
            </div>
          </div>
          <fieldset>
            <legend className="label">Kind of offer</legend>
            <div className="flex flex-wrap gap-x-6 gap-y-2">
              <label className="flex items-center gap-2"><input key={`agent-${v.offerType ?? ""}`} type="radio" name="offerType" value="agent" defaultChecked={v.offerType !== "direct"} onChange={() => { typeTouched.current = true; }} className="h-5 w-5" /> Through an agent</label>
              <label className="flex items-center gap-2"><input key={`direct-${v.offerType ?? ""}`} type="radio" name="offerType" value="direct" defaultChecked={v.offerType === "direct"} onChange={() => { typeTouched.current = true; }} className="h-5 w-5" /> Direct from the employer</label>
            </div>
            {mark("offerType")}
          </fieldset>
          <div>
            <label className="label" htmlFor="offerText">Words of the offer or message</label>
            <textarea className={cls("offerText")} id="offerText" name="offerText" rows={4} maxLength={5000} defaultValue={v.offerText ?? ""} aria-describedby="text-hint" dir="auto" />
            {mark("offerText")}
            <p className="hint" id="text-hint">Paste or type the message or advertisement here, in English, Roman Urdu or Urdu. These words are compared with a stored list of warning phrases. Leave out personal details such as your CNIC or passport number.</p>
          </div>
        </fieldset>

        {needsConfirm && (
          <div className="rounded-lg border-2 border-sky-500 bg-sky-50 px-3 py-3" data-testid="confirm-part">
            {state.errors.confirm && <p ref={confirmErrorRef} tabIndex={-1} role="alert" className="error mb-2" data-testid="confirm-error">{state.errors.confirm}</p>}
            <label className="flex items-start gap-3 font-semibold">
              <input type="checkbox" name="confirmRead" value="yes" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} className="mt-0.5 h-6 w-6 shrink-0" id="confirmRead" aria-describedby="confirm-hint" />
              <span>I have checked every box against my picture and corrected what was wrong.</span>
            </label>
            <p className="hint" id="confirm-hint">The check uses what is in the boxes now, not the picture. It cannot be made until you tick this box.</p>
          </div>
        )}
        <button type="submit" className="btn w-full sm:w-auto" disabled={pending || busy || (needsConfirm && !confirmed)} data-testid="check-button">{pending ? "Checking…" : "Check this offer"}</button>
      </form>

      <div ref={resultRef} tabIndex={-1} aria-live="polite" className="min-w-0 outline-none">
        {state.result ? (
          <>
            <CheckResultView result={state.result} tookMs={state.tookMs} />
            {state.result.ran && state.result.verdict && <ResultActions key={JSON.stringify([state.values, state.uploads.map((u) => u.publicId), state.tookMs])} values={state.values} uploads={state.uploads} signedIn={signedIn} onSaved={() => { void loadStored(); }} />}
          </>
        ) : (
          <div className="card text-slate-700">
            <h2 className="text-lg font-bold text-ink">What you will get</h2>
            <ul className="mt-2 list-disc space-y-1 pl-5">
              <li>Whether a licence with that number is on the Bureau&apos;s list, with its status and expiry date.</li>
              <li>Whether the name, phone number and office city you were given agree with the official record.</li>
              <li>The closest licensed names when there is no licence number, and a flag when a name looks like a copy of a licensed one.</li>
              <li>Whether the permission number is on the Bureau&apos;s list of approved foreign jobs, who holds it, and whether the country, job and salary you were promised agree with it.</li>
              <li>Whether the words of the offer hold phrases from a stored list of warning phrases, such as a promise of a visa or a push to pay today.</li>
              <li>The legal fees, how much more than them you are being asked for, and whether the way of paying is a risky one.</li>
              <li>One result, Danger, Caution or No red flags found, with every reason, the checks that could not be made, questions to ask and documents to demand.</li>
              <li>The dates on which the Bureau&apos;s lists were collected.</li>
            </ul>
            <p className="mt-3">The result says only what these checks found in the stored official records. It is not a promise about the offer.</p>
          </div>
        )}
      </div>
    </div>
  );
}
