import { Redirect, useRouter } from "expo-router";

import { AccountScreen } from "../src/account/AccountScreen";
import { useSession } from "../src/session/SessionProvider";
import { staffCapabilities } from "../src/staff/capabilities";

export default function AccountRoute() {
  const router = useRouter();
  const { state, getTenantClient } = useSession();
  if (state.phase !== "ready") return <Redirect href="/" />;
  return (
    <AccountScreen
      client={getTenantClient(state.tenantId)}
      pinMembershipId={
        staffCapabilities(state.context).canManage ? state.context.membership.id : null
      }
      onBack={() => router.back()}
    />
  );
}
