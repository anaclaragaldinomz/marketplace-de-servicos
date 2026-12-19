// Marketplace de Serviços — modo local (GitHub Pages)
// ----------------------------------------------------
// Quando não há servidor (site estático no GitHub Pages), a tela usa
// este arquivo: as MESMAS regras do server.js, mas salvando os dados
// no navegador de cada pessoa (localStorage), sem login.
//
// Ou seja: o que você cadastra no site publicado fica só no seu
// navegador — outra pessoa, em outro computador, vê os dados dela.
//
// Este arquivo também pode ser importado no Node (ele registra
// globalThis.MarketplaceLocal), o que permite testar a lógica local
// sem abrir o navegador.

(function (global) {
  "use strict";

  const STORAGE_KEY = "marketplace-de-servicos-db-v1";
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

  // Prestadores fictícios de demonstração (os mesmos do seed.mjs), para
  // a tela já abrir populada no site publicado. Podem ser editados ou
  // excluídos na aba "Sou prestador".
  const EXAMPLE_PROVIDERS = [
    { name: "Exemplo: Maria Faxina", category: "Limpeza", specialty: "Faxina residencial",
      description: "Prestadora fictícia de demonstração.", priceCents: 8000, priceUnit: "hora",
      city: "São Paulo", neighborhood: "Centro", state: "SP", phone: "", available: true },
    { name: "Exemplo: João Eletricista", category: "Eletricista", specialty: "Instalações e reparos elétricos",
      description: "Prestador fictício de demonstração.", priceCents: 15000, priceUnit: "servico",
      city: "São Paulo", neighborhood: "Zona Sul", state: "SP", phone: "", available: true },
    { name: "Exemplo: Ana Aulas", category: "Aulas particulares", specialty: "Matemática para ensino médio",
      description: "Prestadora fictícia de demonstração.", priceCents: 6000, priceUnit: "hora",
      city: "Campinas", neighborhood: "Centro", state: "SP", phone: "", available: true },
    { name: "Exemplo: Carlos Pintura", category: "Pintura", specialty: "Pintura de apartamentos",
      description: "Prestador fictício de demonstração.", priceCents: 35000, priceUnit: "diaria",
      city: "Campinas", neighborhood: "Taquaral", state: "SP", phone: "", available: false },
  ];

  function memoryStorage() {
    const data = new Map();
    return {
      getItem: (key) => (data.has(key) ? data.get(key) : null),
      setItem: (key, value) => data.set(key, String(value)),
    };
  }

  function text(value, { min = 0, max = 500, label }) {
    const v = typeof value === "string" ? value.trim() : "";
    if (v.length < min) throw new Error(label);
    return v.slice(0, max);
  }

  // Mesma validação do server.js: nunca confiar no que vem do formulário.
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
      priceCents,
      priceUnit: body.priceUnit,
      city: text(body.city, { min: 2, max: 60, label: "Informe a cidade." }),
      neighborhood: text(body.neighborhood, { max: 60, label: "" }),
      state: text(body.state, { max: 2, label: "" }).toUpperCase(),
      phone: text(body.phone, { max: 30, label: "" }),
      available: body.available !== false,
    };
  }

  function createLocalApi(storage) {
    const store = storage || memoryStorage();
    let db = loadDb();

    function loadDb() {
      let raw = null;
      try { raw = store.getItem(STORAGE_KEY); } catch { raw = null; }
      if (raw) {
        try {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed.providers) && Array.isArray(parsed.bookings) &&
              Array.isArray(parsed.reviews) && Number.isInteger(parsed.nextId)) {
            return parsed;
          }
        } catch { /* dado corrompido: começa de novo abaixo */ }
      }
      // Primeira vez neste navegador: começa com os exemplos fictícios.
      const fresh = { providers: [], bookings: [], reviews: [], nextId: 1 };
      for (const example of EXAMPLE_PROVIDERS) {
        fresh.providers.push({
          id: fresh.nextId++, ...validateProvider(example),
          createdAt: new Date().toISOString(),
        });
      }
      return fresh;
    }

    function saveDb() {
      try { store.setItem(STORAGE_KEY, JSON.stringify(db)); } catch { /* sem espaço/permissão: segue em memória */ }
    }
    saveDb();

    // Mesma montagem de resposta do server.js: nota média, total de
    // avaliações e serviços concluídos calculados na hora de listar.
    function marketplace() {
      const clientByBooking = new Map(db.bookings.map((b) => [b.id, b.clientName]));
      const reviewByBooking = new Map(db.reviews.map((r) => [r.bookingId, r]));

      const providers = [...db.providers]
        .sort((a, b) => Number(b.available) - Number(a.available) || a.name.localeCompare(b.name))
        .map((p) => {
          const mine = db.reviews.filter((r) => r.providerId === p.id);
          return {
            ...p,
            ratingAvg: mine.length
              ? Math.round((mine.reduce((s, r) => s + r.rating, 0) / mine.length) * 10) / 10
              : null,
            ratingCount: mine.length,
            jobsDone: db.bookings.filter((b) => b.providerId === p.id && b.status === "concluida").length,
            reviews: mine.slice(-10).reverse().map((r) => ({
              id: r.id,
              rating: r.rating,
              comment: r.comment,
              clientName: clientByBooking.get(r.bookingId) ?? "Cliente",
              createdAt: r.createdAt,
            })),
          };
        });

      const bookings = [...db.bookings].reverse().map((b) => {
        const review = reviewByBooking.get(b.id);
        return {
          ...b,
          // Sem pagamento online neste modo: combinado direto.
          paymentStatus: "sem_pagamento",
          reviewRating: review?.rating ?? null,
          reviewComment: review?.comment ?? null,
        };
      });

      return { providers, bookings };
    }

    // ---------- Ações (as mesmas do server.js) ----------

    function createProvider(body) {
      const provider = { id: db.nextId++, ...validateProvider(body), createdAt: new Date().toISOString() };
      db.providers.push(provider);
      saveDb();
      return { id: provider.id };
    }

    function updateProvider(id, body) {
      const provider = db.providers.find((p) => p.id === id);
      if (!provider) throw new Error("Prestador não encontrado.");
      Object.assign(provider, validateProvider(body));
      saveDb();
      return { ok: true };
    }

    function deleteProvider(id) {
      if (db.bookings.some((b) => b.providerId === id)) {
        throw new Error(
          "Este prestador já tem contratações no histórico. Em vez de excluir, marque como indisponível.",
        );
      }
      db.providers = db.providers.filter((p) => p.id !== id);
      saveDb();
      return { ok: true };
    }

    function createBooking(body) {
      const provider = db.providers.find((p) => p.id === Number(body.providerId));
      if (!provider) throw new Error("Prestador não encontrado.");
      if (!provider.available) {
        throw new Error("Este prestador está indisponível no momento. Escolha outro da lista.");
      }
      const serviceDate = text(body.serviceDate, { label: "Escolha a data do serviço." });
      if (!/^\d{4}-\d{2}-\d{2}$/.test(serviceDate)) {
        throw new Error("Escolha a data do serviço.");
      }
      // Variáveis e cálculo: total = preço × quantidade.
      // Serviço fechado ("por serviço") é sempre quantidade 1.
      let quantity = Number(body.quantity) || 1;
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100) {
        throw new Error("Informe uma quantidade entre 1 e 100.");
      }
      if (provider.priceUnit === "servico") quantity = 1;
      const totalCents = provider.priceCents * quantity;

      const booking = {
        id: db.nextId++,
        providerId: provider.id,
        providerName: provider.name,
        specialty: provider.specialty,
        category: provider.category,
        unitPriceCents: provider.priceCents,
        priceUnit: provider.priceUnit,
        quantity,
        totalCents,
        clientName: text(body.clientName, { min: 2, max: 80, label: "Informe seu nome." }),
        clientPhone: text(body.clientPhone, { max: 30, label: "" }),
        serviceDate,
        serviceTime: text(body.serviceTime, { max: 10, label: "" }),
        address: text(body.address, { max: 200, label: "" }),
        notes: text(body.notes, { max: 500, label: "" }),
        status: "pendente",
        createdAt: new Date().toISOString(),
      };
      db.bookings.push(booking);
      saveDb();
      return { id: booking.id, totalCents };
    }

    function updateBookingStatus(id, body) {
      const booking = db.bookings.find((b) => b.id === id);
      if (!booking) throw new Error("Contratação não encontrada.");
      if (!BOOKING_STATUSES.includes(body.status)) {
        throw new Error("Status inválido.");
      }
      if (!ALLOWED_TRANSITIONS[booking.status].includes(body.status)) {
        throw new Error(`Não dá para mudar de "${booking.status}" para "${body.status}".`);
      }
      booking.status = body.status;
      saveDb();
      return { ok: true };
    }

    function createReview(bookingId, body) {
      const booking = db.bookings.find((b) => b.id === bookingId);
      if (!booking) throw new Error("Contratação não encontrada.");
      if (booking.status !== "concluida") {
        throw new Error("Só dá para avaliar depois que o serviço for concluído.");
      }
      if (db.reviews.some((r) => r.bookingId === bookingId)) {
        throw new Error("Este serviço já foi avaliado.");
      }
      const rating = Number(body.rating);
      if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
        throw new Error("Escolha uma nota de 1 a 5.");
      }
      db.reviews.push({
        id: db.nextId++,
        bookingId,
        providerId: booking.providerId,
        rating,
        comment: text(body.comment, { max: 400, label: "" }),
        createdAt: new Date().toISOString(),
      });
      saveDb();
      return { ok: true };
    }

    // Recebe os mesmos endereços que a tela chamaria no servidor
    // (/api/...) e responde com os mesmos formatos de retorno.
    function request(path, options = {}) {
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

  const api = { createLocalApi, EXAMPLE_PROVIDERS, STORAGE_KEY };
  global.MarketplaceLocal = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
