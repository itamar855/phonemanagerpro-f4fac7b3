-- O valor 'dono' já existe no banco de produção, mas nenhuma migration o criava; várias migrations posteriores o usam.
-- Roda antes das demais para um banco novo funcionar. Sem efeito onde já existe.
ALTER TYPE public.app_role ADD VALUE IF NOT EXISTS 'dono';
