import { Redirect, useRouter } from "expo-router";

import { OPERATING_CURRENCY } from "../../src/commerce/currency";
import { resolveReportingAdapter } from "../../src/reporting/adapter";
import { reportingCapabilities } from "../../src/reporting/capabilities";
import { ExpensesScreen } from "../../src/reporting/ExpensesScreen";
import { useSession } from "../../src/session/SessionProvider";

export default function ExpensesScreenRoute() {
  const router = useRouter();
  const { state, getTenantClient } = useSession();
  if (state.phase !== "ready") return <Redirect href="/" />;
  return (
    <ExpensesScreen
      adapter={resolveReportingAdapter(getTenantClient(state.tenantId))}
      canRead={reportingCapabilities(state.context).canRead}
      client={getTenantClient(state.tenantId)}
      currency={OPERATING_CURRENCY}
      onBack={() => router.back()}
    />
  );
}
