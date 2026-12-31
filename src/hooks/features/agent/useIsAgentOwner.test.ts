import { describe, it, expect, vi, beforeEach } from "vitest";

const rpc = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) } }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "u1" } }) }));

import { fetchIsAgentOwner } from "./useIsAgentOwner";

describe("fetchIsAgentOwner", () => {
  beforeEach(() => rpc.mockReset());

  it("chama a função do servidor e devolve true só quando ela responde true", async () => {
    rpc.mockResolvedValue({ data: true, error: null });
    await expect(fetchIsAgentOwner()).resolves.toBe(true);
    expect(rpc).toHaveBeenCalledWith("is_agent_owner");
  });

  it("false quando o servidor responde false", async () => {
    rpc.mockResolvedValue({ data: false, error: null });
    await expect(fetchIsAgentOwner()).resolves.toBe(false);
  });

  it("na dúvida esconde: erro ou resposta estranha vira false", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "boom" } });
    await expect(fetchIsAgentOwner()).resolves.toBe(false);
    rpc.mockResolvedValue({ data: "true", error: null });
    await expect(fetchIsAgentOwner()).resolves.toBe(false);
  });
});
