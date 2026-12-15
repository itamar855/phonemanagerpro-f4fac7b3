// Bateria de contas: sorteia milhares de situações do dia a dia (valores, descontos, parcelas, trocas, comissões)
// e confere propriedades que NUNCA podem quebrar. Dados fictícios, só em memória.
import { describe, expect, it } from "vitest";
import { belowFloor, commissionOn, listPrice, netReceived, purchaseSavingBase, saleSaving } from "./savingCommission";
import { computeSaleTotals, type PhoneSaleForm } from "./services/phoneSaleCheckout";

// gerador determinístico (mesmos números em toda execução)
let seed = 20261214;
const rnd = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
const between = (a: number, b: number) => a + rnd() * (b - a);
const money = (a: number, b: number) => Math.round(between(a, b) * 100) / 100;
const N = 3000;
const RATES: Record<number, number> = { 1: 3.68, 2: 4.85, 3: 5.78, 4: 6.71, 5: 7.64, 6: 8.57, 7: 9.7, 8: 10.63, 9: 11.56, 10: 12.49, 11: 13.42, 12: 14.35, 18: 19, 21: 22.72 };
const parcelas = Object.keys(RATES).map(Number);

describe("preço de tabela com juros", () => {
  it("nunca fica abaixo do valor sem juros e, no 12x, devolve pelo menos o valor sem juros", () => {
    for (let i = 0; i < N; i++) {
      const base = money(50, 12000), fee = RATES[12];
      const list = listPrice(base, fee);
      expect(list).toBeGreaterThanOrEqual(base);
      expect(netReceived(list, list, fee)).toBeGreaterThanOrEqual(base - 0.01); // 12x cheio não dá prejuízo
      expect(list - base / (1 - fee / 100)).toBeLessThan(10.0001); // arredondou no máximo 10 para cima
    }
  });
});

describe("economia do vendedor (juros mantido)", () => {
  it("fica entre 0 e os juros, e nunca cresce quando o desconto aumenta", () => {
    for (let i = 0; i < N; i++) {
      const base = money(200, 9000);
      const list = listPrice(base, RATES[12]);
      const interest = list - base;
      const n = parcelas[Math.floor(rnd() * parcelas.length)];
      const modeCard = rnd() < 0.5;
      const f1 = money(base * 0.7, list), f2 = money(base * 0.7, f1);
      const s1 = saleSaving(base, f1, modeCard ? f1 : 0, modeCard ? RATES[n] : 0);
      const s2 = saleSaving(base, f2, modeCard ? f2 : 0, modeCard ? RATES[n] : 0);
      expect(s1).toBeGreaterThanOrEqual(0);
      expect(s1).toBeLessThanOrEqual(interest + 0.01);
      expect(s2).toBeLessThanOrEqual(s1 + 0.01); // desconto maior nunca aumenta a economia
    }
  });
  it("vender pelo valor sem juros ou menos nunca gera economia; no cartão a taxa só diminui", () => {
    for (let i = 0; i < N; i++) {
      const base = money(200, 9000);
      expect(saleSaving(base, base, 0, 0)).toBe(0);
      expect(saleSaving(base, money(1, base), 0, 0)).toBe(0);
      const f = money(base, base * 1.3);
      expect(saleSaving(base, f, f, RATES[12])).toBeLessThanOrEqual(saleSaving(base, f, 0, 0) + 0.01);
    }
  });
  it("pagar parte no cartão e parte à vista: a taxa só incide sobre a parte no cartão", () => {
    for (let i = 0; i < N; i++) {
      const base = money(500, 8000), f = money(base, base * 1.25), card = money(0, f);
      const n = parcelas[Math.floor(rnd() * parcelas.length)];
      const net = netReceived(f, card, RATES[n]);
      expect(net).toBeLessThanOrEqual(f + 0.001);
      expect(net).toBeGreaterThanOrEqual(f - card * RATES[n] / 100 - 0.01);
    }
  });
  it("abaixo do limite só quando o valor fechado é menor que o sem juros", () => {
    expect(belowFloor(3000, 2999.98)).toBe(true);
    expect(belowFloor(3000, 2999.995)).toBe(false); // arredondamento de centavo não bloqueia
    expect(belowFloor(3000, 3000)).toBe(false);
  });
});

