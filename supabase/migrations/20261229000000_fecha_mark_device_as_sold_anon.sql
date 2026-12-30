-- Fecha a função mark_device_as_sold: era SECURITY DEFINER, sem checar usuário nem loja, e executável por anônimo.
-- O front não a usa (a venda passa pelos fluxos de Vendas). Remove o acesso de anon/PUBLIC; authenticated também
-- perde, pois sem checagem de loja ela deixaria marcar produto de outra loja como vendido.
-- Também fixa o search_path do gatilho recalculate_product_repair_cost.

BEGIN;

REVOKE ALL ON FUNCTION public.mark_device_as_sold(uuid, numeric) FROM PUBLIC, anon, authenticated;

ALTER FUNCTION public.recalculate_product_repair_cost() SET search_path = '';

COMMIT;
