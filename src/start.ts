import { createStart } from "@tanstack/react-start";
import { attachFirebaseAuth } from "@/integrations/firebase/auth-attacher";

export const startInstance = createStart(() => ({
  requestMiddleware: [],
  functionMiddleware: [attachFirebaseAuth],
}));
