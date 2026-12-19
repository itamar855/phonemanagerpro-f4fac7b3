import { describe, expect, it } from "vitest";
import { isSystemOwner, OWNER_USER_IDS } from "./ownerAccess";

describe("acesso só do dono", () => {
  it("reconhece a conta do dono", () => expect(isSystemOwner(OWNER_USER_IDS[0])).toBe(true));
  it("outros admins e vendedores não passam", () => {
    expect(isSystemOwner("u-outra-admin")).toBe(false);
    expect(isSystemOwner("")).toBe(false);
    expect(isSystemOwner(null)).toBe(false);
    expect(isSystemOwner(undefined)).toBe(false);
  });
});
