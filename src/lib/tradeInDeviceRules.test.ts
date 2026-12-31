import { describe, expect, it } from "vitest";
import { deviceCompleteness, imeiProblem, isAppleDevice } from "@/lib/tradeInDeviceRules";

const OK = { name: "iPhone 13 128 GB", brand: "iPhone", model: "13", imei: "358226364723683", color: "Preto", battery_percentage: "87" };

describe("IMEI do aparelho recebido", () => {
  it("aceita 15 números válidos, com espaço ou traço, e 16 números", () => {
    expect(imeiProblem("358226364723683")).toBeNull();
    expect(imeiProblem("35 822636-472368 3")).toBeNull();
    expect(imeiProblem("3547376101565977")).toBeNull();
  });
  it("recusa vazio, curto, só zeros, número repetido e dígito verificador errado", () => {
    expect(imeiProblem("")).toMatch(/Informe o IMEI/);
    expect(imeiProblem(null)).toMatch(/Informe o IMEI/);
    expect(imeiProblem("12345")).toMatch(/14 a 16/);
    expect(imeiProblem("00000000000000000")).toMatch(/14 a 16/);
    expect(imeiProblem("000000000000000")).toMatch(/zeros/);
    expect(imeiProblem("111111111111111")).toMatch(/repetido/);
    expect(imeiProblem("358226364723684")).toMatch(/inválido/);
  });
});

describe("aparelho completo para entrar no estoque", () => {
  it("completo passa", () => expect(deviceCompleteness(OK)).toBeNull());
  it("sem cor não passa", () => expect(deviceCompleteness({ ...OK, color: "  " })).toMatch(/cor/));
  it("iPhone sem bateria ou com bateria fora de 0 a 100 não passa", () => {
    expect(deviceCompleteness({ ...OK, battery_percentage: "" })).toMatch(/bateria/);
    expect(deviceCompleteness({ ...OK, battery_percentage: "120" })).toMatch(/bateria/);
    expect(deviceCompleteness({ ...OK, battery_percentage: 0 })).toBeNull();
  });
  it("Android pode ficar sem bateria", () => {
    expect(deviceCompleteness({ name: "Galaxy S20", brand: "Samsung", model: "S20", imei: "358226364723683", color: "Azul" })).toBeNull();
    expect(isAppleDevice({ brand: "Samsung", model: "S20" })).toBe(false);
    expect(isAppleDevice({ name: "iPhone 11" })).toBe(true);
  });
  it("IMEI inválido vem antes dos outros avisos", () => expect(deviceCompleteness({ ...OK, imei: "", color: "" })).toMatch(/IMEI/));
});
