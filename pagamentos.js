// Marketplace de Serviços — pagamento pelo site (Pix ou cartão)
// ---------------------------------------------------------------
// A comissão da plataforma é de 10% do total pago pelo cliente:
//   comissão  = round(total × 0,10)   (centavos, meio p/ cima)
//   prestador = total − comissão
// Ex.: serviço de R$ 100,00 -> plataforma R$ 10,00, prestador R$ 90,00.
// A mesma conta é conferida no banco (supabase/pagamentos.sql) e na
// Edge Function criar-cobranca — a tela só mostra a divisão.
//
// Este arquivo NÃO guarda chave secreta nenhuma. Para gerar a
// cobrança, ele chama a Edge Function criar-cobranca no Supabase
// (com a anon key pública, igual ao resto do site); quem fala com o
// Mercado Pago usando o access token secreto é a função, lá no
// servidor. Se a função ainda não foi publicada/configurada, o erro
// volta em português e a contratação continua registrada, com o
// botão "Pagar" disponível na aba Contratações.
//
// Também pode ser importado no Node (globalThis.MarketplacePagamentos)
// para testar a divisão e o fluxo com fetch simulado.

(function (global) {
  "use strict";

  const COMMISSION_PERCENT = 10;

  // Divisão do dinheiro, tudo em centavos (inteiro).
  function splitPayment(totalCents) {
    const total = Number(totalCents);
    if (!Number.isInteger(total) || total < 1) {
      throw new Error("Valor inválido para pagamento.");
    }
    const commissionCents = Math.round(total * COMMISSION_PERCENT / 100);
    return {
      totalCents: total,
      commissionPercent: COMMISSION_PERCENT,
      commissionCents,
      providerAmountCents: total - commissionCents,
    };
  }

  const PAYMENT_STATUS_LABEL = {
    aguardando: "Aguardando pagamento",
    aprovado: "Pago",
    recusado: "Pagamento recusado",
    cancelado: "Pagamento cancelado",
    reembolsado: "Reembolsado",
    sem_pagamento: "Pagamento combinado direto com o prestador",
  };

  function paymentStatusLabel(status) {
    return PAYMENT_STATUS_LABEL[status] || PAYMENT_STATUS_LABEL.aguardando;
  }

  // Dá para (tentar) pagar esta contratação pelo site?
  function canPay(booking) {
    if (!booking || booking.status === "cancelada") return false;
    return ["aguardando", "recusado", "cancelado"].includes(
      booking.paymentStatus || "aguardando",
    );
  }

  // Pede à Edge Function criar-cobranca o link de pagamento
  // (Checkout Pro do Mercado Pago: Pix ou cartão) desta contratação.
  async function createCheckout({ config, bookingId, fetchImpl } = {}) {
    const url = String(config?.SUPABASE_URL || "").replace(/\/+$/, "");
    const anonKey = String(config?.SUPABASE_ANON_KEY || "");
    if (!url || !anonKey || anonKey.includes("COLE_AQUI")) {
      throw new Error(
        "O pagamento pelo site ainda não foi ligado. A contratação ficou registrada — combine o pagamento com o prestador por enquanto.",
      );
    }
    const doFetch = fetchImpl || global.fetch;
    let res;
    try {
      res = await doFetch(`${url}/functions/v1/criar-cobranca`, {
        method: "POST",
        headers: {
          apikey: anonKey,
          Authorization: `Bearer ${anonKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ booking_id: bookingId }),
      });
    } catch {
      throw new Error(
        "Não consegui falar com o serviço de pagamento. Confira sua conexão e tente de novo na aba Contratações.",
      );
    }
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.checkoutUrl) {
      // 404 aqui quase sempre = Edge Function ainda não publicada.
      if (res.status === 404) {
        throw new Error(
          "O pagamento pelo site ainda não foi ligado (função criar-cobranca não publicada no Supabase). A contratação ficou registrada — tente pagar depois, na aba Contratações.",
        );
      }
      throw new Error(
        data?.error ||
          "Não consegui gerar a cobrança agora. Tente de novo na aba Contratações.",
      );
    }
    return data; // { checkoutUrl, paymentId, totalCents, commissionCents, providerAmountCents }
  }

  const api = {
    COMMISSION_PERCENT,
    splitPayment,
    paymentStatusLabel,
    canPay,
    createCheckout,
  };
  global.MarketplacePagamentos = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
