// @vitest-environment node
/* eslint-disable @typescript-eslint/no-explicit-any -- linhas do PGlite sem tipos */
/**
 * Migration do sorteio num Postgres real em memória (PGlite), com stubs mínimos de sales/customers/transactions.
 * Os testes dependem uns dos outros (mesmo banco), na ordem em que aparecem.
 */
import { describe, it, expect, beforeAll } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import path from "node:path";

const SQL = readFileSync(path.resolve(__dirname, "../../../supabase/migrations/20261201000000_sorteio_outbox.sql"), "utf8");
const U = "00000000-0000-0000-0000-0000000000a1";

let db: PGlite;
const rows = async (sql: string, params: any[] = []) => (await db.query<any>(sql, params)).rows;
const one = async (sql: string, params: any[] = []) => (await rows(sql, params))[0];
const fila = (idExterno: string) => rows(`select * from sorteio_outbox where id_externo = $1 order by id`, [idExterno]);
/** Simula o tempo passando: tudo que está na fila fica "vencido". */
const vencer = () => db.exec(`update sorteio_outbox set proxima_tentativa = now() - interval '1 second', criado_em = criado_em - interval '1 minute' where enviado_em is null`);
const claim = () => rows(`select * from sorteio_outbox_claim(50)`);

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
    grant usage on schema public to anon, authenticated, service_role;
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
    create table public.customers (id uuid primary key default gen_random_uuid(), name text, phone text);
    create table public.sales (id uuid primary key default gen_random_uuid(), product_id uuid, store_id uuid,
      sale_price numeric not null, customer_id uuid, customer_name text, customer_phone text,
      created_by uuid not null, created_at timestamptz not null default now());
    create table public.transactions (id uuid primary key default gen_random_uuid(), store_id uuid, type text not null,
      category text, description text, amount numeric not null, created_by uuid not null,
      created_at timestamptz not null default now(), metadata jsonb, sale_id uuid);
    create table public.audit_logs (id uuid primary key default gen_random_uuid(), user_id uuid, action text, entity_type text,
      entity_id uuid, before_state jsonb, after_state jsonb, created_at timestamptz default now(), store_id uuid);
  `);
  await db.exec(SQL);
});

describe("utilidades", () => {
  it("telefone: só dígitos, sem 55, 10–11 dígitos ou null", async () => {
    const r = await one(`select sorteio_fone('(87) 98888-7777') a, sorteio_fone('+55 87 98888-7777') b,
      sorteio_fone('5587988887777') c, sorteio_fone('8733334444') d, sorteio_fone('98888-7777') e, sorteio_fone(null) f, sorteio_fone('') g`);
    expect(r).toEqual({ a: "87988887777", b: "87988887777", c: "87988887777", d: "8733334444", e: null, f: null, g: null });
  });

  it("data no horário de Brasília com -03:00", async () => {
    expect((await one(`select sorteio_data('2026-12-05 17:32:00+00') d`)).d).toBe("2026-12-05T14:32:00-03:00");
    expect((await one(`select sorteio_data('2026-12-06 01:10:05+00') d`)).d).toBe("2026-12-05T22:10:05-03:00");
  });

  it("nome do cliente na descrição do PDV", async () => {
    const r = await one(`select sorteio_nome_pdv('PDV: 1x Capa, 2x Película → Maria Souza [PIX]') a,
      sorteio_nome_pdv('PDV: 1x Capa (Desc: R$ 5,00) → João [MISTO:{"cash":10,"pix":5}]') b,
      sorteio_nome_pdv('PDV: 1x Capa → Ana') c, sorteio_nome_pdv('PDV: 1x Capa [Dinheiro]') d, sorteio_nome_pdv(null) e`);
    expect(r).toEqual({ a: "Maria Souza", b: "João", c: "Ana", d: null, e: null });
  });
});

describe("venda de aparelho (sales)", () => {
  let saleId: string;

  it("INSERT entra na fila com o cliente do cadastro", async () => {
    const c = await one(`insert into customers (name, phone) values ('Rafael Nunes', '(87) 98888-7777') returning id`);
    saleId = (await one(
      `insert into sales (sale_price, customer_id, customer_name, customer_phone, created_by, created_at)
       values (620.004, $1, 'outro nome', '11999990000', $2, '2026-12-05 17:32:00+00') returning id`, [c.id, U])).id;
    const [f] = await fila(`sales:${saleId}`);
    expect(f.evento).toBe("venda.finalizada");
    expect(f.tentativas).toBe(0);
    expect(f.payload).toEqual({
      evento: "venda.finalizada", id_externo: `sales:${saleId}`, valor_centavos: 62000,
      data_venda: "2026-12-05T14:32:00-03:00", referencia: `VND-${saleId.slice(0, 8).toUpperCase()}`,
      cliente: { nome: "Rafael Nunes", telefone: "87988887777" },
    });
    // espera 30 s antes do primeiro envio
    expect(await claim()).toHaveLength(0);
  });

  it("sem cadastro usa nome/telefone da venda; sem telefone vai com telefone null", async () => {
    const s1 = (await one(`insert into sales (sale_price, customer_name, customer_phone, created_by) values (100, 'Bia', '5587911112222', $1) returning id`, [U])).id;
    const s2 = (await one(`insert into sales (sale_price, created_by) values (50, $1) returning id`, [U])).id;
    expect((await fila(`sales:${s1}`))[0].payload.cliente).toEqual({ nome: "Bia", telefone: "87911112222" });
    expect((await fila(`sales:${s2}`))[0].payload.cliente).toEqual({ nome: null, telefone: null });
  });

  it("fila pega em ordem, conta a tentativa e reserva por 5 min", async () => {
    await vencer();
    const got = await claim();
    expect(got.map((r) => r.id_externo)[0]).toBe(`sales:${saleId}`);
    expect(got.every((r) => r.tentativas === 1)).toBe(true);
    expect(await claim()).toHaveLength(0); // reservados
    await db.exec(`update sorteio_outbox set enviado_em = now() where id_externo like 'sales:%'`);
  });

  it("DELETE (cancel_sale) gera venda.cancelada com o mesmo id_externo", async () => {
    await db.exec(`delete from sales where id = '${saleId}'`);
    const f = await fila(`sales:${saleId}`);
    expect(f.map((r) => r.evento)).toEqual(["venda.finalizada", "venda.cancelada"]);
    expect(f[1].payload).toEqual({ evento: "venda.cancelada", id_externo: `sales:${saleId}`, motivo: null });
  });

  it("motivo vem do audit_logs gravado pela tela", async () => {
    await db.query(`insert into audit_logs (action, entity_type, entity_id, after_state) values ('DELETE_RECORD', 'sales', $1, '{"reason":"Devolução"}')`, [saleId]);
    expect((await one(`select sorteio_motivo($1) m`, [`sales:${saleId}`])).m).toBe("Devolução");
    expect((await one(`select sorteio_motivo('sales:00000000-0000-0000-0000-000000000000') m`)).m).toBeNull();
  });

  it("venda de antes da integração apagada não gera nada", async () => {
    await db.exec(`alter table sales disable trigger sorteio_sales_ins`);
    const old = (await one(`insert into sales (sale_price, created_by) values (10, $1) returning id`, [U])).id;
    await db.exec(`alter table sales enable trigger sorteio_sales_ins`);
    await db.exec(`delete from sales where id = '${old}'`);
    expect(await fila(`sales:${old}`)).toHaveLength(0);
  });

  it("erro no sorteio nunca bloqueia a venda", async () => {
    await db.exec(`alter table sorteio_outbox rename to sorteio_outbox_x`);
    try {
      const r = await one(`insert into sales (sale_price, created_by) values (10, $1) returning id`, [U]);
      expect(r.id).toBeTruthy();
    } finally {
      await db.exec(`alter table sorteio_outbox_x rename to sorteio_outbox`);
    }
  });
});

describe("venda de acessório (PDV em transactions)", () => {
  it("uma linha = uma venda, com total e nome da descrição", async () => {
    const t = (await one(`insert into transactions (type, category, amount, description, created_by, metadata)
      values ('income', 'acessorio', 89.9, 'PDV: 1x Capa → Maria [MISTO:{"cash":40,"pix":49.9}]', $1, '{"cart":[]}') returning id`, [U])).id;
    const [f] = await fila(`acessorio:${t}`);
    expect(f.payload.valor_centavos).toBe(8990);
    expect(f.payload.referencia).toBe(`PDV-${t.slice(0, 8).toUpperCase()}`);
    expect(f.payload.cliente).toEqual({ nome: "Maria", telefone: null });
  });

  it("metadata com customer_id usa o cadastro; com customer_phone usa o telefone", async () => {
    const c = await one(`insert into customers (name, phone) values ('Carla', '87 9 7777-6666') returning id`);
    const t1 = (await one(`insert into transactions (type, category, amount, created_by, metadata) values ('income', 'acessorio', 10, $1, $2) returning id`,
      [U, { customer_id: c.id }])).id;
    const t2 = (await one(`insert into transactions (type, category, amount, created_by, metadata) values ('income', 'acessorio', 10, $1, $2) returning id`,
      [U, { customer_name: "Davi", customer_phone: "(87) 95555-4444" }])).id;
    expect((await fila(`acessorio:${t1}`))[0].payload.cliente).toEqual({ nome: "Carla", telefone: "87977776666" });
    expect((await fila(`acessorio:${t2}`))[0].payload.cliente).toEqual({ nome: "Davi", telefone: "87955554444" });
  });

  it("outras receitas e despesas não entram", async () => {
    const t = (await one(`insert into transactions (type, category, amount, created_by) values ('income', 'Manutenção', 100, $1) returning id`, [U])).id;
    const e = (await one(`insert into transactions (type, category, amount, created_by) values ('expense', 'acessorio', 100, $1) returning id`, [U])).id;
    expect(await fila(`acessorio:${t}`)).toHaveLength(0);
    expect(await fila(`acessorio:${e}`)).toHaveLength(0);
  });

  it("venda desfeita antes do envio (rollback do PDV): nada é enviado", async () => {
    const t = (await one(`insert into transactions (type, category, amount, created_by) values ('income', 'acessorio', 30, $1) returning id`, [U])).id;
    await db.exec(`delete from transactions where id = '${t}'`);
    await vencer();
    const got = await claim();
    expect(got.some((r) => r.id_externo === `acessorio:${t}`)).toBe(false);
    const f = await fila(`acessorio:${t}`);
    expect(f.map((r) => [r.evento, r.tentativas])).toEqual([["venda.finalizada", 99], ["venda.cancelada", 99]]);
    expect(f[0].ultimo_erro).toMatch(/^Anulada:/);
    // anuladas não aparecem como erro
    expect((await rows(`select * from sorteio_outbox_erros where id_externo = $1`, [`acessorio:${t}`]))).toHaveLength(0);
  });

  it("cancelada espera a finalizada ser enviada", async () => {
    const t = (await one(`insert into transactions (type, category, amount, created_by) values ('income', 'acessorio', 30, $1) returning id`, [U])).id;
    await vencer();
    await claim(); // finalizada pega (tentativas = 1), envio falhou
    await db.exec(`update sorteio_outbox set ultimo_erro = 'HTTP 503', proxima_tentativa = now() - interval '1 second' where id_externo = 'acessorio:${t}'`);
    await db.exec(`delete from transactions where id = '${t}'`);
    await vencer();
    const got = (await claim()).filter((r) => r.id_externo === `acessorio:${t}`);
    expect(got.map((r) => r.evento)).toEqual(["venda.finalizada"]);
    await db.exec(`update sorteio_outbox set enviado_em = now() where id_externo = 'acessorio:${t}' and evento = 'venda.finalizada'`);
    await vencer();
    expect((await claim()).filter((r) => r.id_externo === `acessorio:${t}`).map((r) => r.evento)).toEqual(["venda.cancelada"]);
  });

  it("erro 400 parado aparece na consulta de erros", async () => {
    const t = (await one(`insert into transactions (type, category, amount, created_by) values ('income', 'acessorio', 30, $1) returning id`, [U])).id;
    await db.exec(`update sorteio_outbox set tentativas = 99, ultimo_erro = 'HTTP 400: telefone inválido' where id_externo = 'acessorio:${t}'`);
    const [e] = await rows(`select * from sorteio_outbox_erros where id_externo = $1`, [`acessorio:${t}`]);
    expect(e.situacao).toBe("parado");
    // cancelamento de venda que não entrou: anulado, não enviado
    await db.exec(`delete from transactions where id = '${t}'`);
    await vencer();
    expect((await claim()).some((r) => r.id_externo === `acessorio:${t}`)).toBe(false);
    expect((await fila(`acessorio:${t}`))[1].ultimo_erro).toMatch(/^Anulada:/);
  });
});

describe("acesso", () => {
  it("navegador não lê a fila nem chama a função da fila", async () => {
    await db.exec(`set role authenticated`);
    try {
      await expect(db.query(`select * from sorteio_outbox`)).rejects.toThrow();
      await expect(db.query(`select * from sorteio_outbox_erros`)).rejects.toThrow();
      await expect(db.query(`select sorteio_outbox_claim(1)`)).rejects.toThrow();
    } finally {
      await db.exec(`reset role`);
    }
  });
});
