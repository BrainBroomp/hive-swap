<script lang="ts">
  import { clipboardImageFile, isEditableTarget, type ImportStep } from "../lib/importFlow";

  interface Props {
    open: boolean;
    busy: boolean;
    step: ImportStep;
    onFile: (file: File) => void;
    onEscape: () => void;
  }

  let { open, busy, step, onFile, onEscape }: Props = $props();

  function onWindowKeyDown(e: KeyboardEvent) {
    if (!open || e.key !== "Escape") return;
    e.preventDefault();
    onEscape();
  }

  function onPaste(e: ClipboardEvent) {
    if (!open || busy || (step !== "upload" && step !== "calibrate")) return;
    if (isEditableTarget(e.target)) return;
    const f = clipboardImageFile(e.clipboardData?.items ?? null);
    if (f) {
      e.preventDefault();
      onFile(f);
    }
  }

  function onWindowDragOver(e: DragEvent) {
    if (!open) return;
    // Prevent the browser from navigating to a file dropped outside the zone.
    e.preventDefault();
  }

  function onWindowDrop(e: DragEvent) {
    if (!open) return;
    // The upload drop zone handles its own drop; elsewhere just swallow it.
    e.preventDefault();
  }
</script>

<svelte:window
  onkeydown={onWindowKeyDown}
  onpaste={onPaste}
  ondragover={onWindowDragOver}
  ondrop={onWindowDrop}
/>
