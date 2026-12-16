import { describe, expect, it } from "vitest";
import { signInEmailContent } from "../src/lib/email.js";

describe("sign-in email", () => {
  it("has the link, says it expires, and differs for sign up and log in", () => {
    const link = "https://web.test/api/v1/auth/verify?token=abc";
    const signup = signInEmailContent({ to: "a@b.co", link, kind: "signup" });
    const login = signInEmailContent({ to: "a@b.co", link, kind: "login" });
    expect(signup.subject).toBe("Finish creating your Thrive account");
    expect(login.subject).toBe("Your Thrive sign-in link");
    for (const e of [signup, login]) {
      expect(e.html).toContain(link);
      expect(e.text).toContain(link);
      expect(e.text).toContain("expires in 15 minutes");
    }
  });
});
