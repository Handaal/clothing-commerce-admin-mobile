import { useCallback } from "react";

import { useI18n } from "../i18n";
import { useToast } from "./Toast";

/**
 * A success toast with an Undo button, for changes that are fully reversible (archiving a product,
 * brand, category or collection). Undo is just another normal, server-checked write — `undo` should
 * call the SDK directly (not a component's mutation hook), because the screen that made the change may
 * already have closed by the time Undo is tapped. `afterUndo` reloads whatever shows the item.
 */
export function useUndoToast() {
  const toast = useToast();
  const { t } = useI18n();
  return useCallback(
    (message: string, undo: () => Promise<unknown>, afterUndo?: () => void) => {
      toast.success(message, {
        durationMs: 8000,
        action: {
          label: t("common.undo"),
          icon: "undo",
          onPress: () => {
            undo().then(
              () => {
                toast.info(t("common.undone"));
                afterUndo?.();
              },
              () => toast.error(t("common.undoFailed")),
            );
          },
        },
      });
    },
    [toast, t],
  );
}
