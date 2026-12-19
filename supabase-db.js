// Marketplace de Serviços — banco compartilhado (Supabase)
// ----------------------------------------------------------
// Quando o config.js está preenchido com a URL e a anon key do
// Supabase, a tela usa este arquivo: as MESMAS regras do server.js e
// do local-db.js, mas os dados ficam num Postgres na nuvem. Todo
// mundo que abre o site vê os mesmos prestadores, contratações e
// avaliações — é a "ampla rede de vendas".
//
// Conversa com o Supabase pela API REST dele (PostgREST) usando só
// fetch puro, sem biblioteca nenhuma. As regras também são conferidas
// no próprio banco (constraints e triggers do supabase/schema.sql),
// então valem mesmo chamando a API direto.
//
// Aviso honesto: ainda não há login. Qualquer visitante pode
// cadastrar/editar/excluir prestadores, contratar, mudar status e
// avaliar. Para produção, o próximo passo é login com contas
// separadas (cliente e prestador) e RLS por dono do registro.
//
// Este arquivo também pode ser importado no Node (ele registra
// globalThis.MarketplaceSupabase), o que permite testar a camada com
// um fetch simulado, sem conta nenhuma.

(function (global) {
  "use strict";

  const PRICE_UNITS = ["hora", "diaria", "servico"];
  const BOOKING_STATUSES = ["pendente", "confirmada", "concluida", "cancelada"];

  // Uma contratação só pode andar para a frente:
  // pendente -> confirmada -> concluida (ou cancelada no caminho).
  const ALLOWED_TRANSITIONS = {
    pendente: ["confirmada", "cancelada"],
    confirmada: ["concluida", "cancelada"],
    concluida: [],
    cancelada: [],
  };

  // Configurado de verdade? Placeholder ou vazio = modo local.
  function isConfigured(config) {
    if (!config) return false;
    const url = String(config.SUPABASE_URL || "").trim();
    const key = String(config.SUPABASE_ANON_KEY || "").trim();
    return /^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/i.test(url) &&
      key.length >= 20 && !key.includes("COLE_AQUI");
  }

  function text(value, { min = 0, max = 500, label }) {
    const v = typeof value === "string" ? value.trim() : "";
    if (v.length < min) throw new Error(label);
    return v.slice(0, max);
  }

  // Mesma validação do server.js/local-db.js, já no formato das
  // colunas do banco (snake_case).
  function validateProvider(body) {
    const priceCents = Number(body.priceCents);
    if (!Number.isInteger(priceCents) || priceCents < 1 || priceCents > 100_000_000) {
      throw new Error("Informe um preço maior que zero.");
    }
    if (!PRICE_UNITS.includes(body.priceUnit)) {
      throw new Error("Escolha como o preço é cobrado: por hora, diária ou serviço.");
    }
    return {
      name: text(body.name, { min: 2, max: 80, label: "Informe o nome do prestador." }),
      category: text(body.category, { min: 1, max: 60, label: "Escolha uma categoria." }),
      specialty: text(body.specialty, { min: 2, max: 80, label: "Informe a especialidade." }),
      description: text(body.description, { max: 500, label: "" }),
      price_cents: priceCents,
      price_unit: body.priceUnit,
      city: text(body.city, { min: 2, max: 60, label: "Informe a cidade." }),
      neighborhood: text(body.neighborhood, { max: 60, label: "" }),
      state: text(body.state, { max: 2, label: "" }).toUpperCase(),
      phone: text(body.phone, { max: 30, label: "" }),
      available: body.available !== false,
    };
  }

  // Linha do banco (snake_case) -> formato que a tela espera
  // (camelCase, igual ao server.js/local-db.js).
  function providerFromRow(row) {
    return {
      id: row.id,
      name: row.name,
      category: row.category,
      specialty: row.specialty,
      description: row.description ?? "",
      priceCents: row.price_cents,
      priceUnit: row.price_unit,
      city: row.city,
      neighborhood: row.neighborhood ?? "",
      state: row.state ?? "",
      phone: row.phone ?? "",
      available: row.available !== false,
      createdAt: row.created_at,
    };
  }

  function bookingFromRow(row) {
    return {
      id: row.id,
      providerId: row.provider_id,
      providerName: row.provider_name,
      specialty: row.specialty,
      category: row.category,
      unitPriceCents: row.unit_price_cents,
      priceUnit: row.price_unit,
      quantity: row.quantity,
      totalCents: row.total_cents,
      clientName: row.client_name,
      clientPhone: row.client_phone ?? "",
      serviceDate: row.service_date,
      serviceTime: row.service_time ?? "",
      address: row.address ?? "",
      notes: row.notes ?? "",
      status: row.status,
      // Selo de pagamento (supabase/pagamentos.sql). Banco antigo, sem
      // a coluna, cai em "aguardando" e a tela mostra o botão Pagar.
      paymentStatus: row.payment_status ?? "aguardando",
      createdAt: row.created_at,
    };
  }

  function reviewFromRow(row) {
    return {
      id: row.id,
      bookingId: row.booking_id,
      providerId: row.provider_id,
      rating: row.rating,
      comment: row.comment ?? "",
      createdAt: row.created_at,
    };
  }

  function createSupabaseApi({ url, anonKey, fetchImpl } = {}) {
    const base = String(url || "").replace(/\/+$/, "");
    const doFetch = fetchImpl || global.fetch;
    if (!base || !anonKey) throw new Error("Supabase não configurado (config.js).");
    if (typeof doFetch !== "function") throw new Error("fetch não disponível.");

    // Chamada REST ao PostgREST: /rest/v1/<tabela>?<filtros>
    async function rest(table, { method = "GET", query = "", body } = {}) {
      let res;
      try {
        res = await doFetch(`${base}/rest/v1/${table}${query ? "?" + query : ""}`, {
          method,
          headers: {
            apikey: anonKey,
            Authorization: `Bearer ${anonKey}`,
            "Content-Type": "application/json",
            // Devolve a linha criada/alterada na resposta.
            Prefer: "return=representation",
          },
          body: body ? JSON.stringify(body) : undefined,
        });
      } catch {
        throw new Error("Não consegui falar com o banco de dados. Confira sua conexão e tente de novo.");
      }
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(friendlyError(data, res.status));
      return data;
    }

    // Erro do PostgREST/Postgres -> mensagem que a pessoa entende.
    function friendlyError(data, status) {
      const message = String(data?.message || "");
      const code = String(data?.code || "");
      if (code === "23505" || /duplicate key|unique/i.test(message)) {
        return "Este serviço já foi avaliado.";
      }
      if (code === "23503" || /foreign key/i.test(message)) {
        return "Este prestador já tem contratações no histórico. Em vez de excluir, marque como indisponível.";
      }
      if (code === "42501" || status === 401 || status === 403) {
        return "O banco recusou o acesso. Confira a anon key no config.js e se o schema.sql foi rodado no Supabase.";
      }
      if (status === 404 || code === "42P01" || /relation .* does not exist/i.test(message)) {
        return "As tabelas ainda não existem no Supabase. Rode o supabase/schema.sql no SQL Editor.";
      }
      // Mensagens das nossas regras (triggers) já vêm em português.
      if (message && !/^(insert|update|delete|select) /i.test(message)) return message;
      return "Algo deu errado no banco de dados. Tente de novo.";
    }

    async function getOne(table, id) {
      const rows = await rest(table, { query: `id=eq.${encodeURIComponent(id)}&select=*` });
      return Array.isArray(rows) && rows.length ? rows[0] : null;
    }

    // Mesma montagem de resposta do server.js: nota média, total de
    // avaliações e serviços concluídos calculados na hora de listar.
    async function marketplace() {
      const [providerRows, bookingRows, reviewRows, paymentRows] =
        await Promise.all([
          rest("providers", { query: "select=*&order=available.desc,name.asc" }),
          rest("bookings", { query: "select=*&order=id.desc" }),
          rest("reviews", { query: "select=*&order=id.asc" }),
          // payments pode ainda não existir (pagamentos.sql não rodado):
          // nesse caso a tela funciona igual, só sem o selo detalhado.
          rest("payments", { query: "select=*&order=id.desc" }).catch(() => []),
        ]);
      const allProviders = (providerRows || []).map(providerFromRow);
      const allBookings = (bookingRows || []).map(bookingFromRow);
      const allReviews = (reviewRows || []).map(reviewFromRow);

      const clientByBooking = new Map(allBookings.map((b) => [b.id, b.clientName]));
      const reviewByBooking = new Map(allReviews.map((r) => [r.bookingId, r]));

      const providers = [...allProviders]
        .sort((a, b) => Number(b.available) - Number(a.available) || a.name.localeCompare(b.name))
        .map((p) => {
          const mine = allReviews.filter((r) => r.providerId === p.id);
          return {
            ...p,
            ratingAvg: mine.length
              ? Math.round((mine.reduce((s, r) => s + r.rating, 0) / mine.length) * 10) / 10
              : null,
            ratingCount: mine.length,
            jobsDone: allBookings.filter((b) => b.providerId === p.id && b.status === "concluida").length,
            reviews: mine.slice(-10).reverse().map((r) => ({
              id: r.id,
              rating: r.rating,
              comment: r.comment,
              clientName: clientByBooking.get(r.bookingId) ?? "Cliente",
              createdAt: r.createdAt,
            })),
          };
        });

      // Cobrança mais recente de cada contratação (a divisão do
      // dinheiro: total, comissão de 10%, valor do prestador).
      const paymentByBooking = new Map();
      for (const row of paymentRows || []) {
        if (!paymentByBooking.has(row.booking_id)) {
          paymentByBooking.set(row.booking_id, row);
        }
      }

      const bookings = allBookings.map((b) => {
        const review = reviewByBooking.get(b.id);
        const payment = paymentByBooking.get(b.id);
        return {
          ...b,
          paymentStatus: payment?.status ?? b.paymentStatus,
          commissionCents: payment?.commission_cents ?? null,
          providerAmountCents: payment?.provider_amount_cents ?? null,
          paymentMethod: payment?.method ?? null,
          reviewRating: review?.rating ?? null,
          reviewComment: review?.comment ?? null,
        };
      });

      return { providers, bookings };
    }

    // ---------- Ações (as mesmas do server.js) ----------

    async function createProvider(body) {
      const rows = await rest("providers", { method: "POST", body: validateProvider(body) });
      return { id: rows[0].id };
    }

    async function updateProvider(id, body) {
      const rows = await rest("providers", {
        method: "PATCH",
        query: `id=eq.${encodeURIComponent(id)}`,
        body: validateProvider(body),
      });
      if (!rows || !rows.length) throw new Error("Prestador não encontrado.");
      return { ok: true };
    }

    async function deleteProvider(id) {
      const history = await rest("bookings", {
        query: `provider_id=eq.${encodeURIComponent(id)}&select=id&limit=1`,
      });
      if (history && history.length) {
        throw new Error(
          "Este prestador já tem contratações no histórico. Em vez de excluir, marque como indisponível.",
        );
      }
      await rest("providers", { method: "DELETE", query: `id=eq.${encodeURIComponent(id)}` });
      return { ok: true };
    }

    async function createBooking(body) {
      const row = await getOne("providers", Number(body.providerId));
      if (!row) throw new Error("Prestador não encontrado.");
      const provider = providerFromRow(row);
      if (!provider.available) {
        throw new Error("Este prestador está indisponível no momento. Escolha outro da lista.");
      }
      const serviceDate = text(body.serviceDate, { label: "Escolha a data do serviço." });
      if (!/^\d{4}-\d{2}-\d{2}$/.test(serviceDate)) {
        throw new Error("Escolha a data do serviço.");
      }
      // Variáveis e cálculo: total = preço × quantidade.
      // Serviço fechado ("por serviço") é sempre quantidade 1.
      // (O trigger no banco recalcula igual, a partir do prestador.)
      let quantity = Number(body.quantity) || 1;
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100) {
        throw new Error("Informe uma quantidade entre 1 e 100.");
      }
      if (provider.priceUnit === "servico") quantity = 1;
      const totalCents = provider.priceCents * quantity;

      const rows = await rest("bookings", {
        method: "POST",
        body: {
          provider_id: provider.id,
          provider_name: provider.name,
          specialty: provider.specialty,
          category: provider.category,
          unit_price_cents: provider.priceCents,
          price_unit: provider.priceUnit,
          quantity,
          total_cents: totalCents,
          client_name: text(body.clientName, { min: 2, max: 80, label: "Informe seu nome." }),
          client_phone: text(body.clientPhone, { max: 30, label: "" }),
          service_date: serviceDate,
          service_time: text(body.serviceTime, { max: 10, label: "" }),
          address: text(body.address, { max: 200, label: "" }),
          notes: text(body.notes, { max: 500, label: "" }),
          status: "pendente",
        },
      });
      return { id: rows[0].id, totalCents: rows[0].total_cents ?? totalCents };
    }

    async function updateBookingStatus(id, body) {
      if (!BOOKING_STATUSES.includes(body.status)) {
        throw new Error("Status inválido.");
      }
      const row = await getOne("bookings", id);
      if (!row) throw new Error("Contratação não encontrada.");
      if (!ALLOWED_TRANSITIONS[row.status].includes(body.status)) {
        throw new Error(`Não dá para mudar de "${row.status}" para "${body.status}".`);
      }
      // Filtro também pelo status atual: se outra pessoa mudou a
      // contratação nesse meio-tempo, nenhuma linha é alterada.
      const rows = await rest("bookings", {
        method: "PATCH",
        query: `id=eq.${encodeURIComponent(id)}&status=eq.${encodeURIComponent(row.status)}`,
        body: { status: body.status },
      });
      if (!rows || !rows.length) {
        throw new Error("Esta contratação mudou agora há pouco. Recarregue a página e tente de novo.");
      }
      return { ok: true };
    }

    async function createReview(bookingId, body) {
      const row = await getOne("bookings", bookingId);
      if (!row) throw new Error("Contratação não encontrada.");
      if (row.status !== "concluida") {
        throw new Error("Só dá para avaliar depois que o serviço for concluído.");
      }
      const existing = await rest("reviews", {
        query: `booking_id=eq.${encodeURIComponent(bookingId)}&select=id&limit=1`,
      });
      if (existing && existing.length) {
        throw new Error("Este serviço já foi avaliado.");
      }
      const rating = Number(body.rating);
      if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
        throw new Error("Escolha uma nota de 1 a 5.");
      }
      await rest("reviews", {
        method: "POST",
        body: {
          booking_id: row.id,
          provider_id: row.provider_id,
          rating,
          comment: text(body.comment, { max: 400, label: "" }),
        },
      });
      return { ok: true };
    }

    // Recebe os mesmos endereços que a tela chamaria no servidor
    // (/api/...) e responde com os mesmos formatos de retorno.
    async function request(path, options = {}) {
      const method = options.method || "GET";
      const body = options.body || {};
      const parts = path.split("/").filter(Boolean); // ["api", ...]

      if (method === "GET" && path === "/api/marketplace") return marketplace();
      if (method === "POST" && path === "/api/providers") return createProvider(body);
      if (parts[1] === "providers" && parts[2]) {
        const id = Number(parts[2]);
        if (method === "PUT") return updateProvider(id, body);
        if (method === "DELETE") return deleteProvider(id);
      }
      if (method === "POST" && path === "/api/bookings") return createBooking(body);
      if (parts[1] === "bookings" && parts[2] && parts[3] === "status" && method === "PATCH") {
        return updateBookingStatus(Number(parts[2]), body);
      }
      if (parts[1] === "bookings" && parts[2] && parts[3] === "review" && method === "POST") {
        return createReview(Number(parts[2]), body);
      }
      throw new Error("Endereço não encontrado.");
    }

    return { request };
  }

  const api = { createSupabaseApi, isConfigured };
  global.MarketplaceSupabase = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
