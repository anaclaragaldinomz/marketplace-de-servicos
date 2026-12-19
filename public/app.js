// Marketplace de Serviços — a tela (cliente)
// ------------------------------------------
// JavaScript puro, sem biblioteca nenhuma: o navegador já sabe rodar.
// A tela funciona de três jeitos, com as mesmas regras:
// 1. Rede compartilhada (config.js preenchido): usa o supabase-db.js e
//    os dados ficam no Postgres do Supabase — todo mundo que abre o
//    site vê os mesmos prestadores, contratações e avaliações.
// 2. Com servidor (node server.js): conversa com o server.js pelos
//    endereços /api/... e os dados ficam em data/db.json.
// 3. Sem servidor e sem Supabase (GitHub Pages sem config): usa o
//    local-db.js e os dados ficam salvos no navegador de cada pessoa
//    (localStorage), sem login.

const CATEGORIES = [
  "Limpeza", "Eletricista", "Encanador", "Pintura", "Montagem de móveis",
  "Reformas", "Jardinagem", "Beleza", "Aulas particulares", "Informática",
  "Mudanças e frete", "Cuidador", "Pets", "Fotografia", "Cozinha", "Outros",
];
const AVATAR_COLORS = ["#D9381E", "#0E7C66", "#B45309", "#7C3AED", "#0369A1", "#BE185D", "#4D7C0F"];

// Estado da tela: os dados vindos do servidor + os filtros escolhidos.
let providers = [];
let bookings = [];
let activeCategory = null;
let hiringProvider = null; // prestador sendo contratado na janela

const $ = (id) => document.getElementById(id);

// ---------- Ajudantes de formatação ----------

function money(cents) {
  return (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}
function unitLabel(unit) {
  return unit === "hora" ? "por hora" : unit === "diaria" ? "por diária" : "por serviço";
}
function initials(name) {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? "?") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}
function avatarColor(name) {
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return AVATAR_COLORS[hash % AVATAR_COLORS.length];
}
function regionLabel(p) {
  const parts = [p.neighborhood, p.city].filter(Boolean).join(" · ");
  return p.state ? `${parts} — ${p.state}` : parts;
}
function formatDate(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("pt-BR", {
    weekday: "short", day: "2-digit", month: "short", year: "numeric",
  });
}
// "80,00" ou "80.00" -> 8000 (centavos). Guardar dinheiro em centavos
// evita erro de arredondamento com casas decimais.
function parsePriceToCents(raw) {
  const cleaned = raw.replace(/[R$\s]/g, "");
  if (!cleaned) return null;
  const normalized = cleaned.includes(",") ? cleaned.replace(/\./g, "").replace(",", ".") : cleaned;
  const value = Number(normalized);
  if (!Number.isFinite(value) || value <= 0) return null;
  return Math.round(value * 100);
}
// Texto que veio do usuário nunca entra direto no HTML (proteção contra
// alguém cadastrar um nome com código malicioso — o famoso XSS).
function esc(text) {
  return String(text ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}
function stars(rating) {
  return "★".repeat(rating) + "☆".repeat(5 - rating);
}

// ---------- Conversa com o banco (Supabase, servidor ou local) ----------

// null = ainda não sabemos; "supabase" = rede compartilhada;
// "servidor" = server.js respondendo em /api/...;
// "local" = localStorage, dados só neste navegador.
let dataMode = null;
let dataApi = null;

function setFooterMode(text) {
  const el = $("rodape-modo");
  if (el) el.textContent = text;
}

function enableSupabaseMode() {
  const config = window.MARKETPLACE_CONFIG;
  dataApi = window.MarketplaceSupabase.createSupabaseApi({
    url: config.SUPABASE_URL,
    anonKey: config.SUPABASE_ANON_KEY,
  });
  dataMode = "supabase";
  setFooterMode("Marketplace de Serviços — rede compartilhada: os dados ficam no banco na nuvem e são os mesmos para todo mundo.");
}

function enableLocalMode() {
  let storage = null;
  try { storage = window.localStorage; } catch { storage = null; }
  dataApi = window.MarketplaceLocal.createLocalApi(storage);
  dataMode = "local";
  setFooterMode("Marketplace de Serviços — modo local: os dados ficam salvos só no seu navegador.");
}

async function api(path, options = {}) {
  if (dataMode === "supabase" || dataMode === "local") {
    return dataApi.request(path, options);
  }
  // Caminho relativo (sem a barra inicial): funciona na raiz do
  // servidor local e também se o site estiver numa subpasta.
  const res = await fetch(path.replace(/^\//, ""), {
    headers: { "Content-Type": "application/json" },
    ...options,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || data === null) {
    throw new Error(data?.error || "Algo deu errado. Tente de novo.");
  }
  return data;
}

async function load() {
  if (dataMode === null) {
    // Rede compartilhada tem prioridade: config.js preenchido com a
    // URL e a anon key do Supabase = todo mundo nos mesmos dados.
    // Se o banco não responder, o erro aparece na tela (nada de cair
    // calado para o modo local e dividir os dados em dois lugares).
    if (window.MarketplaceSupabase?.isConfigured(window.MARKETPLACE_CONFIG)) {
      enableSupabaseMode();
    } else {
      // No GitHub Pages (e abrindo o arquivo direto) não há servidor:
      // vai direto para o modo local, sem tentar a API.
      const noServer =
        location.protocol === "file:" || location.hostname.endsWith(".github.io");
      if (noServer) {
        enableLocalMode();
      } else {
        try {
          const data = await api("/api/marketplace");
          dataMode = "servidor";
          setFooterMode("Marketplace de Serviços — rodando local com Node.js, dados em data/db.json.");
          providers = data.providers;
          bookings = data.bookings;
          renderAll();
          return;
        } catch {
          // Servidor não respondeu (ex.: site estático): modo local.
          enableLocalMode();
        }
      }
    }
  }
  const data = await api("/api/marketplace");
  providers = data.providers;
  bookings = data.bookings;
  renderAll();
}

function showNotice(message, isError = false) {
  const el = $("aviso");
  el.textContent = message;
  el.className = "aviso" + (isError ? " erro" : "");
  el.hidden = false;
  clearTimeout(showNotice.timer);
  showNotice.timer = setTimeout(() => (el.hidden = true), 5000);
  el.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

// ---------- Abas ----------

document.querySelectorAll(".aba").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".aba").forEach((b) => b.classList.toggle("ativa", b === btn));
    for (const tab of ["explorar", "contratacoes", "prestador"]) {
      $("tab-" + tab).hidden = tab !== btn.dataset.tab;
    }
  });
});

