import { Redirect, useRouter } from "expo-router";

import { useSession } from "../../src/session/SessionProvider";
import { AddStaffFlow } from "../../src/staff/AddStaffFlow";

export default function AddStaffRoute() {
  const router = useRouter();
  const { state, getTenantClient } = useSession();

  if (state.phase !== "ready") {
    return <Redirect href="/" />;
  }

  return (
    <AddStaffFlow
      client={getTenantClient(state.tenantId)}
      onCreated={(membershipId) => router.replace(`/staff/${membershipId}`)}
      onBack={() => router.back()}
    />
  );
}
