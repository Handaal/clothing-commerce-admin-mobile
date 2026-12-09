import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import { resolveReportingAdapter } from "../../src/reporting/adapter";
import { reportingCapabilities } from "../../src/reporting/capabilities";
import { presetRangeFromParam } from "../../src/reporting/date-range";
import { ProductsReportScreen } from "../../src/reporting/ReportDomainScreens";
import { useSession } from "../../src/session/SessionProvider";

// `?range=7-days&view=no-sales` opens the items with stock that did not sell (Home "Needs attention").
export default function ProductsReportRoute() {
  const router = useRouter();
  const { state, getTenantClient } = useSession();
  const { range, view } = useLocalSearchParams<{ range?: string; view?: string }>();
  if (state.phase !== "ready") return <Redirect href="/" />;
  return (
    <ProductsReportScreen
      adapter={resolveReportingAdapter(getTenantClient(state.tenantId))}
      canRead={reportingCapabilities(state.context).canRead}
      initialRange={presetRangeFromParam(range)}
      initialView={view === "no-sales" ? "no_sales_with_current_stock" : undefined}
      onBack={() => router.back()}
    />
  );
}
