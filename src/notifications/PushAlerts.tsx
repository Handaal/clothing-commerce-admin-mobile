import { useRouter, type Href } from "expo-router";
import { useEffect } from "react";

import { useI18n } from "../i18n";
import { useSession } from "../session/SessionProvider";
import { addSignOutTask } from "../session/sign-out-tasks";
import { obtainPushToken, onAlertTapped, registerThisPhone, pushUnavailableReason } from "./push";

/**
 * Turns on new-order alerts for this phone once the owner/manager is signed in (only members who
 * can see orders), removes them on sign out, and opens the orders list when an alert is tapped.
 * Draws nothing.
 */
export function PushAlerts() {
  const { state, getTenantClient } = useSession();
  const { locale } = useI18n();
  const router = useRouter();
  const tenantId = state.phase === "ready" ? state.tenantId : null;
  const canReadOrders = state.phase === "ready" && state.context.access.orders.canRead;
  const lang = locale === "ar" ? "ar" : "en";

  useEffect(() => {
    if (!tenantId || !canReadOrders || pushUnavailableReason()) return;
    let active = true;
    let removeTask: (() => void) | undefined;
    const client = getTenantClient(tenantId);
    void (async () => {
      try {
        const token = await obtainPushToken();
        if (!token || !active) return;
        await registerThisPhone(client, token, lang);
        if (!active) return;
        removeTask = addSignOutTask(() => client.unregisterPushDevice({ token }));
      } catch {
        // Alerts are a convenience: the app works the same without them.
      }
    })();
    return () => {
      active = false;
      removeTask?.();
    };
  }, [tenantId, canReadOrders, getTenantClient, lang]);

  useEffect(() => {
    if (!tenantId) return;
    let stop: (() => void) | undefined;
    let active = true;
    void onAlertTapped((href) => router.push(href as Href)).then((unsubscribe) => {
      if (active) stop = unsubscribe;
      else unsubscribe();
    });
    return () => {
      active = false;
      stop?.();
    };
  }, [tenantId, router]);

  return null;
}
