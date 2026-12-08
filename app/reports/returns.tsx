import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import { resolveReportingAdapter } from "../../src/reporting/adapter";
import { reportingCapabilities } from "../../src/reporting/capabilities";
import { presetRangeFromParam } from "../../src/reporting/date-range";
import { ReturnsReportScreen } from "../../src/reporting/ReportDomainScreens";
import { useSession } from "../../src/session/SessionProvider";

// `?range=7-days` opens the same period as the Home "Needs attention" pending-refunds line.
export default function ReturnsReportRoute() {
  const router = useRouter();
  const { state, getTenantClient } = useSession();
  const { range } = useLocalSearchParams<{ range?: string }>();
  if (state.phase !== "ready") return <Redirect href="/" />;
  return (
    <ReturnsReportScreen
      adapter={resolveReportingAdapter(getTenantClient(state.tenantId))}
      canRead={reportingCapabilities(state.context).canRead}
      initialRange={presetRangeFromParam(range)}
      onBack={() => router.back()}
    />
  );
}
