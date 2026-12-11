import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { AuthGate } from "../app/auth/AuthGate";
import { TwoFactorSettings } from "../app/auth/TwoFactorSettings";
import type { Identity } from "../app/auth/client";
const user: Identity = {
  id: "u",
  email: "test@example.com",
  firstName: "Test",
  lastName: "User",
  roles: ["Customer"],
  permissions: [],
  linkedProviders: ["local"],
  mfaEnabled: true,
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
describe("2FA UI", () => {
  it("blocks protected content until second factor verification and supports retry", async () => {
    let verified = false;
    const mock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/session/login"))
        return json({ mfaRequired: true, challengeToken: "challenge" }, 202);
      if (url.endsWith("/mfa/login/verify")) {
        const body = JSON.parse(String(init?.body));
        expect(body.challengeToken).toBe("challenge");
        if (body.code === "123456") {
          verified = true;
          return json({ user, csrfToken: "csrf" });
        }
        return json({ error: { message: "Invalid verification code" } }, 401);
      }
      return json({}, 401);
    });
    vi.stubGlobal("fetch", mock);
    render(<AuthGate>{() => <div>Protected</div>}</AuthGate>);
    await screen.findByRole("heading", { name: "Sign in" });
    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: user.email },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "password" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    await screen.findByRole("heading", { name: "Two-factor verification" });
    expect(screen.queryByText("Protected")).toBeNull();
    expect(screen.queryByLabelText("Password")).toBeNull();
    fireEvent.change(screen.getByLabelText("Authenticator or recovery code"), {
      target: { value: "111111" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Verify code" }));
    await screen.findByRole("alert");
    expect(screen.queryByText("Protected")).toBeNull();
    fireEvent.change(screen.getByLabelText("Authenticator or recovery code"), {
      target: { value: "123456" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Verify code" }));
    await screen.findByText("Protected");
    expect(verified).toBe(true);
  });
  it("shows enrollment key and one-time recovery codes after confirmation", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.endsWith("/status"))
          return json({
            enabled: false,
            setupAvailable: true,
            recoveryCodesRemaining: 0,
          });
        if (url.endsWith("/enroll"))
          return json({
            secret: "TESTSETUPKEY",
            uri: "otpauth://totp/FinOps?secret=TESTSETUPKEY",
          });
        if (url.endsWith("/enable"))
          return json({
            recoveryCodes: ["abcd1234-abcd1234-abcd1234-abcd1234"],
            signInRequired: true,
          });
        return json({}, 404);
      }),
    );
    render(<TwoFactorSettings user={{ ...user, mfaEnabled: false }} />);
    await screen.findByRole("button", { name: "Set up authenticator" });
    fireEvent.change(screen.getByLabelText(/Current password/), {
      target: { value: "password" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Set up authenticator" }),
    );
    await screen.findByText("TESTSETUPKEY");
    fireEvent.change(screen.getByLabelText("Six-digit verification code"), {
      target: { value: "123456" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Confirm and enable 2FA" }),
    );
    await screen.findByText("abcd1234-abcd1234-abcd1234-abcd1234");
    expect(screen.queryByText("TESTSETUPKEY")).toBeNull();
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: /I have saved my codes/ }),
      ).toBeTruthy(),
    );
  });
});
