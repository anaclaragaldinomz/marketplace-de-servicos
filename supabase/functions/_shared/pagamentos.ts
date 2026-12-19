// Marketplace de Serviços — ajudantes das Edge Functions de pagamento
// ---------------------------------------------------------------------
// Código compartilhado entre criar-cobranca e webhook-mercado-pago.
//
// Variáveis de ambiente (configurar no Supabase, NUNCA no GitHub):
//   SUPABASE_URL               — já vem pronta nas Edge Functions
//   SUPABASE_SERVICE_ROLE_KEY  — já vem pronta; ignora o RLS, por
//                                isso só pode existir aqui no servidor
//   MERCADO_PAGO_ACCESS_TOKEN  — SECRETA, criada por você:
//                                supabase secrets set MERCADO_PAGO_ACCESS_TOKEN=...
//                                (token de TESTE para testar, de
//                                produção para valer)
//   SITE_URL                   — opcional; endereço público do site
//                                para as back_urls do checkout
//   MERCADO_PAGO_SANDBOX       — opcional; "true" usa o link de teste
//                                (sandbox_init_point) do Mercado Pago
//   MERCADO_PAGO_WEBHOOK_SECRET— opcional, recomendado; segredo da
//                                assinatura do webhook (painel do
//                                Mercado Pago > Webhooks)

export const COMMISSION_PERCENT = 10;

export const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
};

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
  });
}

// Comissão de 10% em centavos, meio centavo para cima — a mesma conta
// da tela (pagamentos.js) e do banco (supabase/pagamentos.sql).
export function splitPayment(totalCents: number): {
  totalCents: number;
  commissionPercent: number;
  commissionCents: number;
  providerAmountCents: number;
} {
  const commissionCents = Math.round((totalCents * COMMISSION_PERCENT) / 100);
  return {
    totalCents,
    commissionPercent: COMMISSION_PERCENT,
    commissionCents,
    providerAmountCents: totalCents - commissionCents,
  };
}

export function env(name: string): string {
  return Deno.env.get(name) ?? "";
}

export function supabaseUrl(): string {
  return env("SUPABASE_URL").replace(/\/+$/, "");
}

export function siteUrl(): string {
  return (
    env("SITE_URL") ||
    "https://anaclaragaldinomz.github.io/marketplace-de-servicos/"
  ).replace(/\/?$/, "/");
}

// Chamada REST ao PostgREST com service_role (ignora RLS — só aqui).
export async function dbRest(
  table: string,
  options: { method?: string; query?: string; body?: unknown } = {},
): Promise<unknown> {
  const key = env("SUPABASE_SERVICE_ROLE_KEY");
  const res = await fetch(
    `${supabaseUrl()}/rest/v1/${table}${options.query ? "?" + options.query : ""}`,
    {
      method: options.method ?? "GET",
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
        Prefer: "return=representation",
      },
      body: options.body ? JSON.stringify(options.body) : undefined,
    },
  );
  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const message =
      (data as { message?: string } | null)?.message ??
      `Erro ${res.status} no banco de dados.`;
    throw new Error(message);
  }
  return data;
}

// Chamada à API do Mercado Pago com o access token secreto.
export async function mercadoPago(
  path: string,
  options: { method?: string; body?: unknown } = {},
): Promise<Record<string, unknown>> {
  const token = env("MERCADO_PAGO_ACCESS_TOKEN");
  if (!token) {
    throw new Error(
      "Pagamento ainda não configurado: falta a variável secreta MERCADO_PAGO_ACCESS_TOKEN nas Edge Functions.",
    );
  }
  const res = await fetch(`https://api.mercadopago.com${path}`, {
    method: options.method ?? "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const data = (await res.json().catch(() => null)) as
    | Record<string, unknown>
    | null;
  if (!res.ok || !data) {
    const message =
      (data?.message as string | undefined) ??
      `Erro ${res.status} no Mercado Pago.`;
    throw new Error(message);
  }
  return data;
}

// Status do Mercado Pago -> status do nosso banco (payments.status).
export function mapMpStatus(mpStatus: string): string {
  switch (mpStatus) {
    case "approved":
      return "aprovado";
    case "rejected":
      return "recusado";
    case "cancelled":
      return "cancelado";
    case "refunded":
    case "charged_back":
      return "reembolsado";
    default: // pending, in_process, in_mediation, authorized...
      return "aguardando";
  }
}

// Método do Mercado Pago -> método do nosso banco (payments.method).
export function mapMpMethod(payment: Record<string, unknown>): string {
  const methodId = String(payment.payment_method_id ?? "");
  const typeId = String(payment.payment_type_id ?? "");
  if (methodId === "pix" || typeId === "bank_transfer") return "pix";
  if (typeId === "credit_card" || typeId === "debit_card") return "cartao";
  if (typeId === "ticket") return "boleto";
  return "outro";
}
