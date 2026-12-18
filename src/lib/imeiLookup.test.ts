/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, it } from "vitest";
import { findProductByImei, imeiStatusLabel, isDuplicateImeiError } from "./imeiLookup";

const dbWith = (result: any) => {
  const calls: string[] = [];
  const q: any = { select: () => q, eq: () => q, neq: (k: string) => { calls.push(k); return q; }, limit: () => q, maybeSingle: async () => result };
  return { db: { from: () => q }, calls };
};

describe("imeiLookup", () => {
  it("acha quem já tem o IMEI e traz loja e situação", async () => {
    const { db } = dbWith({ data: { id: "1", name: "iPhone 13", status: "sold", stores: { name: "Loja A" } } });
    expect(await findProductByImei(db, " 123 ")).toEqual({ id: "1", name: "iPhone 13", status: "sold", storeName: "Loja A" });
  });
  it("sem IMEI ou sem resultado devolve null; edição ignora o próprio aparelho", async () => {
    const { db, calls } = dbWith({ data: null });
    expect(await findProductByImei(db, "")).toBeNull();
    expect(await findProductByImei(db, "123", "self")).toBeNull();
    expect(calls).toEqual(["id"]);
  });
  it("reconhece o erro de IMEI repetido", () => {
    expect(isDuplicateImeiError({ code: "23505", message: 'duplicate key value violates unique constraint "products_imei_key"' })).toBe(true);
    expect(isDuplicateImeiError({ code: "23505", message: "duplicate key ... products_serial" })).toBe(false);
    expect(isDuplicateImeiError({ message: "outro erro" })).toBe(false);
    expect(isDuplicateImeiError(null)).toBe(false);
  });
  it("traduz a situação", () => { expect(imeiStatusLabel("in_stock")).toBe("em estoque"); expect(imeiStatusLabel("x")).toBe("x"); });
});