function renderAll() {
  renderCategories();
  renderRegions();
  renderProviders();
  renderBookings();
  renderMyProviders();
  const pending = bookings.filter((b) => b.status === "pendente").length;
  $("badge-contratacoes").hidden = pending === 0;
  $("badge-contratacoes").textContent = pending;
}

// ---------- Explorar: filtros + lista ----------

function renderCategories() {
  const box = $("categorias");
  box.innerHTML = "";
  const makeChip = (label, value) => {
    const chip = document.createElement("button");
    chip.className = "chip" + (activeCategory === value ? " ativa" : "");
    chip.textContent = label;
    chip.setAttribute("aria-pressed", String(activeCategory === value));
    chip.addEventListener("click", () => {
      activeCategory = activeCategory === value ? null : value;
      renderCategories();
      renderProviders();
    });
    box.appendChild(chip);
  };
  makeChip("Todas", null);
  // Repetição (laço): um botão para cada categoria da lista.
  for (const category of CATEGORIES) makeChip(category, category);
}

function renderRegions() {
  const select = $("regiao");
  const current = select.value;
  const regions = [...new Set(providers.map((p) => p.city))].sort((a, b) => a.localeCompare(b));
  select.innerHTML = '<option value="">Todas as regiões</option>' +
    regions.map((city) => `<option value="${esc(city)}">${esc(city)}</option>`).join("");
  select.value = regions.includes(current) ? current : "";
}

function filteredProviders() {
  const search = $("busca").value.trim().toLowerCase();
  const region = $("regiao").value;
  const maxPrice = Number($("preco-max").value) || null;
  const onlyAvailable = $("so-disponiveis").checked;

  // Condição com E (AND): o prestador só aparece se passar em TODOS os
  // filtros ao mesmo tempo — categoria E região E preço E disponibilidade.
  const filtered = providers.filter((p) => {
    if (activeCategory && p.category !== activeCategory) return false;
    if (region && p.city !== region) return false;
    if (maxPrice && p.priceCents > maxPrice * 100) return false;
    if (onlyAvailable && !p.available) return false;
    if (search) {
      const hay = `${p.name} ${p.specialty} ${p.category} ${p.city} ${p.neighborhood}`.toLowerCase();
      if (!hay.includes(search)) return false;
    }
    return true;
  });

  const sort = $("ordenar").value;
  if (sort === "preco-menor") filtered.sort((a, b) => a.priceCents - b.priceCents);
  if (sort === "preco-maior") filtered.sort((a, b) => b.priceCents - a.priceCents);
  if (sort === "nota") filtered.sort((a, b) => (b.ratingAvg ?? 0) - (a.ratingAvg ?? 0));
  return filtered;
}

