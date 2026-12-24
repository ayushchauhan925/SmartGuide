import { useState } from "react";
import { Mic } from "lucide-react";
import { FileUpload } from "@/components/ui/FileUpload";
import { ConfirmModal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import {
  AUDIO_ACCEPT, AUDIO_HINT, type AudioRecord,
  uploadArtefactAudio, deleteArtefactAudio, formatDuration,
} from "@/lib/audio";

/** Uploads/replaces/removes the voice guide right away, independent of "Save changes". */
export function AudioGuideField({ artefactId, audio, onChange }: {
  artefactId: string | number;
  audio: AudioRecord | null;
  onChange: (a: AudioRecord | null) => void;
}) {
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const refresh = async () => {
    const data = await fetch(`/api/v1/artefacts/${artefactId}`).then((r) => r.json());
    onChange(data.artefact?.audio ?? null);
  };

  const upload = async (files: File[]) => {
    if (!files[0]) return;
    setBusy(true);
    try {
      const err = await uploadArtefactAudio(artefactId, files[0]);
      if (err) toast(err, "error");
      else { toast(audio ? "Voice guide replaced" : "Voice guide added"); await refresh(); }
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    if (await deleteArtefactAudio(artefactId)) { toast("Voice guide removed"); onChange(null); }
    else toast("Could not remove audio", "error");
    setBusy(false);
    setConfirmOpen(false);
  };

  return (
    <div className="space-y-3">
      {audio && (
        <div className="rounded-lg border border-stone-200 bg-stone-50 p-3 space-y-2">
          <div className="flex items-center justify-between gap-3">
            <p className="flex items-center gap-2 text-sm font-medium text-stone-700">
              <Mic className="h-4 w-4 text-[#C0952C]" /> Current voice guide
              {audio.duration ? <span className="text-xs font-normal text-stone-400">{formatDuration(audio.duration)}</span> : null}
            </p>
            <button type="button" onClick={() => setConfirmOpen(true)} disabled={busy} className="text-xs font-medium text-red-600 hover:underline">
              Remove
            </button>
          </div>
          <audio controls preload="metadata" src={audio.audioUrl} className="w-full" />
        </div>
      )}
      <FileUpload
        accept={AUDIO_ACCEPT}
        onFiles={upload}
        label={audio ? "Replace voice guide" : "Upload voice guide"}
        hint={AUDIO_HINT}
        disabled={busy}
      />
      {busy && <p className="text-sm text-[#C0952C] animate-pulse">Working…</p>}
      <ConfirmModal
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        onConfirm={remove}
        title="Remove voice guide"
        message="Visitors will no longer hear the audio for this artefact."
        confirmLabel="Remove"
        loading={busy}
      />
    </div>
  );
}
