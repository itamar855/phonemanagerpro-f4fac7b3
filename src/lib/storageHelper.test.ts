import { beforeEach, describe, expect, it, vi } from "vitest";

const { createSignedUrl, invoke } = vi.hoisted(() => ({ createSignedUrl: vi.fn(), invoke: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { storage: { from: () => ({ createSignedUrl }) }, functions: { invoke } },
}));
vi.mock("sonner", () => ({ toast: { info: vi.fn(), error: vi.fn() } }));

import { getSignedComprovanteUrl, isComprovanteArchived } from "./storageHelper";

describe("comprovante arquivado", () => {
  beforeEach(() => { createSignedUrl.mockReset(); invoke.mockReset(); });

  it("usa o original quando ele ainda existe", async () => {
    createSignedUrl.mockResolvedValue({ data: { signedUrl: "https://sb/x?token=1" }, error: null });
    expect(await getSignedComprovanteUrl("https://p.supabase.co/storage/v1/object/public/comprovantes/a/ok.jpg")).toBe("https://sb/x?token=1");
    expect(invoke).not.toHaveBeenCalled();
    expect(isComprovanteArchived("a/ok.jpg")).toBe(false);
  });

  it("cai para a cópia do Backblaze quando o original foi apagado", async () => {
    createSignedUrl.mockResolvedValue({ data: null, error: { message: "Object not found" } });
    invoke.mockResolvedValue({ data: { url: "https://b2/x?sig=1" }, error: null });
    expect(await getSignedComprovanteUrl("comprovantes/a/velho.jpg")).toBe("https://b2/x?sig=1");
    expect(invoke).toHaveBeenCalledWith("comprovantes-backup", { body: { action: "link", path: "a/velho.jpg" } });
    expect(isComprovanteArchived("a/velho.jpg")).toBe(true);
  });

  it("devolve o endereço original se nem o arquivo existe", async () => {
    createSignedUrl.mockResolvedValue({ data: null, error: { message: "x" } });
    invoke.mockResolvedValue({ data: null, error: { message: "404" } });
    expect(await getSignedComprovanteUrl("comprovantes/a/sumiu.jpg")).toBe("comprovantes/a/sumiu.jpg");
  });
});
