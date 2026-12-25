import { LoginForm } from "@/components/auth/login-form";

// Login is a standalone route without a server session redirect, so the
// service worker can precache it and offline users can reach it on Monday.
export default function LoginPage() {
  return <LoginForm />;
}
