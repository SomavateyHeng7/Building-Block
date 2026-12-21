import { staleApp } from "@/lib/site/errorReport";
import { toast } from "./toast";

/**
 * If `error` means this tab is running an older release than the server (see `staleApp`), say so and offer a reload,
 * and return true; otherwise return false so the caller shows its own message. Reloading asks first while there
 * are unsaved changes (the editor's beforeunload warning), so the description puts saving first.
 */
export function reportIfStaleApp(error: unknown): boolean {
  if (!staleApp(error)) return false;
  toast.error("Building Block has been updated", {
    description: "Save your diagram with File → Save, then reload this page to finish the update.",
    action: { label: "Reload", onClick: () => window.location.reload() },
  });
  return true;
}
