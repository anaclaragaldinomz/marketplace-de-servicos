// Marketplace de Serviços — servidor
// ----------------------------------
// Roda em qualquer computador com Node.js 18 ou mais novo, SEM instalar
// nenhuma biblioteca: usa só módulos que já vêm com o Node (http, fs, path).
//
// Como rodar:  node server.js   (ou: npm start)
// Depois abra: http://localhost:3000
//
// Os dados (prestadores, contratações e avaliações) ficam salvos no arquivo
// data/db.json, criado automaticamente na primeira execução.

import { createServer } from "node:http";
import { readFile, writeFile, mkdir, rename } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(ROOT, "public");
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, "data");
const DB_FILE = path.join(DATA_DIR, "db.json");
const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || "0.0.0.0";

// ---------- Banco de dados (arquivo JSON) ----------
// O banco é um objeto com três listas, igual às três tabelas da versão
// original: providers (prestadores), bookings (contratações) e
// reviews (avaliações).

let db = { providers: [], bookings: [], reviews: [], nextId: 1 };

async function loadDb() {
  if (existsSync(DB_FILE)) {
    db = JSON.parse(await readFile(DB_FILE, "utf8"));
  } else {
    await saveDb();
  }
}

async function saveDb() {
  await mkdir(DATA_DIR, { recursive: true });
  // Escreve num arquivo temporário e renomeia: assim, se o programa cair
  // no meio da escrita, o banco antigo continua intacto.
  const tmp = DB_FILE + ".tmp";
  await writeFile(tmp, JSON.stringify(db, null, 2), "utf8");
  await rename(tmp, DB_FILE);
}

// ---------- Validação ----------
// Nunca confie no que vem da tela: cada campo é conferido aqui no servidor
// antes de salvar (a mesma ideia da biblioteca zod na versão original).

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

function text(value, { min = 0, max = 500, label }) {
  const v = typeof value === "string" ? value.trim() : "";
  if (v.length < min) throw new HttpError(400, label);
  return v.slice(0, max);
}

function validateProvider(body) {
  const priceCents = Number(body.priceCents);
  if (!Number.isInteger(priceCents) || priceCents < 1 || priceCents > 100_000_000) {
    throw new HttpError(400, "Informe um preço maior que zero.");
  }
  if (!PRICE_UNITS.includes(body.priceUnit)) {
    throw new HttpError(400, "Escolha como o preço é cobrado: por hora, diária ou serviço.");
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

// ---------- Montagem da resposta ----------
// A tela recebe prestadores já com nota média, total de avaliações e
// serviços concluídos calculados aqui.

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

// ---------- Ações (a API) ----------
// Cada função abaixo é uma ação do sistema, igual às 7 ações da versão
// original. A tela chama essas ações pelos endereços /api/...

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function createProvider(body) {
  const provider = { id: db.nextId++, ...validateProvider(body), createdAt: new Date().toISOString() };
  db.providers.push(provider);
  await saveDb();
  return { id: provider.id };
}

async function updateProvider(id, body) {
  const provider = db.providers.find((p) => p.id === id);
  if (!provider) throw new HttpError(404, "Prestador não encontrado.");
  Object.assign(provider, validateProvider(body));
  await saveDb();
  return { ok: true };
}

async function deleteProvider(id) {
  if (db.bookings.some((b) => b.providerId === id)) {
    throw new HttpError(
      400,
      "Este prestador já tem contratações no histórico. Em vez de excluir, marque como indisponível.",
    );
  }
  db.providers = db.providers.filter((p) => p.id !== id);
  await saveDb();
  return { ok: true };
}

async function createBooking(body) {
  const provider = db.providers.find((p) => p.id === Number(body.providerId));
  if (!provider) throw new HttpError(404, "Prestador não encontrado.");
  if (!provider.available) {
    throw new HttpError(400, "Este prestador está indisponível no momento. Escolha outro da lista.");
  }
  const serviceDate = text(body.serviceDate, { label: "Escolha a data do serviço." });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(serviceDate)) {
    throw new HttpError(400, "Escolha a data do serviço.");
  }
  // Variáveis e cálculo: total = preço × quantidade.
  // Serviço fechado ("por serviço") é sempre quantidade 1.
  let quantity = Number(body.quantity) || 1;
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100) {
    throw new HttpError(400, "Informe uma quantidade entre 1 e 100.");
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
  await saveDb();
  return { id: booking.id, totalCents };
}

async function updateBookingStatus(id, body) {
  const booking = db.bookings.find((b) => b.id === id);
  if (!booking) throw new HttpError(404, "Contratação não encontrada.");
  if (!BOOKING_STATUSES.includes(body.status)) {
    throw new HttpError(400, "Status inválido.");
  }
  if (!ALLOWED_TRANSITIONS[booking.status].includes(body.status)) {
    throw new HttpError(400, `Não dá para mudar de "${booking.status}" para "${body.status}".`);
  }
  booking.status = body.status;
  await saveDb();
  return { ok: true };
}

async function createReview(bookingId, body) {
  const booking = db.bookings.find((b) => b.id === bookingId);
  if (!booking) throw new HttpError(404, "Contratação não encontrada.");
  if (booking.status !== "concluida") {
    throw new HttpError(400, "Só dá para avaliar depois que o serviço for concluído.");
  }
  if (db.reviews.some((r) => r.bookingId === bookingId)) {
    throw new HttpError(400, "Este serviço já foi avaliado.");
  }
  const rating = Number(body.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    throw new HttpError(400, "Escolha uma nota de 1 a 5.");
  }
  db.reviews.push({
    id: db.nextId++,
    bookingId,
    providerId: booking.providerId,
    rating,
    comment: text(body.comment, { max: 400, label: "" }),
    createdAt: new Date().toISOString(),
  });
  await saveDb();
  return { ok: true };
}

// ---------- Servidor HTTP ----------
// Entrega os arquivos da tela (pasta public/) e responde às chamadas /api/.

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

function sendJson(res, status, data) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(data));
}