function providerCard(p) {
  const rating = p.ratingAvg
    ? `<span class="estrelas">${stars(Math.round(p.ratingAvg))}</span> ${p.ratingAvg.toFixed(1).replace(".", ",")} (${p.ratingCount} ${p.ratingCount === 1 ? "avaliação" : "avaliações"})`
    : "Sem avaliações ainda";
  const reviews = p.reviews.length
    ? `<div class="avaliacoes">${p.reviews.map((r) =>
        `<p><span class="estrelas">${stars(r.rating)}</span> <strong>${esc(r.clientName)}</strong>${r.comment ? ` — ${esc(r.comment)}` : ""}</p>`).join("")}</div>`
    : "";
  return `
  <article class="cartao ${p.available ? "" : "indisponivel"}">
    <div class="cabecalho">
      <div class="avatar" style="background:${avatarColor(p.name)}">${esc(initials(p.name))}</div>
      <div>
        <h3>${esc(p.name)}</h3>
        <p class="especialidade">${esc(p.specialty)} · ${esc(p.category)}</p>
      </div>
    </div>
    <p class="meta">📍 ${esc(regionLabel(p))}${p.phone ? ` · 📞 ${esc(p.phone)}` : ""}</p>
    <p class="meta">${rating}${p.jobsDone ? ` · ${p.jobsDone} ${p.jobsDone === 1 ? "serviço concluído" : "serviços concluídos"}` : ""}</p>
    ${p.description ? `<p class="descricao">${esc(p.description)}</p>` : ""}
    <p><span class="selo ${p.available ? "disponivel" : "indisponivel"}">${p.available ? "Disponível" : "Indisponível"}</span></p>
    <p class="preco">${money(p.priceCents)} <small>${unitLabel(p.priceUnit)}</small></p>
    <button class="primario" data-contratar="${p.id}" ${p.available ? "" : "disabled"}>
      ${p.available ? "Contratar" : "Indisponível no momento"}
    </button>
    ${reviews}
  </article>`;
}

function renderProviders() {
  const list = filteredProviders();
  $("titulo-lista").textContent = activeCategory ?? "Prestadores";
  $("lista-prestadores").innerHTML = list.map(providerCard).join("");
  const empty = $("lista-vazia");
  empty.hidden = list.length > 0;
  if (!list.length) {
    empty.innerHTML = providers.length
      ? "Nenhum prestador passou nos filtros. Tente afrouxar a busca."
      : "Ainda não há prestadores cadastrados. Vá em <strong>Sou prestador</strong> e cadastre o primeiro!";
  }
  document.querySelectorAll("[data-contratar]").forEach((btn) =>
    btn.addEventListener("click", () => openHire(Number(btn.dataset.contratar))));
}

for (const id of ["busca", "regiao", "preco-max", "ordenar", "so-disponiveis"]) {
  $(id).addEventListener("input", renderProviders);
  $(id).addEventListener("change", renderProviders);
}

// ---------- Contratar ----------

function updateHireTotal() {
  if (!hiringProvider) return;
  const quantity = hiringProvider.priceUnit === "servico"
    ? 1
    : Math.max(1, Number($("c-quantidade").value) || 1);
  const totalCents = hiringProvider.priceCents * quantity;
  $("c-total").textContent =
    `${money(totalCents)} (${money(hiringProvider.priceCents)} ${unitLabel(hiringProvider.priceUnit)}${quantity > 1 ? ` × ${quantity}` : ""})`;
  // Divisão do dinheiro: a comissão de 10% da plataforma já está
  // incluída no total que o cliente paga (pagamentos.js).
  const split = window.MarketplacePagamentos.splitPayment(totalCents);
  $("c-divisao").textContent = dataMode === "supabase"
    ? `Você paga ${money(split.totalCents)} com Pix ou cartão. ` +
      `Desse valor, ${money(split.providerAmountCents)} vão para o prestador ` +
      `e ${money(split.commissionCents)} são a comissão de 10% da plataforma.`
    : "Neste modo o pagamento é combinado direto com o prestador.";
  $("btn-confirmar-contratar").textContent = dataMode === "supabase"
    ? "Confirmar e pagar com Pix ou cartão"
    : "Confirmar contratação";
}

