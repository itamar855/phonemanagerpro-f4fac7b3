-- Avaliação de troca ligada ao cadastro de clientes (Balcão: cliente único na avaliação e na venda).
-- Aditiva: coluna opcional. Avaliações antigas e as feitas sem cliente cadastrado continuam com customer_id nulo
-- (nome e telefone soltos seguem valendo). Apagar o cliente não apaga a avaliação.
ALTER TABLE public.tradein_evaluations
  ADD COLUMN IF NOT EXISTS customer_id UUID NULL REFERENCES public.customers(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_tradein_evaluations_customer ON public.tradein_evaluations (customer_id) WHERE customer_id IS NOT NULL;
