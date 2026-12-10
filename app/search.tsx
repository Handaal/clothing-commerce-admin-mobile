import { Redirect, useLocalSearchParams, useRouter, type Href } from "expo-router";

import { goBackOrReplace } from "../src/navigation/back";
import { GlobalSearchScreen } from "../src/search/GlobalSearchScreen";
import { useSession } from "../src/session/SessionProvider";

export default function SearchRoute() {
  const router = useRouter();
  const { state, getTenantClient } = useSession();
  const { q } = useLocalSearchParams<{ q?: string }>();

  if (state.phase !== "ready") {
    return <Redirect href="/" />;
  }

  return (
    <GlobalSearchScreen
      client={getTenantClient(state.tenantId)}
      context={state.context}
      initialQuery={typeof q === "string" ? q : ""}
      onOpen={(href) => router.push(href as Href)}
      onBack={() => goBackOrReplace(router, "/")}
    />
  );
}