async function readJsonBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 1_000_000) throw new HttpError(413, "Dados grandes demais.");
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new HttpError(400, "Dados inválidos.");
  }
}

async function handleApi(req, res, url) {
  const parts = url.pathname.split("/").filter(Boolean); // ["api", ...]
  const body = req.method === "GET" ? {} : await readJsonBody(req);

  if (req.method === "GET" && url.pathname === "/api/marketplace") {
    return sendJson(res, 200, marketplace());
  }
  if (req.method === "POST" && url.pathname === "/api/providers") {
    return sendJson(res, 201, await createProvider(body));
  }
  if (parts[1] === "providers" && parts[2]) {
    const id = Number(parts[2]);
    if (req.method === "PUT") return sendJson(res, 200, await updateProvider(id, body));
    if (req.method === "DELETE") return sendJson(res, 200, await deleteProvider(id));
  }
  if (req.method === "POST" && url.pathname === "/api/bookings") {
    return sendJson(res, 201, await createBooking(body));
  }
  if (parts[1] === "bookings" && parts[2] && parts[3] === "status" && req.method === "PATCH") {
    return sendJson(res, 200, await updateBookingStatus(Number(parts[2]), body));
  }
  if (parts[1] === "bookings" && parts[2] && parts[3] === "review" && req.method === "POST") {
    return sendJson(res, 201, await createReview(Number(parts[2]), body));
  }
  throw new HttpError(404, "Endereço não encontrado.");
}

async function handleStatic(res, url) {
  const requested = url.pathname === "/" ? "/index.html" : url.pathname;
  // path.normalize + conferência do prefixo: ninguém sai da pasta public/
  // pedindo algo como /../server.js
  const filePath = path.normalize(path.join(PUBLIC_DIR, requested));
  if (!filePath.startsWith(PUBLIC_DIR)) throw new HttpError(403, "Acesso negado.");
  try {
    const content = await readFile(filePath);
    res.writeHead(200, { "Content-Type": MIME[path.extname(filePath)] || "application/octet-stream" });
    res.end(content);
  } catch {
    throw new HttpError(404, "Arquivo não encontrado.");
  }
}

await loadDb();

createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);
    if (url.pathname.startsWith("/api/")) await handleApi(req, res, url);
    else await handleStatic(res, url);
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 500;
    if (status === 500) console.error(err);
    sendJson(res, status, { error: err.message || "Algo deu errado." });
  }
}).listen(PORT, HOST, () => {
  console.log(`Marketplace de Serviços rodando em http://localhost:${PORT}`);
  console.log("Para parar, aperte Ctrl+C.");
});
