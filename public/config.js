// Marketplace de Serviços — configuração do banco compartilhado
// ---------------------------------------------------------------
// Para ligar a rede de verdade (todo mundo vendo os mesmos dados),
// crie o projeto gratuito no Supabase, rode supabase/schema.sql no
// SQL Editor e cole aqui os dois valores do seu projeto
// (painel do Supabase > Project Settings > API):
//
//   SUPABASE_URL      -> "Project URL"
//                        (ex.: https://abcdefghijkl.supabase.co)
//   SUPABASE_ANON_KEY -> "anon public" key (a chave pública)
//
// A anon key é pública por design: ela pode ficar no site, porque quem
// protege o banco são as políticas de Row Level Security (RLS) do
// schema.sql. NUNCA cole aqui a "service_role" key: ela ignora o RLS
// e dá acesso total ao banco.
//
// Enquanto os valores abaixo forem os placeholders, o site usa o modo
// local (localStorage, dados só no navegador de cada pessoa).
// Depois de preencher, copie este arquivo também para public/config.js
// (raiz e public/ são cópias iguais, como o resto da tela).

window.MARKETPLACE_CONFIG = {
  SUPABASE_URL: "COLE_AQUI_A_PROJECT_URL_DO_SUPABASE",
  SUPABASE_ANON_KEY: "COLE_AQUI_A_ANON_PUBLIC_KEY_DO_SUPABASE",
};
