// Marketplace de Serviços — Edge Function: webhook-mercado-pago
// ----------------------------------------------------------------
// O Mercado Pago chama esta função quando um pagamento muda de
// estado (aprovado, recusado, reembolsado...). Ela NÃO confia no que
// veio na notificação: consulta o pagamento de verdade na API do
// Mercado Pago com o access token secreto e só então atualiza
// payments (e, pelo trigger, bookings.payment_status) no banco.
//
// Publicar SEM verificação de JWT do Supabase (o Mercado Pago não
// manda token do Supabase):
//   supabase functions deploy webhook-mercado-pago --no-verify-jwt
// Segredos:
//   supabase secrets set MERCADO_PAGO_ACCESS_TOKEN=<token>
//   supabase secrets set MERCADO_PAGO_WEBHOOK_SECRET=<segredo>
// O segredo do webhook é opcional, mas recomendado: com ele, a
// função confere a assinatura (x-signature) de cada notificação.

import {
  CORS_HEADERS,
  dbRest,
  env,
  jsonResponse,
  mapMpMethod,
  mapMpStatus,
  mercadoPago,
} from "../_shared/pagamentos.ts";

interface PaymentRow {
  id: number;
  booking_id: number;
  status: string;
}

// Confere a assinatura do webhook do Mercado Pago (HMAC-SHA256 do
// manifesto "id:<data.id>;request-id:<x-request-id>;ts:<ts>;").
// Sem MERCADO_PAGO_WEBHOOK_SECRET configurado, aceita — a consulta
// à API com o token secreto continua sendo a fonte da verdade.
async function signatureOk(req: Request, dataId: string): Promise<boolean> {
  const secret = env("MERCADO_PAGO_WEBHOOK_SECRET");
  if (!secret) return true;
  const signature = req.headers.get("x-signature") ?? "";
  const requestId = req.headers.get("x-request-id") ?? "";
  const parts = Object.fromEntries(
    signature.split(",").map((p) => {
      const [k, v] = p.split("=").map((s) => s.trim());
      return [k, v];
    }),
  );
  if (!parts.ts || !parts.v1) return false;
  const manifest = `id:${dataId};request-id:${requestId};ts:${parts.ts};`;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signed = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(manifest),
  );
  const hex = [...new Uint8Array(signed)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return hex === parts.v1;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: CORS_HEADERS });
  }

  try {
    const url = new URL(req.url);
    const body = (await req.json().catch(() => ({}))) as {
      type?: string;
      action?: string;
      data?: { id?: string | number };
    };
    const type = body.type ?? url.searchParams.get("type") ?? "";
    const dataId = String(
      body.data?.id ?? url.searchParams.get("data.id") ??
        url.searchParams.get("id") ?? "",
    );

    // Só nos interessa notificação de pagamento; o resto responde
    // 200 para o Mercado Pago não ficar reenviando.
    if ((type && type !== "payment") || !dataId) {
      return jsonResponse({ ok: true, ignored: true });
    }
    if (!(await signatureOk(req, dataId))) {
      return jsonResponse({ error: "Assinatura inválida." }, 401);
    }

    // Fonte da verdade: o pagamento consultado na API, com o token.
    const mp = await mercadoPago(`/v1/payments/${encodeURIComponent(dataId)}`);
    const bookingId = Number(mp.external_reference);
    if (!Number.isInteger(bookingId) || bookingId < 1) {
      return jsonResponse({ ok: true, ignored: true });
    }

    const status = mapMpStatus(String(mp.status ?? ""));
    const patch = {
      status,
      method: mapMpMethod(mp),
      mp_payment_id: String(mp.id ?? dataId),
      mp_status_detail: String(mp.status_detail ?? ""),
      paid_at: status === "aprovado"
        ? String(mp.date_approved ?? new Date().toISOString())
        : null,
    };

    // Acha a cobrança: pelo id do pagamento no MP, ou a mais recente
    // aguardando desta contratação (criada pela criar-cobranca).
    let rows = (await dbRest("payments", {
      query:
        `mp_payment_id=eq.${encodeURIComponent(patch.mp_payment_id)}` +
        `&select=*&limit=1`,
    })) as PaymentRow[];
    if (!rows[0]) {
      rows = (await dbRest("payments", {
        query:
          `booking_id=eq.${bookingId}&status=eq.aguardando` +
          `&select=*&order=id.desc&limit=1`,
      })) as PaymentRow[];
    }

    if (rows[0]) {
      await dbRest("payments", {
        method: "PATCH",
        query: `id=eq.${rows[0].id}`,
        body: patch,
      });
    } else {
      // Pagamento sem cobrança registrada (ex.: preferência criada
      // fora do fluxo): registra agora, com a divisão calculada
      // pelo trigger a partir do valor pago.
      const amountCents = Math.round(
        Number(mp.transaction_amount ?? 0) * 100,
      );
      if (amountCents >= 1) {
        await dbRest("payments", {
          method: "POST",
          body: { booking_id: bookingId, amount_cents: amountCents, ...patch },
        });
      }
    }
    // bookings.payment_status acompanha via trigger
    // payments_sync_booking (supabase/pagamentos.sql).

    return jsonResponse({ ok: true, bookingId, status });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Algo deu errado.";
    // 500 faz o Mercado Pago tentar de novo depois — bom para erro
    // passageiro de rede/banco.
    return jsonResponse({ error: message }, 500);
  }
});
