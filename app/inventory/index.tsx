import { Redirect, useLocalSearchParams, useRouter } from "expo-router";

import { InventoryScreen, stockViewFromParam } from "../../src/inventory/InventoryScreen";
import { goBackOrReplace } from "../../src/navigation/back";
import { useSession } from "../../src/session/SessionProvider";

// Route wrapper: keeps navigation concerns out of the screen component (which stays router-agnostic
// and directly unit-testable). Inventory is only reachable from a fully resolved session.
// `?view=low` opens the running-low rows behind the Home tile.
export default function InventoryRoute() {
  const router = useRouter();
  const { state } = useSession();
  const { view } = useLocalSearchParams<{ view?: string }>();

  if (state.phase !== "ready") {
    return <Redirect href="/" />;
  }

  const initialStockView = stockViewFromParam(view);
  return (
    <InventoryScreen
      key={initialStockView}
      tenantId={state.tenantId}
      context={state.context}
      initialStockView={initialStockView}
      onBack={() => goBackOrReplace(router, "/")}
      onReceiveNew={() => router.push("/inventory/receive")}
    />
  );
}
