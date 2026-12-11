"use client";
import { AuthGate } from "./auth/AuthGate";
import Portal from "./Portal";
export default function Home() {
  return (
    <AuthGate>
      {(user, logout) => <Portal user={user} logout={logout} />}
    </AuthGate>
  );
}
