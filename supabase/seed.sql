-- Marketplace de Serviços — prestadores de EXEMPLO (opcional)
-- -------------------------------------------------------------
-- Rode no SQL Editor do Supabase DEPOIS do schema.sql, só se quiser a
-- rede já populada para demonstrar. São os mesmos 4 fictícios do
-- seed.mjs/local-db.js, marcados com "Exemplo:" no nome.
-- Rodar de novo NÃO duplica: só cadastra se ainda não existir um
-- prestador com o mesmo nome. Podem ser editados/excluídos na tela.

insert into public.providers
  (name, category, specialty, description, price_cents, price_unit,
   city, neighborhood, state, phone, available)
select v.name, v.category, v.specialty, v.description, v.price_cents,
       v.price_unit, v.city, v.neighborhood, v.state, v.phone, v.available
from (values
  ('Exemplo: Maria Faxina', 'Limpeza', 'Faxina residencial',
   'Prestadora fictícia de demonstração.', 8000, 'hora',
   'São Paulo', 'Centro', 'SP', '', true),
  ('Exemplo: João Eletricista', 'Eletricista', 'Instalações e reparos elétricos',
   'Prestador fictício de demonstração.', 15000, 'servico',
   'São Paulo', 'Zona Sul', 'SP', '', true),
  ('Exemplo: Ana Aulas', 'Aulas particulares', 'Matemática para ensino médio',
   'Prestadora fictícia de demonstração.', 6000, 'hora',
   'Campinas', 'Centro', 'SP', '', true),
  ('Exemplo: Carlos Pintura', 'Pintura', 'Pintura de apartamentos',
   'Prestador fictício de demonstração.', 35000, 'diaria',
   'Campinas', 'Taquaral', 'SP', '', false)
) as v(name, category, specialty, description, price_cents, price_unit,
       city, neighborhood, state, phone, available)
where not exists (
  select 1 from public.providers p where p.name = v.name
);
