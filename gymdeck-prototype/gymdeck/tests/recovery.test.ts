import { describe, expect, it } from "vitest";
import { checkNewPassword, recoveryLink, recoveryRedirect } from "../src/lib/recovery";

describe("lien « mot de passe oublié »", () => {
  const ok = "#access_token=abc&expires_in=3600&refresh_token=r&token_type=bearer&type=recovery";
  const ko = "#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired";

  it("reconnaît un lien valable, même sans le repère dans l'adresse", () => {
    expect(recoveryLink("?motdepasse=1", ok)).toBe("link");
    expect(recoveryLink("", ok)).toBe("link");
  });
  it("reconnaît un lien expiré ou déjà utilisé", () => {
    expect(recoveryLink("?motdepasse=1", ko)).toBe("expired");
  });
  it("page rechargée pendant la saisie : on reprend", () => {
    expect(recoveryLink("?motdepasse=1", "")).toBe("resume");
  });
  it("ne réagit pas aux autres adresses", () => {
    expect(recoveryLink("", "#collection")).toBeNull();
    expect(recoveryLink("?ref=insta", "")).toBeNull();
    expect(recoveryLink("", "#access_token=abc&type=signup")).toBeNull();
  });
  it("l'adresse de retour porte le repère", () => {
    const u = new URL(recoveryRedirect("https://gymdeck.fr"));
    expect(recoveryLink(u.search, "")).toBe("resume");
  });
});

describe("nouveau mot de passe", () => {
  it("8 caractères minimum, saisi deux fois", () => {
    expect(checkNewPassword("court", "court")).toMatch(/8 caractères/);
    expect(checkNewPassword("assez-long", "assez-lonG")).toMatch(/identiques/);
    expect(checkNewPassword("assez-long", "assez-long")).toBeNull();
  });
});
