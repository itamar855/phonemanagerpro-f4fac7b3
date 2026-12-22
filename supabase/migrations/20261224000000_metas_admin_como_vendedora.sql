-- Admin/dono que também vende e entra nas metas como vendedora(or) (ex.: admin que atende no balcão).
-- O cargo continua admin; só o perfil de metas muda. Quem escreve é quem já gerencia as metas da loja
-- (policy goal_settings_write).
ALTER TABLE public.goal_settings
  ADD COLUMN IF NOT EXISTS admins_as_sellers uuid[] NOT NULL DEFAULT '{}';
