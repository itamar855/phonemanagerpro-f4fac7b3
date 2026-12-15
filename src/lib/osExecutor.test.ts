import { describe, expect, it } from "vitest";
import { osExecutorId } from "./osExecutor";

describe("osExecutorId", () => {
  it("usa quem concluiu quando existe", () => {
    expect(osExecutorId({ completed_by: "ana", technician_id: "bruno" })).toBe("ana");
  });
  it("sem concluinte, vale o técnico da OS (OS antigas)", () => {
    expect(osExecutorId({ completed_by: null, technician_id: "bruno" })).toBe("bruno");
    expect(osExecutorId({ technician_id: "bruno" })).toBe("bruno");
  });
  it("sem nenhum dos dois, devolve null", () => {
    expect(osExecutorId({})).toBeNull();
    expect(osExecutorId({ completed_by: "", technician_id: null })).toBeNull();
  });
});
