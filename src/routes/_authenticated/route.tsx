import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { getFirebaseAuth } from "@/integrations/firebase/client";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async () => {
    if (typeof window !== "undefined") {
      const auth = getFirebaseAuth();
      await auth.authStateReady();
      if (auth.currentUser) {
        return {
          user: {
            id: auth.currentUser.uid,
            email: auth.currentUser.email,
          },
        };
      }
    }
    throw redirect({ to: "/auth", search: { mode: "login" } });
  },
  component: () => <Outlet />,
});
