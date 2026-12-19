// Marketplace de Serviços — Edge Function: criar-cobranca
// ----------------------------------------------------------
// Recebe { booking_id } da tela, confere a contratação no banco
// (service_role), registra a cobrança em payments com a divisão
// (total, comissão de 10% da plataforma, valor do prestador) e cria
// a preferência de pagamento no Mercado Pago (Checkout Pro: Pix ou
// cartão). Devolve { checkoutUrl, ... } para a tela redirecionar o
// cliente para a página segura de pagamento.
//
// Publicar:  supabase functions deploy criar-cobranca
// Segredo:   supabase secrets set MERCADO_PAGO_ACCESS_TOKEN=<token>
// (token de TESTE para testar; de produção para valer. Nunca coloque
// esse token no site nem no GitHub.)
//
// Nesta fase o dinheiro cai na conta Mercado Pago da PLATAFORMA e o
// repasse ao prestador é manual, registrado em payments
// (provider_amount_cents). Split automático exige conta de vendedor
// de cada prestador ligada ao marketplace — próximo passo.

import {
  CORS_HEADERS,
  dbRest,
  env,
  jsonResponse,
  mercadoPago,
  siteUrl,
  splitPayment,
  supabaseUrl,
} from "../_shared/pagamentos.ts";

interface BookingRow {
  id: number;
  provider_name: string;
  specialty: string;
  total_cents: number;
  status: string;
  payment_status?: string;
  client_name: string;
}

interface PaymentRow {
  id: number;
  status: string;
  checkout_url: string;
  amount_cents: number;
  commission_cents: number;
  provider_amount_cents: number;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: CORS_HEADERS });
  }
  if (req.method !== "POST") {
    return jsonResponse({ error: "Método não permitido." }, 405);
  }

  try {
    const body = (await req.json().catch(() => ({}))) as {
      booking_id?: unknown;
      bookingId?: unknown;
    };
    const bookingId = Number(body.booking_id ?? body.bookingId);
    if (!Number.isInteger(bookingId) || bookingId < 1) {
      return jsonResponse({ error: "Informe a contratação (booking_id)." }, 400);
    }

    const bookings = (await dbRest("bookings", {
      query: `id=eq.${bookingId}&select=*`,
    })) as BookingRow[];
    const booking = bookings[0];
    if (!booking) {
      return jsonResponse({ error: "Contratação não encontrada." }, 404);
    }
    if (booking.status === "cancelada") {
      return jsonResponse(
        { error: "Esta contratação foi cancelada e não pode ser paga." },
        400,
      );
    }
    if (booking.payment_status === "aprovado") {
      return jsonResponse({ error: "Esta contratação já foi paga." }, 400);
    }

    // Já existe cobrança aguardando com link? Reaproveita, para o
    // botão "Pagar" não criar cobrança nova a cada clique.
    const existing = (await dbRest("payments", {
      query:
        `booking_id=eq.${bookingId}&status=eq.aguardando` +
        `&checkout_url=neq.&select=*&order=id.desc&limit=1`,
    })) as PaymentRow[];
    if (existing[0]?.checkout_url) {
      const p = existing[0];
      return jsonResponse({
        checkoutUrl: p.checkout_url,
        paymentId: p.id,
        totalCents: p.amount_cents,
        commissionCents: p.commission_cents,
        providerAmountCents: p.provider_amount_cents,
        reused: true,
      });
    }

    const split = splitPayment(booking.total_cents);

    // Registra a cobrança ANTES de falar com o Mercado Pago: se algo
    // falhar no meio, fica o rastro em payments como "aguardando".
    const created = (await dbRest("payments", {
      method: "POST",
      body: {
        booking_id: booking.id,
        amount_cents: split.totalCents,
        commission_cents: split.commissionCents,
        provider_amount_cents: split.providerAmountCents,
        status: "aguardando",
      },
    })) as PaymentRow[];
    const payment = created[0];

    const site = siteUrl();
    const preference = await mercadoPago("/checkout/preferences", {
      method: "POST",
      body: {
        items: [
          {
            id: String(booking.id),
            title: `${booking.specialty} — ${booking.provider_name}`,
            description:
              `Contratação #${booking.id} no Marketplace de Serviços ` +
              `(comissão da plataforma de 10% já incluída no total)`,
            quantity: 1,
            currency_id: "BRL",
            unit_price: split.totalCents / 100,
          },
        ],
        // É assim que o webhook sabe de qual contratação é o pagamento.
        external_reference: String(booking.id),
        back_urls: {
          success: `${site}?pagamento=aprovado&booking=${booking.id}`,
          failure: `${site}?pagamento=recusado&booking=${booking.id}`,
          pending: `${site}?pagamento=aguardando&booking=${booking.id}`,
        },
        auto_return: "approved",
        notification_url:
          `${supabaseUrl()}/functions/v1/webhook-mercado-pago`,
        payment_methods: {
          // Pix e cartão; sem boleto (demora para confirmar).
          excluded_payment_types: [{ id: "ticket" }],
          installments: 12,
        },
        statement_descriptor: "MARKETPLACE SERVICOS",
        metadata: {
          booking_id: booking.id,
          payment_id: payment.id,
          commission_cents: split.commissionCents,
          provider_amount_cents: split.providerAmountCents,
        },
      },
    });

    const checkoutUrl = String(
      (env("MERCADO_PAGO_SANDBOX") === "true"
        ? preference.sandbox_init_point
        : preference.init_point) ?? "",
    );
    if (!checkoutUrl) {
      throw new Error("O Mercado Pago não devolveu o link de pagamento.");
    }

    await dbRest("payments", {
      method: "PATCH",
      query: `id=eq.${payment.id}`,
      body: {
        mp_preference_id: String(preference.id ?? ""),
        checkout_url: checkoutUrl,
      },
    });

    return jsonResponse({
      checkoutUrl,
      paymentId: payment.id,
      totalCents: split.totalCents,
      commissionCents: split.commissionCents,
      providerAmountCents: split.providerAmountCents,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Algo deu errado.";
    return jsonResponse({ error: message }, 500);
  }
});