describe("comissões", () => {
  it("percentual nunca é negativo nem passa da base; fixo só paga com economia", () => {
    for (let i = 0; i < N; i++) {
      const base = money(0, 5000), pct = money(0, 100);
      const c = commissionOn({ mode: "percent", value: pct }, base);
      expect(c).toBeGreaterThanOrEqual(0);
      expect(c).toBeLessThanOrEqual(base + 0.01);
      expect(commissionOn({ mode: "fixed", value: 25 }, 0)).toBe(0);
      if (base > 0) expect(commissionOn({ mode: "fixed", value: 25 }, base)).toBe(25);
    }
  });
  it("economia na compra: teto menos o combinado, nunca negativa; pagar acima do teto não dá comissão", () => {
    for (let i = 0; i < N; i++) {
      const teto = money(100, 6000), acordo = money(50, 7000);
      const s = purchaseSavingBase(teto, acordo);
      expect(s).toBeGreaterThanOrEqual(0);
      expect(s).toBeCloseTo(Math.max(0, teto - acordo), 2);
    }
  });
});

describe("fechamento da venda: total, resto, lucro e comissão", () => {
  const form = (o: Partial<PhoneSaleForm>): PhoneSaleForm => ({
    product_id: "p", sale_price: "0", has_trade_in: false, trade_in_device_name: "", trade_in_device_brand: "", trade_in_device_model: "", trade_in_device_imei: "",
    trade_in_value: "", payment_cash: "", payment_card: "", payment_pix: "", notes: "", commission_percent: "0", discount: "0", warranty_days: "90",
    installments: "1", destination_account_id: "", retro_date: "", trade_in_devices: [], ...o,
  } as PhoneSaleForm);

  it("com pagamentos que somam o valor final, o resto é zero (sem erro de centavo)", () => {
    for (let i = 0; i < N; i++) {
      const price = money(100, 9000), disc = money(0, price * 0.3);
      const final = Math.round((price - disc) * 100) / 100;
      const cash = money(0, final), card = money(0, final - cash);
      const pix = Math.round((final - cash - card) * 100) / 100;
      const t = computeSaleTotals(form({ sale_price: String(price), discount: String(disc), payment_cash: String(cash), payment_card: String(card), payment_pix: String(pix) }), { cost_price: 100 });
      expect(Math.abs(t.remaining)).toBeLessThan(0.01);
      expect(t.salePriceAfterDiscount).toBeCloseTo(final, 2);
    }
  });
  it("com troca de vários aparelhos: a troca entra como pagamento e o resto fecha", () => {
    for (let i = 0; i < N; i++) {
      const price = money(1000, 9000), t1 = money(100, 500), t2 = money(100, 500);
      const rest = Math.round((price - t1 - t2) * 100) / 100;
      const t = computeSaleTotals(form({ sale_price: String(price), has_trade_in: true, payment_pix: String(rest), trade_in_devices: [{ value: String(t1) }, { value: String(t2) }] as never }), { cost_price: 500 });
      expect(Math.abs(t.remaining)).toBeLessThan(0.01);
      expect(t.tradeInVal).toBeCloseTo(t1 + t2, 2);
    }
  });
  it("comissão da venda: sobre o lucro, nunca negativa e nunca maior que o lucro", () => {
    for (let i = 0; i < N; i++) {
      const price = money(100, 9000), cost = money(50, 9500), pct = money(0, 100);
      const t = computeSaleTotals(form({ sale_price: String(price), commission_percent: String(pct) }), { cost_price: cost });
      expect(t.commissionValue).toBeGreaterThanOrEqual(0);
      expect(t.commissionValue).toBeLessThanOrEqual(Math.max(0, t.profit) + 0.001);
      if (t.profit <= 0) expect(t.commissionValue).toBe(0);
    }
  });
  it("desconto maior que o preço não gera valor negativo", () => {
    const t = computeSaleTotals(form({ sale_price: "100", discount: "500" }), { cost_price: 10 });
    expect(t.salePriceAfterDiscount).toBe(0);
  });
});