// Pede a cobrança à Edge Function e manda o cliente para a página
// segura de pagamento do Mercado Pago. Se o pagamento ainda não
// estiver ligado, avisa em português sem desfazer a contratação.
async function payBooking(bookingId) {
  const checkout = await window.MarketplacePagamentos.createCheckout({
    config: window.MARKETPLACE_CONFIG,
    bookingId,
  });
  location.href = checkout.checkoutUrl;
}

function openHire(providerId) {
  hiringProvider = providers.find((p) => p.id === providerId);
  if (!hiringProvider) return;
  $("contratar-titulo").textContent = `Contratar ${hiringProvider.name}`;
  $("contratar-resumo").textContent =
    `${hiringProvider.specialty} · ${regionLabel(hiringProvider)} · ${money(hiringProvider.priceCents)} ${unitLabel(hiringProvider.priceUnit)}`;
  $("c-quantidade-wrap").hidden = hiringProvider.priceUnit === "servico";
  $("c-quantidade").value = 1;
  const today = new Date();
  $("c-data").min = today.toISOString().slice(0, 10);
  if (!$("c-data").value) $("c-data").value = today.toISOString().slice(0, 10);
  updateHireTotal();
  $("dialogo-contratar").showModal();
}

$("c-quantidade").addEventListener("input", updateHireTotal);
$("btn-fechar-contratar").addEventListener("click", () => $("dialogo-contratar").close());

$("form-contratar").addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
    const result = await api("/api/bookings", {
      method: "POST",
      body: {
        providerId: hiringProvider.id,
        clientName: $("c-nome").value,
        clientPhone: $("c-telefone").value,
        serviceDate: $("c-data").value,
        serviceTime: $("c-hora").value,
        address: $("c-endereco").value,
        notes: $("c-obs").value,
        quantity: Number($("c-quantidade").value) || 1,
      },
    });
    $("dialogo-contratar").close();
    if (dataMode === "supabase") {
      // Rede compartilhada: já gera a cobrança e vai para o pagamento
      // (Pix ou cartão). Se ainda não estiver ligado, a contratação
      // fica registrada e dá para pagar depois, na aba Contratações.
      try {
        showNotice("Contratação registrada! Gerando a cobrança para você pagar com Pix ou cartão…");
        await payBooking(result.id);
        return; // o navegador está indo para a página de pagamento
      } catch (payErr) {
        await load();
        showNotice(
          `Contratação registrada! Total ${money(result.totalCents)}. ${payErr.message}`,
          true,
        );
        return;
      }
    }
    await load();
    showNotice(`Contratação registrada! Total ${money(result.totalCents)}. Veja na aba Contratações.`);
  } catch (err) {
    showNotice(err.message, true);
  }
});

// ---------- Contratações: status + avaliação ----------
// Estados de uma contratação: pendente -> confirmada -> concluida
// (ou cancelada). Só depois de concluída dá para avaliar.

const STATUS_LABEL = {
  pendente: "Pendente", confirmada: "Confirmada",
  concluida: "Concluída", cancelada: "Cancelada",
};
const NEXT_ACTIONS = {
  pendente: [["confirmada", "Confirmar"], ["cancelada", "Cancelar"]],
  confirmada: [["concluida", "Marcar como concluída"], ["cancelada", "Cancelar"]],
  concluida: [],
  cancelada: [],
};

