"use client";
import { useRef, useState } from "react";
import type { Draft } from "@/domain/complaint";

/**
 * FR-41 to FR-43: the complaint draft, which the person can correct, copy and download, or the plain
 * reason why there is none. Nothing is sent to anyone from here.
 */
export function DraftBox({ draft }: { draft: Draft }) {
  const [text, setText] = useState(draft.text ?? "");
  const [note, setNote] = useState<string | null>(null);
  const area = useRef<HTMLTextAreaElement>(null);

  if (draft.text === null) {
    return (
      <div className="rounded-lg border border-slate-300 bg-slate-50 px-4 py-3" data-testid="no-draft" role="status">
        <h4 className="font-bold">{draft.title}</h4>
        <p className="mt-1 whitespace-pre-line">{draft.explanation}</p>
      </div>
    );
  }

  async function copy() {
    try {
      if (!navigator.clipboard?.writeText) throw new Error("no clipboard");
      await navigator.clipboard.writeText(text);
      setNote("Copied. Paste it into your letter, e-mail or the complaint form.");
    } catch {
      // Without the browser's copy function: the whole text is selected, so the person can copy it by hand.
      area.current?.focus();
      area.current?.select();
      let done = false;
      try { done = document.execCommand("copy"); } catch { done = false; }
      setNote(done ? "Copied. Paste it into your letter, e-mail or the complaint form." : "The whole draft is now selected. Press Ctrl+C to copy it (on a phone: hold the text and choose Copy).");
    }
  }

  function download() {
    // UTF-8 with its mark at the start, so that every program opens the letters as they are.
    const blob = new Blob(["\uFEFF", text.replace(/\r?\n/g, "\r\n")], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = draft.fileName ?? "departguard-complaint-draft.txt";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    setNote(`Downloaded as ${a.download}.`);
  }

  return (
    <div className="space-y-3" data-testid="draft" data-route={draft.route}>
      <h4 className="font-bold" data-testid="draft-title">{draft.title}</h4>
      {draft.note && <p className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-[0.9375rem]" data-testid="draft-note">{draft.note}</p>}
      <p className="hint" id="draft-hint">This is a draft only. Read it, correct it and fill in the blanks marked [LIKE THIS]. You can change the words in the box. DepartGuard sends it to nobody: you send or hand it in yourself.</p>
      <label className="label" htmlFor="draft-text">The draft</label>
      <textarea ref={area} id="draft-text" className="field font-mono text-sm" rows={18} value={text} onChange={(e) => { setText(e.target.value); setNote(null); }} aria-describedby="draft-hint" data-testid="draft-text" spellCheck={false} dir="ltr" />
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        <button type="button" className="btn btn-plain" onClick={copy} data-testid="draft-copy">Copy the draft</button>
        <button type="button" className="btn btn-plain" onClick={download} data-testid="draft-download">Download as a text file (.txt)</button>
      </div>
      <p role="status" aria-live="polite" className="min-h-6 font-semibold" data-testid="draft-status">{note}</p>
    </div>
  );
}
