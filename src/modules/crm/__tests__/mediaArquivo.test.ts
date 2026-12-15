import { beforeEach, describe, expect, it, vi } from "vitest";

const { createSignedUrl, invoke } = vi.hoisted(() => ({ createSignedUrl: vi.fn(), invoke: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { storage: { from: () => ({ createSignedUrl }) }, functions: { invoke }, from: vi.fn(), rpc: vi.fn() },
}));

import { mediaSignedUrl } from "../api/inbox";

describe("mídia do CRM arquivada", () => {
  beforeEach(() => { createSignedUrl.mockReset(); invoke.mockReset(); });

  it("usa o original quando existe", async () => {
    createSignedUrl.mockResolvedValue({ data: { signedUrl: "https://sb/m?token=1" }, error: null });
    expect(await mediaSignedUrl("loja/in/a.jpg")).toBe("https://sb/m?token=1");
    expect(invoke).not.toHaveBeenCalled();
  });

  it("cai para a cópia do Backblaze quando o original foi apagado", async () => {
    createSignedUrl.mockResolvedValue({ data: null, error: { message: "Object not found" } });
    invoke.mockResolvedValue({ data: { url: "https://b2/m?sig=1" }, error: null });
    expect(await mediaSignedUrl("loja/in/a.jpg")).toBe("https://b2/m?sig=1");
    expect(invoke).toHaveBeenCalledWith("comprovantes-backup", { body: { action: "link", bucket: "crm_media", path: "loja/in/a.jpg" } });
  });

  it("devolve null se nem o arquivo existe", async () => {
    createSignedUrl.mockResolvedValue({ data: null, error: { message: "x" } });
    invoke.mockResolvedValue({ data: null, error: { message: "404" } });
    expect(await mediaSignedUrl("loja/in/a.jpg")).toBeNull();
  });
});