function bookingCard(b) {
  const actions = NEXT_ACTIONS[b.status].map(([status, label]) =>
    `<button class="secundario ${status === "cancelada" ? "perigo" : ""}" data-status="${b.id}:${status}">${label}</button>`).join("");
  const pay = window.MarketplacePagamentos;
  const split = pay.splitPayment(b.totalCents);
  const paymentBadge = dataMode === "supabase"
    ? ` <span class="status pagamento-${esc(b.paymentStatus || "aguardando")}">${esc(pay.paymentStatusLabel(b.paymentStatus))}</span>`
    : "";
  const paymentLine = dataMode === "supabase"
    ? `<p class="meta">💳 ${money(split.providerAmountCents)} para o prestador · ${money(split.commissionCents)} de comissão da plataforma (10%, já incluída no total)${b.paymentMethod ? ` · pago no ${b.paymentMethod === "pix" ? "Pix" : "cartão"}` : ""}</p>`
    : `<p class="meta">💳 Pagamento combinado direto com o prestador.</p>`;
  const payButton = dataMode === "supabase" && pay.canPay(b)
    ? `<button class="primario" data-pagar="${b.id}">Pagar com Pix ou cartão</button>`
    : "";
  let review = "";
  if (b.reviewRating) {
    review = `<p><span class="estrelas">${stars(b.reviewRating)}</span> Sua avaliação${b.reviewComment ? ` — ${esc(b.reviewComment)}` : ""}</p>`;
  } else if (b.status === "concluida") {
    review = `
    <form class="form-avaliar" data-avaliar="${b.id}">
      <label>Nota
        <select name="rating">
          <option value="5">★★★★★ (5)</option><option value="4">★★★★☆ (4)</option>
          <option value="3">★★★☆☆ (3)</option><option value="2">★★☆☆☆ (2)</option>
          <option value="1">★☆☆☆☆ (1)</option>
        </select>
      </label>
      <input name="comment" maxlength="400" placeholder="Como foi o serviço? (opcional)" />
      <button type="submit" class="primario">Avaliar</button>
    </form>`;
  }
  return `
  <article class="contratacao">
    <h3>${esc(b.providerName)} <span class="status ${b.status}">${STATUS_LABEL[b.status]}</span>${paymentBadge}</h3>
    <p class="meta">${esc(b.specialty)} · ${esc(b.category)}</p>
    <p>📅 ${formatDate(b.serviceDate)}${b.serviceTime ? ` às ${esc(b.serviceTime)}` : ""}
       · Cliente: ${esc(b.clientName)}${b.clientPhone ? ` (${esc(b.clientPhone)})` : ""}</p>
    ${b.address ? `<p class="meta">📍 ${esc(b.address)}</p>` : ""}
    ${b.notes ? `<p class="meta">📝 ${esc(b.notes)}</p>` : ""}
    <p class="preco">${money(b.totalCents)}
      <small>${money(b.unitPriceCents)} ${unitLabel(b.priceUnit)}${b.quantity > 1 ? ` × ${b.quantity}` : ""}</small></p>
    ${paymentLine}
    ${payButton || actions ? `<div class="acoes">${payButton}${actions}</div>` : ""}
    ${review}
  </article>`;
}

function renderBookings() {
  $("lista-contratacoes").innerHTML = bookings.map(bookingCard).join("");
  $("contratacoes-vazias").hidden = bookings.length > 0;

  document.querySelectorAll("[data-status]").forEach((btn) =>
    btn.addEventListener("click", async () => {
      const [id, status] = btn.dataset.status.split(":");
      try {
        await api(`/api/bookings/${id}/status`, { method: "PATCH", body: { status } });
        await load();
        showNotice(`Contratação ${STATUS_LABEL[status].toLowerCase()}.`);
      } catch (err) { showNotice(err.message, true); }
    }));

  document.querySelectorAll("[data-pagar]").forEach((btn) =>
    btn.addEventListener("click", async () => {
      btn.disabled = true;
      try {
        showNotice("Gerando a cobrança para você pagar com Pix ou cartão…");
        await payBooking(Number(btn.dataset.pagar));
      } catch (err) {
        btn.disabled = false;
        showNotice(err.message, true);
      }
    }));

  document.querySelectorAll("[data-avaliar]").forEach((form) =>
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      try {
        await api(`/api/bookings/${form.dataset.avaliar}/review`, {
          method: "POST",
          body: { rating: Number(form.rating.value), comment: form.comment.value },
        });
        await load();
        showNotice("Avaliação registrada. Obrigado!");
      } catch (err) { showNotice(err.message, true); }
    }));
}

// ---------- Sou prestador: cadastrar, editar, excluir ----------

$("p-categoria").innerHTML = CATEGORIES.map((c) => `<option>${esc(c)}</option>`).join("");

function resetProviderForm() {
  $("form-prestador").reset();
  $("p-id").value = "";
  $("p-disponivel").checked = true;
  $("titulo-form-prestador").textContent = "Cadastrar prestador";
  $("btn-salvar-prestador").textContent = "Cadastrar";
  $("btn-cancelar-edicao").hidden = true;
}
$("btn-cancelar-edicao").addEventListener("click", resetProviderForm);

