import { Redirect, useLocalSearchParams, useRouter } from "expo-router";

import {
  CustomersListScreen,
  customerViewFromParam,
} from "../../src/customers/CustomersListScreen";
import { useSession } from "../../src/session/SessionProvider";

// `?view=owing` / `?view=overdue` open the balances behind the Home "Owed to you" tile.
export default function CustomersRoute() {
  const router = useRouter();
  const { state } = useSession();
  const { view } = useLocalSearchParams<{ view?: string }>();

  if (state.phase !== "ready") {
    return <Redirect href="/" />;
  }

  const initialView = customerViewFromParam(view);
  return (
    <CustomersListScreen
      key={initialView}
      tenantId={state.tenantId}
      initialView={initialView}
      onOpenCustomer={(customerId) => router.push(`/customers/${customerId}`)}
      onBack={() => router.back()}
    />
  );
}