$("form-prestador").addEventListener("submit", async (event) => {
  event.preventDefault();
  const priceCents = parsePriceToCents($("p-preco").value);
  if (!priceCents) return showNotice("Informe um preço válido, maior que zero. Ex.: 80,00", true);
  const body = {
    name: $("p-nome").value,
    category: $("p-categoria").value,
    specialty: $("p-especialidade").value,
    description: $("p-descricao").value,
    priceCents,
    priceUnit: $("p-unidade").value,
    city: $("p-cidade").value,
    neighborhood: $("p-bairro").value,
    state: $("p-uf").value,
    phone: $("p-telefone").value,
    available: $("p-disponivel").checked,
  };
  const id = $("p-id").value;
  try {
    if (id) await api(`/api/providers/${id}`, { method: "PUT", body });
    else await api("/api/providers", { method: "POST", body });
    resetProviderForm();
    await load();
    showNotice(id ? "Prestador atualizado!" : "Prestador cadastrado! Já aparece na aba Explorar.");
  } catch (err) { showNotice(err.message, true); }
});

function editProvider(id) {
  const p = providers.find((item) => item.id === id);
  if (!p) return;
  $("p-id").value = p.id;
  $("p-nome").value = p.name;
  $("p-categoria").value = p.category;
  $("p-especialidade").value = p.specialty;
  $("p-descricao").value = p.description;
  $("p-preco").value = (p.priceCents / 100).toFixed(2).replace(".", ",");
  $("p-unidade").value = p.priceUnit;
  $("p-cidade").value = p.city;
  $("p-bairro").value = p.neighborhood;
  $("p-uf").value = p.state;
  $("p-telefone").value = p.phone;
  $("p-disponivel").checked = p.available;
  $("titulo-form-prestador").textContent = `Editar ${p.name}`;
  $("btn-salvar-prestador").textContent = "Salvar alterações";
  $("btn-cancelar-edicao").hidden = false;
  $("form-prestador").scrollIntoView({ behavior: "smooth" });
}

function renderMyProviders() {
  $("lista-meus-prestadores").innerHTML = providers.map((p) => `
    <div class="linha-prestador">
      <div>
        <strong>${esc(p.name)}</strong> — ${esc(p.specialty)}<br />
        <span class="meta">${esc(regionLabel(p))} · ${money(p.priceCents)} ${unitLabel(p.priceUnit)} ·
        ${p.available ? "disponível" : "indisponível"}</span>
      </div>
      <div class="acoes">
        <button class="secundario" data-editar="${p.id}">Editar</button>
        <button class="secundario perigo" data-excluir="${p.id}">Excluir</button>
      </div>
    </div>`).join("");
  $("meus-vazios").hidden = providers.length > 0;

  document.querySelectorAll("[data-editar]").forEach((btn) =>
    btn.addEventListener("click", () => editProvider(Number(btn.dataset.editar))));
  document.querySelectorAll("[data-excluir]").forEach((btn) =>
    btn.addEventListener("click", async () => {
      const p = providers.find((item) => item.id === Number(btn.dataset.excluir));
      if (!confirm(`Excluir o cadastro de ${p?.name}?`)) return;
      try {
        await api(`/api/providers/${btn.dataset.excluir}`, { method: "DELETE" });
        await load();
        showNotice("Prestador excluído.");
      } catch (err) { showNotice(err.message, true); }
    }));
}

// ---------- Começo ----------
// Voltou da página de pagamento do Mercado Pago? Avisa o resultado
// (quem confirma de verdade é o webhook, que atualiza o banco).
const paymentReturn = new URLSearchParams(location.search).get("pagamento");
load()
  .then(() => {
    if (paymentReturn === "aprovado") {
      showNotice("Pagamento aprovado! Sua contratação está paga — veja na aba Contratações.");
    } else if (paymentReturn === "recusado") {
      showNotice("O pagamento não foi aprovado. Você pode tentar de novo na aba Contratações.", true);
    } else if (paymentReturn === "aguardando") {
      showNotice("Pagamento aguardando confirmação (Pix pode levar alguns instantes). Veja na aba Contratações.");
    }
  })
  .catch((err) => showNotice("Não consegui carregar os dados: " + err.message, true));
